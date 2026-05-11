import type { NormalizedApplication } from "@/lib/types";
import {
  buildQAPairs,
  joinIfArray,
  matchAll,
  matchReferralSource,
  type FlatField,
} from "@/lib/ingest/normalize";

const API_BASE = "https://api.typeform.com";

interface TypeFormContactInfo {
  email?: string;
  phone_number?: string;
  first_name?: string;
  last_name?: string;
}

interface TypeFormAnswer {
  field: { id: string; type: string; ref?: string; title?: string };
  type: string;
  text?: string;
  email?: string;
  phone_number?: string;
  url?: string;
  boolean?: boolean;
  number?: number;
  choice?: { label?: string; other?: string };
  choices?: { labels?: string[]; other?: string };
  date?: string;
  file_url?: string;
  contact_info?: TypeFormContactInfo;
}

interface TypeFormResponseItem {
  response_id: string;
  submitted_at: string;
  landed_at?: string;
  answers?: TypeFormAnswer[];
  hidden?: Record<string, string>;
  definition?: {
    id: string;
    title?: string;
    fields?: { id: string; title?: string; ref?: string; type?: string }[];
  };
}

interface TypeFormResponseList {
  items: TypeFormResponseItem[];
  total_items: number;
  page_count: number;
}

function valueFromAnswer(a: TypeFormAnswer): string {
  if (a.text) return a.text;
  if (a.email) return a.email;
  if (a.phone_number) return a.phone_number;
  if (a.url) return a.url;
  if (a.file_url) return a.file_url;
  if (a.number !== undefined) return String(a.number);
  if (a.boolean !== undefined) return a.boolean ? "Yes" : "No";
  if (a.choice?.label) return a.choice.label;
  if (a.choice?.other) return a.choice.other;
  if (a.choices?.labels) return joinIfArray(a.choices.labels);
  if (a.date) return a.date;
  // Typeform's "contact_info" field bundles email + phone in one answer.
  // We surface both as separate flat fields below; here we just return a
  // human-readable joined string for any matchAll regex that isn't email/phone.
  if (a.contact_info) {
    const parts: string[] = [];
    if (a.contact_info.email) parts.push(a.contact_info.email);
    if (a.contact_info.phone_number) parts.push(a.contact_info.phone_number);
    if (a.contact_info.first_name || a.contact_info.last_name) {
      parts.push(`${a.contact_info.first_name ?? ""} ${a.contact_info.last_name ?? ""}`.trim());
    }
    return parts.join(" • ");
  }
  return "";
}

/**
 * Typeform's /responses endpoint doesn't always include field titles in the
 * embedded definition payload. The cron is responsible for fetching the form
 * definition separately via fetchTypeFormFieldTitles() and passing the
 * resulting title map into the mapper.
 */
type FieldTitleMap = Record<string, string>;

export function qaPairsFromTypeFormPayload(
  item: TypeFormResponseItem,
  titles: FieldTitleMap = {},
): { label: string; value: string }[] {
  return buildQAPairs(flattenAnswers(item, titles));
}

function flattenAnswers(item: TypeFormResponseItem, titles: FieldTitleMap = {}): FlatField[] {
  const out: FlatField[] = [];
  for (const a of item.answers ?? []) {
    const label = (
      titles[a.field.id] ??
      item.definition?.fields?.find((f) => f.id === a.field.id)?.title ??
      a.field.title ??
      a.field.ref ??
      ""
    ).toString();
    out.push({ label, value: valueFromAnswer(a) });
    // The unified hiring form has its email + phone as a "contact info" field
    // whose Q label is just "What's your contact information?" — that doesn't
    // match RE_EMAIL or RE_PHONE in normalize.ts. Same problem when those
    // fields are split into discrete email / phone_number answers. So push
    // synthetic Email / Phone rows whenever the answer carries those types.
    if (a.contact_info?.email) out.push({ label: "Email", value: a.contact_info.email });
    if (a.contact_info?.phone_number) out.push({ label: "Phone", value: a.contact_info.phone_number });
    if (a.type === "email" && a.email) out.push({ label: "Email", value: a.email });
    if (a.type === "phone_number" && a.phone_number) out.push({ label: "Phone", value: a.phone_number });
  }
  return out;
}

