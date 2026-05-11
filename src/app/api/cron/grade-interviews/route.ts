import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import {
  fetchHiringRecordings,
  fetchGrainTranscript,
  extractProspectFromTitle,
  type HiringRecording,
} from "@/lib/mappers/grain";
import {
  fetchFathomHiringRecordings,
  fetchFathomTranscript,
  type HiringFathomRecording,
} from "@/lib/mappers/fathom";
import { findCandidate } from "@/lib/matching";
import { gradeInterview, renderGradeAsNote } from "@/lib/grading/interviewGrade";
import { computeOverallScore } from "@/lib/grading/applicationScore";
import type { Candidate, Role } from "@/lib/types";

function authorize(req: NextRequest): boolean {
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  if (process.env.CRON_SECRET && header === expected) return true;
  if (!process.env.CRON_SECRET && req.headers.get("user-agent")?.includes("vercel-cron")) {
    return true;
  }
  return process.env.NODE_ENV !== "production";
}

// We tag every AI-generated grading note so we can detect existing gradings
// and skip re-processing the same recording.
const NOTE_AUTHOR = "ai@grading";
const NOTE_PREFIX = "🤖 **AI Interview Grading**";

type RecordingSource = "grain" | "fathom";

function noteSignature(source: RecordingSource, recordingId: string): string {
  return `<!--${source}-id:${recordingId}-->`;
}

interface NormalizedRecording {
  source: RecordingSource;
  id: string;
  title: string;
  startDatetime: string;
  publicUrl?: string;
  url: string;
  /** Attendee emails (Fathom only — Grain doesn't expose them). */
  attendeeEmails: string[];
  /** Inline transcript when the source returned it (Fathom occasionally does). */
  inlineTranscript?: string;
  sourceToken: string;
}

function normalizeGrain(rec: HiringRecording): NormalizedRecording {
  return {
    source: "grain",
    id: rec.id,
    title: rec.title,
    startDatetime: rec.startDatetime,
    publicUrl: rec.publicUrl,
    url: rec.url,
    attendeeEmails: [],
    sourceToken: rec.sourceToken,
  };
}

function normalizeFathom(rec: HiringFathomRecording): NormalizedRecording {
  return {
    source: "fathom",
    id: rec.id,
    title: rec.title,
    startDatetime: rec.startDatetime,
    url: rec.url,
    attendeeEmails: rec.attendeeEmails,
    inlineTranscript: rec.transcriptPlaintext,
    sourceToken: rec.sourceToken,
  };
}

function nameInTitle(candidateName: string, title: string): boolean {
  const cand = candidateName.toLowerCase().trim();
  const t = title.toLowerCase();
  const tokens = cand.split(/\s+/).filter((p) => p.length >= 3);
  if (tokens.length === 0) return false;
  // Require AT LEAST the first name OR last name to appear in the title.
  return tokens.some((tok) => t.includes(tok));
}

// Match recording start time to a candidate's interview_at — this is the most
// reliable pairing since we ourselves wrote interview_at when the Calendly
// webhook fired. Tight ±10 min window plus a name-in-title sanity check.
async function findCandidateByInterviewTime(
  sb: ReturnType<typeof getServiceClient>,
  startIso: string,
  recordingTitle: string,
): Promise<Candidate | null> {
  const start = new Date(startIso).getTime();
  const windowMs = 10 * 60 * 1000;
  const lo = new Date(start - windowMs).toISOString();
  const hi = new Date(start + windowMs).toISOString();
  const { data } = await sb
    .from("candidates")
    .select("*")
    .gte("interview_at", lo)
    .lte("interview_at", hi);
  if (!data || data.length === 0) return null;
  const ranked = (data as Candidate[])
    .map((c) => ({ c, delta: Math.abs(new Date(c.interview_at!).getTime() - start) }))
    .sort((a, b) => a.delta - b.delta);
  // Cross-validate: even with a tight time window, require the candidate's
  // name to appear in the title — protects against two different team
  // members back-to-back-ing calls inside the same 10 min window.
  for (const r of ranked) {
    if (nameInTitle(r.c.name, recordingTitle)) return r.c;
  }
  return null;
}

async function findCandidateByEmail(
  sb: ReturnType<typeof getServiceClient>,
  emails: string[],
): Promise<Candidate | null> {
  for (const e of emails) {
    const { data } = await sb
      .from("candidates")
      .select("*")
      .ilike("email", e)
      .limit(1);
    const found = (data?.[0] ?? null) as Candidate | null;
    if (found) return found;
  }
  return null;
}

