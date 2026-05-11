import type { NormalizedApplication } from "@/lib/types";
import {
  buildQAPairs,
  joinIfArray,
  matchAll,
  matchReferralSource,
  type FlatField,
} from "@/lib/ingest/normalize";

const API_BASE = process.env.JOTFORM_API_BASE ?? "https://eu-api.jotform.com";

interface JotFormAnswer {
  name?: string;
  order?: string;
  text?: string;
  type?: string;
  answer?: unknown;
  prettyFormat?: string;
}

interface JotFormSubmission {
  id: string;
  form_id: string;
  created_at: string;
  updated_at?: string;
  status?: string;
  answers: Record<string, JotFormAnswer>;
}

interface JotFormListResponse {
  content: JotFormSubmission[];
  resultSet?: { offset: number; limit: number; count: number };
  responseCode: number;
}

export function qaPairsFromJotFormPayload(
  sub: JotFormSubmission,
): { label: string; value: string }[] {
  return buildQAPairs(flattenAnswers(sub.answers ?? {}));
}

function flattenAnswers(answers: Record<string, JotFormAnswer>): FlatField[] {
  return Object.values(answers).map((a) => ({
    label: (a.text ?? a.name ?? "").toString(),
    value: joinIfArray(a.prettyFormat ?? a.answer),
  }));
}

export function normalizeJotFormSubmission(
  sub: JotFormSubmission,
): NormalizedApplication {
  const fields = flattenAnswers(sub.answers ?? {});
  const matched = matchAll(fields);
  return {
    source: "jotform",
    source_form_id: sub.form_id,
    source_submission_id: sub.id,
    applied_at: new Date(sub.created_at).toISOString(),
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
    raw_payload: sub as unknown as Record<string, unknown>,
    qa_pairs: buildQAPairs(fields),
    referral_source_raw: matchReferralSource(fields),
  };
}

export async function fetchJotFormSubmissions(opts: {
  apiKey: string;
  formId: string;
  sinceIso?: string; // ISO timestamp lower bound
  limit?: number;
}): Promise<JotFormSubmission[]> {
  const { apiKey, formId, sinceIso, limit = 1000 } = opts;

  // JotForm filter uses "created_at:gt" with "YYYY-MM-DD HH:MM:SS"
  const filter = sinceIso
    ? encodeURIComponent(
        JSON.stringify({ "created_at:gt": sinceIso.slice(0, 19).replace("T", " ") }),
      )
    : null;

  const results: JotFormSubmission[] = [];
  let offset = 0;
  const pageSize = 100;

  while (true) {
    const url =
      `${API_BASE}/form/${formId}/submissions` +
      `?apiKey=${apiKey}&limit=${pageSize}&offset=${offset}&orderby=created_at` +
      (filter ? `&filter=${filter}` : "");

    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`JotForm ${formId} list failed ${res.status}: ${text}`);
    }
    const data = (await res.json()) as JotFormListResponse;
    const page = Array.isArray(data.content) ? data.content : [];
    results.push(...page);
    if (page.length < pageSize || results.length >= limit) break;
    offset += pageSize;
  }

  return results.slice(0, limit);
}

export async function fetchJotFormSubmissionById(opts: {
  apiKey: string;
  submissionId: string;
}): Promise<JotFormSubmission | null> {
  const { apiKey, submissionId } = opts;
  const res = await fetch(
    `${API_BASE}/submission/${submissionId}?apiKey=${apiKey}`,
    { cache: "no-store" },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { content: JotFormSubmission };
  return data.content ?? null;
}