function answerByLabel(
  item: TypeFormResponseItem,
  titles: FieldTitleMap,
  labelMatch: RegExp,
): string | null {
  for (const a of item.answers ?? []) {
    const label =
      titles[a.field.id] ??
      item.definition?.fields?.find((f) => f.id === a.field.id)?.title ??
      a.field.title ??
      a.field.ref ??
      "";
    if (labelMatch.test(label)) {
      const v = valueFromAnswer(a).trim();
      if (v) return v;
    }
  }
  return null;
}

export function normalizeTypeFormResponse(
  formId: string,
  item: TypeFormResponseItem,
  fieldTitles: FieldTitleMap = {},
): NormalizedApplication {
  const fields = flattenAnswers(item, fieldTitles);
  const matched = matchAll(fields);
  return {
    source: "typeform",
    source_form_id: formId,
    source_submission_id: item.response_id,
    applied_at: new Date(item.submitted_at).toISOString(),
    name: matched.name ?? "(no name)",
    email: matched.email,
    phone: matched.phone,
    location: matched.location,
    loom_url: matched.loom_url,
    portfolio_url: matched.portfolio_url,
    availability: matched.availability,
    ai_tech_experience: matched.ai_tech_experience,
    current_situation: matched.current_situation,
    monthly_earnings: matched.monthly_earnings,
    ultimate_goal: matched.ultimate_goal,
    position_answer: answerByLabel(item, fieldTitles, /position\s+are\s+you\s+applying|what\s+position/i),
    department_answer: answerByLabel(item, fieldTitles, /department\s+are\s+you\s+applying|what\s+department/i),
    raw_payload: item as unknown as Record<string, unknown>,
    qa_pairs: buildQAPairs(fields),
    referral_source_raw: matchReferralSource(fields),
  };
}

/**
 * Fetch the form definition once and return a fieldId -> title map. Cache for
 * the duration of one cron invocation by passing the result to every mapper
 * call. The /responses endpoint sometimes returns an empty definition.fields,
 * which is why we have to fetch this separately.
 */
export async function fetchTypeFormFieldTitles(opts: {
  token: string;
  formId: string;
}): Promise<FieldTitleMap> {
  const { token, formId } = opts;
  const res = await fetch(`${API_BASE}/forms/${formId}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) return {};
  const data = (await res.json()) as { fields?: { id: string; title?: string }[] };
  const out: FieldTitleMap = {};
  for (const f of data.fields ?? []) {
    if (f.id && f.title) out[f.id] = f.title;
  }
  return out;
}

export async function fetchTypeFormResponses(opts: {
  token: string;
  formId: string;
  sinceIso?: string;
  limit?: number;
}): Promise<TypeFormResponseItem[]> {
  const { token, formId, sinceIso, limit = 1000 } = opts;
  const results: TypeFormResponseItem[] = [];
  const pageSize = 1000; // Typeform max
  let before: string | null = null;

  while (true) {
    const params = new URLSearchParams();
    params.set("page_size", String(pageSize));
    if (sinceIso) params.set("since", sinceIso);
    if (before) params.set("before", before);

    const res = await fetch(
      `${API_BASE}/forms/${formId}/responses?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      },
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`TypeForm ${formId} list failed ${res.status}: ${text}`);
    }
    const data = (await res.json()) as TypeFormResponseList;
    const page = Array.isArray(data.items) ? data.items : [];
    results.push(...page);
    if (page.length < pageSize || results.length >= limit) break;
    const oldest = page[page.length - 1];
    if (!oldest) break;
    before = oldest.response_id;
  }
  return results.slice(0, limit);
}

export async function fetchTypeFormResponseById(opts: {
  token: string;
  formId: string;
  responseId: string;
}): Promise<TypeFormResponseItem | null> {
  const { token, formId, responseId } = opts;
  const params = new URLSearchParams();
  params.set("included_response_ids", responseId);
  const res = await fetch(
    `${API_BASE}/forms/${formId}/responses?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as TypeFormResponseList;
  return data.items?.[0] ?? null;
}
