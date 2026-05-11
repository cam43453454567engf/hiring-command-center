import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import {
  fetchHiringRecordings,
  HIRING_OWNER_EMAILS,
} from "@/lib/mappers/grain";
import { fetchFathomHiringRecordings } from "@/lib/mappers/fathom";
import type { Candidate } from "@/lib/types";

// Diagnostic — given an email, explain why the grade-interviews cron did or
// didn't pair a Grain recording to this candidate. Hit:
//   /api/debug/grain-match?email=maxim@sacredgraph.com
//   /api/debug/grain-match?email=...&days=14   (extend lookback)
//
// Auth: same as cron — Bearer CRON_SECRET, vercel-cron UA, or NODE_ENV!=production.
function authorize(req: NextRequest): boolean {
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  if (process.env.CRON_SECRET && header === expected) return true;
  if (!process.env.CRON_SECRET && req.headers.get("user-agent")?.includes("vercel-cron")) {
    return true;
  }
  return process.env.NODE_ENV !== "production";
}

const NON_HIRING_TITLE_PATTERNS = [
  /\bsync\b/i,
  /\bonboarding\b/i,
  /\bteam\b/i,
  /\bAI Strategy Call\b/i,
  /\bAI Build\b/i,
  /\bcheck.?in\b/i,
  /\bmastermind\b/i,
  /\bcontent\b/i,
  /\bagency\b/i,
];

function nameInTitle(candidateName: string, title: string): boolean {
  const cand = candidateName.toLowerCase().trim();
  const t = title.toLowerCase();
  const tokens = cand.split(/\s+/).filter((p) => p.length >= 3);
  if (tokens.length === 0) return false;
  return tokens.some((tok) => t.includes(tok));
}

