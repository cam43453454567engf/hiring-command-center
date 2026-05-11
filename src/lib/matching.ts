import type { Candidate } from "./types";
import type { SupabaseClient } from "@supabase/supabase-js";

export function normalizeEmail(raw: string | null | undefined): string {
  if (!raw) return "";
  const lower = raw.toLowerCase().trim();
  const at = lower.indexOf("@");
  if (at < 0) return lower;
  const local = lower.slice(0, at);
  const domain = lower.slice(at + 1);
  // Strip "+tag" subaddressing on every provider; gmail also ignores dots in the local part.
  const noPlus = local.split("+")[0];
  const cleanLocal = domain === "gmail.com" || domain === "googlemail.com"
    ? noPlus.replace(/\./g, "")
    : noPlus;
  return `${cleanLocal}@${domain}`;
}

export function normalizePhone(raw: string | null | undefined): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  // Take the last 10 digits to be country-code agnostic. Two phones from
  // different countries with the same trailing 10 will collide, but that is
  // rare enough to accept for our scale.
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function normalizeName(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function nameTokens(name: string): Set<string> {
  return new Set(normalizeName(name).split(" ").filter((t) => t.length >= 2));
}

function nameSimilarity(a: string, b: string): number {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.max(ta.size, tb.size);
}

export interface MatchInput {
  email?: string | null;
  phone?: string | null;
  name?: string | null;
}

export interface MatchResult {
  candidate: Candidate;
  matchedOn: "email" | "phone" | "name";
  confidence: number;
}

/**
 * Find a candidate by email → phone → name, in that order of preference.
 *
 * - Email: normalized comparison handles +tags and gmail dot-folding.
 * - Phone: last-10-digits comparison ignores country codes / formatting.
 * - Name: token-overlap ratio; only accepted at >= 0.5 to avoid false positives
 *   like two "John Smith"s.
 *
 * Returns the best single match, or null if nothing crosses the bar.
 */
export async function findCandidate(
  sb: SupabaseClient,
  input: MatchInput,
): Promise<MatchResult | null> {
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const name = normalizeName(input.name);

  if (!email && !phone && !name) return null;

  // Pull every candidate row once. At our scale (hundreds → low thousands)
  // this is faster than three round-trips and gives us full normalization
  // power that SQL alone can't express.
  const { data, error } = await sb.from("candidates").select("*");
  if (error || !data) return null;
  const all = data as Candidate[];

  if (email) {
    const exact = all.find((c) => normalizeEmail(c.email) === email);
    if (exact) return { candidate: exact, matchedOn: "email", confidence: 1 };
  }

  if (phone) {
    const phoneHits = all.filter((c) => {
      const cp = normalizePhone(c.phone);
      return cp.length >= 7 && cp === phone;
    });
    if (phoneHits.length === 1) {
      return { candidate: phoneHits[0], matchedOn: "phone", confidence: 0.9 };
    }
    // If multiple share a phone, prefer the one whose name overlaps the input.
    if (phoneHits.length > 1 && name) {
      const ranked = phoneHits
        .map((c) => ({ c, score: nameSimilarity(c.name, name) }))
        .sort((a, b) => b.score - a.score);
      if (ranked[0].score >= 0.3) {
        return { candidate: ranked[0].c, matchedOn: "phone", confidence: 0.8 };
      }
    }
  }

  if (name) {
    const ranked = all
      .map((c) => ({ c, score: nameSimilarity(c.name, name) }))
      .filter((x) => x.score >= 0.5)
      .sort((a, b) => b.score - a.score);
    if (ranked.length === 1 || (ranked.length > 1 && ranked[0].score - ranked[1].score >= 0.2)) {
      return { candidate: ranked[0].c, matchedOn: "name", confidence: ranked[0].score };
    }
  }

  return null;
}