async function gradeOne(
  sb: ReturnType<typeof getServiceClient>,
  rec: NormalizedRecording,
): Promise<{ status: string; candidate?: string; reason?: string; matchedOn?: string; source?: RecordingSource }> {
  // 1. Match recording → candidate.
  //    Primary (Fathom only): attendee email match — strongest signal.
  //    Then:    interview_at proximity (set by the Calendly webhook).
  //    Fallback: extract prospect name from title and run the fuzzy matcher.
  let candidate: Candidate | null = null;
  let matchedOn: "email" | "time" | "title" = "time";
  if (rec.attendeeEmails.length > 0) {
    candidate = await findCandidateByEmail(sb, rec.attendeeEmails);
    if (candidate) matchedOn = "email";
  }
  if (!candidate) {
    candidate = await findCandidateByInterviewTime(sb, rec.startDatetime, rec.title);
  }
  if (!candidate) {
    const prospect = extractProspectFromTitle(rec.title);
    if (!prospect) return { status: "skip-no-prospect", reason: rec.title, source: rec.source };
    const matchResult = await findCandidate(sb, { name: prospect });
    if (!matchResult) return { status: "skip-no-candidate", reason: prospect, source: rec.source };
    candidate = matchResult.candidate;
    matchedOn = "title";
  }

  // 2. Idempotency — skip if we already wrote a note for THIS recording. Note
  //    signatures are namespaced by source so the same candidate can have
  //    notes from both Grain and Fathom if both happen to surface (rare).
  const sig = noteSignature(rec.source, rec.id);
  const { data: existing } = await sb
    .from("notes")
    .select("id")
    .eq("candidate_id", candidate.id)
    .ilike("body", `%${sig}%`)
    .limit(1);
  if (existing && existing.length > 0) {
    return { status: "skip-already-graded", candidate: candidate.name, source: rec.source };
  }

  // Also short-circuit if the candidate already has an interview score from
  // the OTHER source (Grain or Fathom) — no need to grade twice.
  if (candidate.interview_score != null) {
    return { status: "skip-already-scored-by-other-source", candidate: candidate.name, source: rec.source };
  }

  // 3. Pull transcript from whichever source surfaced the recording.
  const transcript = rec.source === "grain"
    ? await fetchGrainTranscript(rec.sourceToken, rec.id)
    : await fetchFathomTranscript(rec.sourceToken, rec.id, rec.inlineTranscript);
  if (!transcript || transcript.length < 200) {
    return { status: "skip-empty-transcript", candidate: candidate.name, source: rec.source };
  }

  // 4. Look up role for the role-specific knowledge base.
  let role: Role | null = null;
  if (candidate.role_id) {
    const { data: roleRow } = await sb
      .from("roles")
      .select("*")
      .eq("id", candidate.role_id)
      .maybeSingle<Role>();
    role = roleRow ?? null;
  }

  // 5. Grade.
  const grade = await gradeInterview(candidate, role, transcript);
  const body =
    renderGradeAsNote(grade, {
      recordingUrl: rec.publicUrl ?? rec.url,
      interviewDate: rec.startDatetime,
    }) +
    `\n\n${sig}`;

  // 6. Insert pinned note.
  const { error } = await sb.from("notes").insert({
    candidate_id: candidate.id,
    body,
    author_email: NOTE_AUTHOR,
    is_pinned: true,
  });
  if (error) return { status: "error-insert", candidate: candidate.name, reason: error.message };

  // 7. Write interview_score back to the candidate row + recompute overall_score.
  const overall = computeOverallScore(candidate.application_score ?? null, grade.overall);
  await sb
    .from("candidates")
    .update({
      interview_score: grade.overall,
      interview_scored_at: new Date().toISOString(),
      overall_score: overall,
    })
    .eq("id", candidate.id);

  return { status: "graded", candidate: candidate.name, matchedOn, source: rec.source };
}

export async function GET(req: NextRequest) {
  if (!authorize(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // Gather all configured Grain PATs. One per team member who hosts hiring
  // interviews (since Grain PATs are scoped to a single user, not the workspace).
  const grainTokens = [
    process.env.GRAIN_API_KEY,
    process.env.GRAIN_API_KEY_ALESSANDRO,
  ].filter((t): t is string => !!t);
  // Fathom tokens — fallback when an interview only landed in Fathom.
  const fathomTokens = [
    process.env.FATHOM_API_KEY,
    process.env.FATHOM_API_KEY_ALESSANDRO,
  ].filter((t): t is string => !!t);

  if (grainTokens.length === 0 && fathomTokens.length === 0) {
    return NextResponse.json({ error: "no Grain or Fathom credentials configured" }, { status: 500 });
  }

  const url = new URL(req.url);
  const days = Number(url.searchParams.get("days") ?? "3");
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

  const [grainRecs, fathomRecs] = await Promise.all([
    grainTokens.length > 0 ? fetchHiringRecordings(grainTokens, sinceIso) : Promise.resolve([]),
    fathomTokens.length > 0 ? fetchFathomHiringRecordings(fathomTokens, sinceIso) : Promise.resolve([]),
  ]);
  const recordings: NormalizedRecording[] = [
    ...grainRecs.map(normalizeGrain),
    ...fathomRecs.map(normalizeFathom),
  ];

  const sb = getServiceClient();
  const results: { recording: string; source: RecordingSource; title: string; status: string; candidate?: string; reason?: string; matchedOn?: string }[] = [];
  for (const rec of recordings) {
    try {
      const r = await gradeOne(sb, rec);
      results.push({ recording: rec.id, source: rec.source, title: rec.title, ...r });
    } catch (err) {
      results.push({
        recording: rec.id,
        source: rec.source,
        title: rec.title,
        status: "error",
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return NextResponse.json({
    ok: true,
    since: sinceIso,
    scanned: { total: recordings.length, grain: grainRecs.length, fathom: fathomRecs.length },
    graded: results.filter((r) => r.status === "graded").length,
    results,
  });
}
