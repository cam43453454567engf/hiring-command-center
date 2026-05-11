// Fathom → hiring interview recording mapper.
//
// Fallback to Grain — some interviews land in Fathom and never sync to Grain.
// We pair Fathom recordings to candidates the same way as Grain (interview_at
// proximity ± name-in-title) but additionally use attendee emails when Fathom
// exposes them, since email match is stronger than time match.
//
// Fathom Public API:
//   base: https://api.fathom.ai/external/v1
//   auth: X-Api-Key: <token>

import "server-only";

const BASE = "https://api.fathom.ai/external/v1";

// Internal-meeting title patterns we always drop. Mirrors the Grain mapper.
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
  /\bstandup\b/i,
  /\bstand.?up\b/i,
  /\bcoaching\b/i,
  /\bdemo\b/i,
  /\bdiscovery\b/i,
];

export interface FathomRecording {
  id: string;
  title: string;
  url: string;
  startDatetime: string;
  endDatetime: string;
  attendeeEmails: string[];
  transcriptPlaintext?: string;
}

interface FathomAPIItem {
  title?: string;
  meeting_title?: string;
  url: string;
  created_at: string;
  scheduled_start_time?: string;
  scheduled_end_time?: string;
  recording_id: number;
  attendees?: Array<{ name?: string; email?: string }>;
  transcript_plaintext?: string;
}

interface FathomAPIResponse {
  items?: FathomAPIItem[];
  next_cursor?: string | null;
}

function looksLikeNonHiring(title: string): boolean {
  return NON_HIRING_TITLE_PATTERNS.some((p) => p.test(title));
}

/**
 * Hiring recording with the source token attached, so the cron knows which
 * key to use when fetching the transcript.
 */
export interface HiringFathomRecording extends FathomRecording {
  sourceToken: string;
}

/**
 * Fetch candidate hiring recordings created since the cutoff across one or
 * more Fathom tokens (one per team member who hosts hiring interviews).
 * Drops obvious non-hiring titles. Final candidate match happens in the cron.
 */
export async function fetchFathomHiringRecordings(
  tokens: string[],
  sinceIso: string,
  maxPages = 10,
): Promise<HiringFathomRecording[]> {
  const seen = new Set<string>();
  const out: HiringFathomRecording[] = [];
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

async function fetchOne(token: string, sinceIso: string, maxPages: number): Promise<FathomRecording[]> {
  const out: FathomRecording[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    let url = `${BASE}/meetings?created_after=${encodeURIComponent(sinceIso)}`;
    if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
    const res = await fetch(url, {
      headers: { "X-Api-Key": token },
      cache: "no-store",
    });
    if (!res.ok) {
      console.error(`[fathom] meetings HTTP ${res.status}`);
      break;
    }
    const data = (await res.json()) as FathomAPIResponse;
    const items = data.items ?? [];

    for (const m of items) {
      const title = m.title || m.meeting_title || "";
      if (looksLikeNonHiring(title)) continue;
      const start = m.scheduled_start_time || m.created_at;
      out.push({
        id: String(m.recording_id),
        title,
        url: m.url,
        startDatetime: start,
        endDatetime: m.scheduled_end_time || start,
        attendeeEmails: (m.attendees ?? [])
          .map((a) => a.email?.toLowerCase().trim())
          .filter((e): e is string => !!e),
        transcriptPlaintext: m.transcript_plaintext,
      });
    }

    cursor = data.next_cursor ?? null;
    if (!cursor || items.length === 0) break;
  }

  return out;
}

/**
 * Fetch a Fathom transcript by recording_id. Some Fathom responses inline
 * the transcript on the meeting object; others require a separate call.
 * Returns plain text or null on failure.
 */
export async function fetchFathomTranscript(
  token: string,
  recordingId: string,
  inline?: string,
): Promise<string | null> {
  if (inline && inline.length > 0) return inline;
  const url = `${BASE}/meetings/${recordingId}/transcript`;
  const res = await fetch(url, {
    headers: { "X-Api-Key": token, Accept: "text/plain, application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    console.error(`[fathom] transcript HTTP ${res.status} for ${recordingId}`);
    return null;
  }
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    const j = (await res.json()) as { transcript_plaintext?: string; text?: string; transcript?: string };
    return j.transcript_plaintext || j.text || j.transcript || null;
  }
  return res.text();
}