export async function GET(req: NextRequest) {
  if (!authorize(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const email = url.searchParams.get("email");
  const days = Number(url.searchParams.get("days") ?? "7");
  if (!email) {
    return NextResponse.json({ error: "missing ?email=" }, { status: 400 });
  }

  const sb = getServiceClient();
  const { data: candidates } = await sb
    .from("candidates")
    .select("*")
    .ilike("email", email)
    .limit(1);
  const candidate = (candidates?.[0] ?? null) as Candidate | null;
  if (!candidate) {
    return NextResponse.json({ error: `no candidate with email ${email}` }, { status: 404 });
  }

  const grainTokens = [
    process.env.GRAIN_API_KEY,
    process.env.GRAIN_API_KEY_ALESSANDRO,
  ].filter((t): t is string => !!t);
  const fathomTokens = [
    process.env.FATHOM_API_KEY,
    process.env.FATHOM_API_KEY_ALESSANDRO,
  ].filter((t): t is string => !!t);

  const tokenStatus = {
    GRAIN_API_KEY: !!process.env.GRAIN_API_KEY,
    GRAIN_API_KEY_ALESSANDRO: !!process.env.GRAIN_API_KEY_ALESSANDRO,
    FATHOM_API_KEY: !!process.env.FATHOM_API_KEY,
    FATHOM_API_KEY_ALESSANDRO: !!process.env.FATHOM_API_KEY_ALESSANDRO,
    configuredGrainOwners: Array.from(HIRING_OWNER_EMAILS),
  };

  if (grainTokens.length === 0 && fathomTokens.length === 0) {
    return NextResponse.json({
      candidate: { id: candidate.id, name: candidate.name, email: candidate.email, interview_at: candidate.interview_at, interview_score: candidate.interview_score, stage: candidate.stage },
      tokenStatus,
      error: "no Grain or Fathom credentials configured — nothing can pull",
    });
  }

  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
  const [grainRecordings, fathomRecordings] = await Promise.all([
    grainTokens.length > 0 ? fetchHiringRecordings(grainTokens, sinceIso) : Promise.resolve([]),
    fathomTokens.length > 0 ? fetchFathomHiringRecordings(fathomTokens, sinceIso) : Promise.resolve([]),
  ]);

  // For each recording that survived the upstream filter, explain whether it
  // WOULD pair to this candidate — and if not, why. Fathom recordings get an
  // extra `emailMatch` signal because Fathom exposes attendee emails.
  const interviewMs = candidate.interview_at ? new Date(candidate.interview_at).getTime() : null;
  const candidateEmail = (candidate.email ?? "").toLowerCase();

  const evaluatedGrain = grainRecordings.map((r) => {
    const start = new Date(r.startDatetime).getTime();
    const deltaMin = interviewMs == null ? null : Math.round((start - interviewMs) / 60000);
    const titleHasName = nameInTitle(candidate.name, r.title);
    const inTimeWindow = deltaMin != null && Math.abs(deltaMin) <= 10;
    const wouldPair = titleHasName;
    return {
      source: "grain" as const,
      id: r.id,
      title: r.title,
      owners: r.owners,
      start: r.startDatetime,
      deltaFromInterviewMin: deltaMin,
      titleHasCandidateName: titleHasName,
      inTimeWindow,
      wouldPair,
    };
  });
  const evaluatedFathom = fathomRecordings.map((r) => {
    const start = new Date(r.startDatetime).getTime();
    const deltaMin = interviewMs == null ? null : Math.round((start - interviewMs) / 60000);
    const titleHasName = nameInTitle(candidate.name, r.title);
    const inTimeWindow = deltaMin != null && Math.abs(deltaMin) <= 10;
    const emailMatch = !!candidateEmail && r.attendeeEmails.includes(candidateEmail);
    const wouldPair = emailMatch || titleHasName;
    return {
      source: "fathom" as const,
      id: r.id,
      title: r.title,
      attendeeEmails: r.attendeeEmails,
      start: r.startDatetime,
      deltaFromInterviewMin: deltaMin,
      titleHasCandidateName: titleHasName,
      inTimeWindow,
      emailMatch,
      wouldPair,
    };
  });
  const evaluated = [...evaluatedGrain, ...evaluatedFathom];

  // Also show GRAIN recordings that were DROPPED upstream — owner not
  // whitelisted or title matched a non-hiring pattern. These never reach the
  // cron. Re-fetch raw without filters to surface them.
  const rawDropped: { source: "grain"; id: string; title: string; owners: string[]; reason: string; deltaFromInterviewMin: number | null }[] = [];
  for (const token of grainTokens) {
    let cursor: string | null = null;
    for (let page = 0; page < 5; page++) {
      let u = "https://api.grain.com/_/public-api/recordings";
      if (cursor) u += `?cursor=${encodeURIComponent(cursor)}`;
      const res = await fetch(u, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (!res.ok) break;
      const data = (await res.json()) as { cursor?: string; recordings: { id: string; title: string; owners: string[]; start_datetime: string }[] };
      for (const r of data.recordings ?? []) {
        if (new Date(r.start_datetime).getTime() < new Date(sinceIso).getTime()) continue;
        const ownedByHiring = (r.owners ?? []).some((o) => HIRING_OWNER_EMAILS.has(o.toLowerCase()));
        const droppedByTitle = NON_HIRING_TITLE_PATTERNS.some((p) => p.test(r.title));
        const start = new Date(r.start_datetime).getTime();
        const deltaMin = interviewMs == null ? null : Math.round((start - interviewMs) / 60000);
        if (!ownedByHiring) {
          rawDropped.push({ source: "grain", id: r.id, title: r.title, owners: r.owners ?? [], reason: `owner not in HIRING_OWNER_EMAILS`, deltaFromInterviewMin: deltaMin });
        } else if (droppedByTitle) {
          rawDropped.push({ source: "grain", id: r.id, title: r.title, owners: r.owners ?? [], reason: `title matched non-hiring pattern`, deltaFromInterviewMin: deltaMin });
        }
      }
      cursor = data.cursor ?? null;
      if (!cursor) break;
    }
  }

  const matchingPairs = evaluated.filter((e) => e.wouldPair);
  const nearTime = evaluated.filter((e) => e.deltaFromInterviewMin != null && Math.abs(e.deltaFromInterviewMin) <= 60);

  return NextResponse.json({
    candidate: {
      id: candidate.id,
      name: candidate.name,
      email: candidate.email,
      interview_at: candidate.interview_at,
      interview_score: candidate.interview_score,
      stage: candidate.stage,
      source: candidate.source,
    },
    tokenStatus,
    lookback: { days, sinceIso },
    summary: {
      totalRecordings: evaluated.length,
      grainCount: evaluatedGrain.length,
      fathomCount: evaluatedFathom.length,
      wouldPair: matchingPairs.length,
      nearInterviewTime: nearTime.length,
      droppedUpstreamGrain: rawDropped.length,
    },
    matchingPairs,
    nearInterviewTime: nearTime,
    droppedUpstream: rawDropped.slice(0, 30),
    evaluatedSample: evaluated.slice(0, 10),
  });
}
