import { getServiceClient } from "@/lib/supabase/server";
import type { Candidate, NormalizedApplication, Role } from "@/lib/types";
import { DEFAULT_CHECKLIST } from "@/lib/config";

export interface UpsertResult {
  inserted: boolean;
  candidateId: string;
  role: Role | null;
}

async function getRoleForForm(
  source: "jotform" | "typeform",
  formId: string,
): Promise<Role | null> {
  const sb = getServiceClient();
  const column = source === "jotform" ? "jotform_id" : "typeform_id";
  const { data, error } = await sb
    .from("roles")
    .select("*")
    .eq(column, formId)
    .maybeSingle();
  if (error) throw error;
  return (data as Role) ?? null;
}

async function seedChecklist(candidateId: string) {
  const sb = getServiceClient();
  const rows: {
    candidate_id: string;
    stage: string;
    label: string;
    sort_order: number;
  }[] = [];
  for (const [stage, items] of Object.entries(DEFAULT_CHECKLIST)) {
    for (const item of items) {
      rows.push({
        candidate_id: candidateId,
        stage,
        label: item.label,
        sort_order: item.sort_order,
      });
    }
  }
  if (rows.length) {
    await sb.from("checklist_items").insert(rows);
  }
}

export async function upsertApplication(
  app: NormalizedApplication,
  options?: {
    /** Pre-resolved role to attach the candidate to. Used by the unified
     *  Typeform pass that routes by position answer instead of form_id. */
    overrideRole?: Role | null;
  },
): Promise<UpsertResult> {
  const sb = getServiceClient();
  const role =
    options?.overrideRole ?? (await getRoleForForm(app.source, app.source_form_id));

  // Guardrail — if no role can be resolved, skip.
  if (!role) {
    return { inserted: false, candidateId: "", role: null };
  }

  // Check existing by (source, source_submission_id) unique constraint.
  const { data: existing } = await sb
    .from("candidates")
    .select("id")
    .eq("source", app.source)
    .eq("source_submission_id", app.source_submission_id)
    .maybeSingle();

  if (existing?.id) {
    return { inserted: false, candidateId: existing.id, role };
  }

  const { data, error } = await sb
    .from("candidates")
    .insert({
      role_id: role.id,
      name: app.name,
      email: app.email,
      phone: app.phone,
      location: app.location,
      loom_url: app.loom_url,
      portfolio_url: app.portfolio_url,
      availability: app.availability,
      ai_tech_experience: app.ai_tech_experience,
      current_situation: app.current_situation,
      monthly_earnings: app.monthly_earnings,
      ultimate_goal: app.ultimate_goal,
      source: app.source,
      source_form_id: app.source_form_id,
      source_submission_id: app.source_submission_id,
      stage: "applied",
      applied_at: app.applied_at,
      raw_payload: app.raw_payload,
      qa_pairs: app.qa_pairs,
      referral_source_raw: app.referral_source_raw,
    })
    .select("id")
    .single();

  if (error) throw error;
  await seedChecklist(data.id);

  // Fire-and-forget the briefing summary so the form-sync cron isn't blocked
  // by the Anthropic round-trip. Failure is non-fatal — the user can hit
  // "Regenerate" in the drawer.
  void generateAndStoreSummary(data.id, role).catch((err) => {
    console.warn("[upsert] summary generation failed:", err instanceof Error ? err.message : err);
  });

  // Same pattern for the referral source bucket (powers the Sources donut).
  if (app.referral_source_raw) {
    void categorizeAndStoreReferralSource(data.id, app.referral_source_raw).catch((err) => {
      console.warn(
        "[upsert] referral source categorization failed:",
        err instanceof Error ? err.message : err,
      );
    });
  }

  return { inserted: true, candidateId: data.id, role };
}

export async function categorizeAndStoreReferralSource(
  candidateId: string,
  rawAnswer: string,
): Promise<string | null> {
  const sb = getServiceClient();
  // Dynamic import — referralSource.ts uses `server-only` which throws under
  // tsx. Mirrors the candidateSummary pattern.
  const { categorizeReferralSource } = await import("@/lib/grading/referralSource");
  const bucket = await categorizeReferralSource(rawAnswer);
  await sb
    .from("candidates")
    .update({ referral_source_bucket: bucket })
    .eq("id", candidateId);
  return bucket;
}

export async function generateAndStoreSummary(
  candidateId: string,
  role: Role | null,
): Promise<string | null> {
  const sb = getServiceClient();
  const { data: row } = await sb
    .from("candidates")
    .select("*")
    .eq("id", candidateId)
    .maybeSingle<Candidate>();
  if (!row) return null;
  // Dynamic import — candidateSummary.ts pulls in `server-only`, which throws
  // when the file is loaded outside a Next.js server bundle (e.g. our backlog
  // tsx scripts). Loading lazily keeps prod identical and unblocks scripts.
  const { generateCandidateSummary } = await import("@/lib/grading/candidateSummary");
  const summary = await generateCandidateSummary(row, role);
  await sb
    .from("candidates")
    .update({
      summary,
      summary_generated_at: new Date().toISOString(),
    })
    .eq("id", candidateId);
  return summary;
}
