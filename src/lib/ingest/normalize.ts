// Heuristic field-matching — applications have different labels across forms,
// so we match by normalized label substring.

const RE_NAME = /\b(full\s?name|your\s?name|name)\b/i;
const RE_EMAIL = /\bemail\b/i;
const RE_PHONE = /\b(phone|mobile|whatsapp|contact\s?number)\b/i;
const RE_LOCATION = /\b(location|country|city|where)\b/i;
const RE_LOOM = /\b(loom|video|intro\s?video)\b/i;
const RE_PORTFOLIO = /\b(portfolio|links?|work\s?samples?|website)\b/i;
const RE_AVAILABILITY = /\b(availability|hours|full.?time|part.?time)\b/i;
const RE_AITECH = /\b(ai|tech|claude|openclaw|cursor|experience)\b/i;
const RE_CURRENT = /\b(current\s?(situation|role|work)|what.*doing\s?now)\b/i;
const RE_EARNINGS = /\b(monthly\s?earnings?|current\s?income|salary|make)\b/i;
const RE_GOAL = /\b(goal|ultimate|aspirations?|dream|why)\b/i;
const RE_REFERRAL = /\bwhere\s+did\s+you\s+hear\b|\bhow\s+(did|do)\s+you\s+hear\b|\bhear\s+about\s+(this|us|the\s+job|the\s+role|the\s+opportunity)\b/i;

export interface FlatField {
  label: string;
  value: string;
}

function joinIfArray(v: unknown): string {
  if (Array.isArray(v)) return v.filter(Boolean).join(", ");
  if (v && typeof v === "object") return JSON.stringify(v);
  return v == null ? "" : String(v);
}

function normalizeLabel(s: string): string {
  return s.replace(/[_\-]+/g, " ");
}

export function matchField(
  fields: FlatField[],
  re: RegExp,
): string | null {
  for (const f of fields) {
    if (re.test(normalizeLabel(f.label)) && f.value.trim()) return f.value.trim();
  }
  return null;
}

export function matchName(fields: FlatField[]): string | null {
  // Prefer literal "name" field; fall back to first + last combination.
  const direct = matchField(fields, RE_NAME);
  if (direct) return direct;
  const first = fields.find((f) => /\bfirst\s?name\b/i.test(normalizeLabel(f.label)))?.value;
  const last = fields.find((f) => /\blast\s?name\b/i.test(normalizeLabel(f.label)))?.value;
  if (first || last) return [first, last].filter(Boolean).join(" ").trim();
  return null;
}

// Question labels we render via dedicated drawer fields (Email, Phone, Loom, …)
// or that hold internal routing data. Excluded from qa_pairs so the drawer's
// generic Q&A list doesn't duplicate them.
const QA_EXCLUDE_LABEL = [
  RE_NAME,
  RE_EMAIL,
  RE_PHONE,
  RE_LOCATION,
  RE_LOOM,
  RE_PORTFOLIO,
  RE_AVAILABILITY,
  /^(first|last)\s?name$/i,
  /position\s+are\s+you\s+applying|what\s+position/i,
  /department\s+are\s+you\s+applying|what\s+department/i,
  RE_REFERRAL,
];

export function matchReferralSource(fields: FlatField[]): string | null {
  return matchField(fields, RE_REFERRAL);
}

export function buildQAPairs(fields: FlatField[]): { label: string; value: string }[] {
  const seen = new Set<string>();
  const out: { label: string; value: string }[] = [];
  for (const f of fields) {
    const label = (f.label ?? "").toString().trim();
    const value = (f.value ?? "").toString().trim();
    if (!label || !value) continue;
    const norm = normalizeLabel(label);
    if (QA_EXCLUDE_LABEL.some((re) => re.test(norm))) continue;
    const key = `${label.toLowerCase()}::${value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, value });
  }
  return out;
}

// Location must NOT match "Where did you hear about this job?" — `where` is in
// RE_LOCATION and `matchField` returns the first hit in field order, so the
// referral question wins and pollutes location with answers like "Instagram"
// or "Job board".
function matchLocation(fields: FlatField[]): string | null {
  for (const f of fields) {
    const norm = normalizeLabel(f.label);
    if (RE_REFERRAL.test(norm)) continue;
    if (RE_LOCATION.test(norm) && f.value.trim()) return f.value.trim();
  }
  return null;
}

export function matchAll(fields: FlatField[]) {
  return {
    name: matchName(fields),
    email: matchField(fields, RE_EMAIL),
    phone: matchField(fields, RE_PHONE),
    location: matchLocation(fields),
    loom_url: matchField(fields, RE_LOOM),
    portfolio_url: matchField(fields, RE_PORTFOLIO),
    availability: matchField(fields, RE_AVAILABILITY),
    ai_tech_experience: matchField(fields, RE_AITECH),
    current_situation: matchField(fields, RE_CURRENT),
    monthly_earnings: matchField(fields, RE_EARNINGS),
    ultimate_goal: matchField(fields, RE_GOAL),
  };
}

export { joinIfArray };
