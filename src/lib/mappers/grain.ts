// Grain → hiring interview recording mapper.
//
// Fetches recordings from the workspace owned by the workspace owners and
// filters down to "Hiring Intro Call" recordings. For each one we can pull
// the transcript and feed it into the grading model.
//
// Grain Public API:
//   base: https://api.grain.com/_/public-api
//   auth: Bearer <PAT>

import "server-only";

const BASE = "https://api.grain.com/_/public-api";

// Owners who run hiring interviews. Recordings owned by anyone else are dropped.
export const HIRING_OWNER_EMAILS = new Set(
  (process.env.GRAIN_HIRING_OWNERS ?? "cam@pinpointscaling.com,recruiter@example.com")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);

// Internal-meeting title patterns we always drop, even if owned by Cameron or
// Alessandro. The cron's primary candidate match is by interview_at time —
// title is just for excluding obvious non-hiring calls so we don't waste
// transcript fetches.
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

export interface GrainRecording {
  id: string;
  title: string;
  owners: string[];
  url: string;
  publicUrl?: string;
  summary: string;
  startDatetime: string;
  endDatetime: string;
  durationMs: number;
  transcriptTxtUrl?: string;
  intelligenceNotes?: string;
}

interface GrainAPIRecording {
  id: string;
  title: string;
  owners: string[];
  source: string;
  url: string;
  public_url?: string;
  tags: string[];
  summary: string;
  start_datetime: string;
  end_datetime: string;
  duration_ms: number;
  transcript_txt_url?: string;
  intelligence_notes_md?: string;
}

interface GrainAPIResponse {
  cursor?: string;
  recordings: GrainAPIRecording[];
}

function map(r: GrainAPIRecording): GrainRecording {
  return {
    id: r.id,
    title: r.title,
    owners: r.owners ?? [],
    url: r.url,
    publicUrl: r.public_url,
    summary: r.summary ?? "",
    startDatetime: r.start_datetime,
    endDatetime: r.end_datetime,
    durationMs: r.duration_ms,
    transcriptTxtUrl: r.transcript_txt_url,
    intelligenceNotes: r.intelligence_notes_md,
  };
}

function looksLikeNonHiring(title: string): boolean {
  return NON_HIRING_TITLE_PATTERNS.some((p) => p.test(title));
}

/**
 * Hiring recording with its source token attached, so the cron knows which
 * PAT to use when fetching the transcript later.
 */
export interface HiringRecording extends GrainRecording {
  sourceToken: string;
}

/**
 * Fetch candidate hiring recordings created since the given cutoff, across
 * MULTIPLE PATs (one per team member who hosts hiring interviews). We drop
 * recordings whose titles obviously aren't hiring (sales calls, team syncs,
 * onboarding, etc.) — final candidate match happens by interview_at proximity
 * in the cron.
 */
export async function fetchHiringRecordings(
  tokens: string[],
  sinceIso: string,
  maxPages = 20,
): Promise<HiringRecording[]> {
  const seen = new Set<string>();
  const out: HiringRecording[] = [];
  for (const token of tokens) {
    const recs = await fetchOne(token, sinceIso, maxPages);
    for (const r of recs) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({ ...r, sourceToken: token });
    }
  }
  return out;
}

async function fetchOne(token: string, sinceIso: string, maxPages: number): Promise<GrainRecording[]> {
  const out: GrainRecording[] = [];
  let cursor: string | null = null;
  const cutoff = new Date(sinceIso).getTime();

  for (let page = 0; page < maxPages; page++) {
    let url = `${BASE}/recordings`;
    if (cursor) url += `?cursor=${encodeURIComponent(cursor)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) {
      console.error(`[grain] recordings HTTP ${res.status}`);
      break;
    }
    const text = await res.text();
    let data: GrainAPIResponse;
    try {
      data = JSON.parse(text);
    } catch {
      const first = text.indexOf("{");
      if (first < 0) break;
      let depth = 0;
      let end = first;
      for (let i = first; i < text.length; i++) {
        if (text[i] === "{") depth++;
        else if (text[i] === "}") depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
      data = JSON.parse(text.slice(first, end)) as GrainAPIResponse;
    }
    const items = data.recordings ?? [];
    let crossedCutoff = false;
    for (const r of items) {
      const mapped = map(r);
      const ownedByHiringTeam = mapped.owners.some((o) => HIRING_OWNER_EMAILS.has(o.toLowerCase()));
      if (ownedByHiringTeam && !looksLikeNonHiring(mapped.title)) {
        out.push(mapped);
      }
      if (new Date(mapped.startDatetime).getTime() < cutoff) crossedCutoff = true;
    }
    cursor = data.cursor ?? null;
    if (!cursor || items.length === 0 || crossedCutoff) break;
  }
  return out;
}

export async function fetchGrainTranscript(token: string, recordingId: string): Promise<string | null> {
  const url = `${BASE}/recordings/${recordingId}/transcript.txt`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    console.error(`[grain] transcript HTTP ${res.status} for ${recordingId}`);
    return null;
  }
  return res.text();
}

/**
 * Extract the candidate's name from a Grain title. Examples:
 *   "Hiring Intro Call - Jane Doe"           → "Jane Doe"
 *   "Owner Name and Jane Doe (Hiring Intro Call)" → "Jane Doe"
 *   "Owner Name & Jane Doe"            → "Jane Doe"
 */
export function extractProspectFromTitle(title: string): string | null {
  // "Foo - Bar" → take Bar (often "Hiring Intro Call - Candidate Name")
  const dashSplit = title.split(/\s+[-–]\s+/);
  if (dashSplit.length === 2) {
    const right = dashSplit[1].replace(/\(.*?\)/g, "").trim();
    if (right && !/hiring/i.test(right)) return right;
  }
  // "X and Y" or "X & Y" → take Y if X is a known team member.
  const andMatch = title.match(/^\s*(\w+)\s*[&xX]\s*([^()]+?)(?:\s*\(.*\))?\s*$/);
  if (andMatch) {
    const [, left, right] = andMatch;
    if (/^(cameron|cam|alessandro)$/i.test(left.trim())) {
      return right.trim();
    }
  }
  return null;
}
