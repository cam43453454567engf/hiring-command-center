// Sends the our "we like you, but no opening right now — we'll be in touch"
// email and ensures the candidate is in the Bench stage. Idempotent: skips
// if email_log already has a 'bench' entry for this candidate so we don't
// double-email if the stage gets toggled back and forth.

import "server-only";
import { sendEmail, firstName } from "./send";
import { benchSubject, benchText, benchHtml } from "./templates/bench";
import { getServiceClient } from "../supabase/server";
import type { Candidate, PipelineStage } from "../types";

export interface SendBenchResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  emailId?: string | null;
  error?: string;
}

export async function sendBench(candidateId: string): Promise<SendBenchResult> {
  const sb = getServiceClient();

  const { data: candidate, error: fetchErr } = await sb
    .from("candidates")
    .select("*")
    .eq("id", candidateId)
    .single<Candidate>();
  if (fetchErr || !candidate) return { ok: false, error: "candidate not found" };
  if (!candidate.email) return { ok: false, error: "candidate has no email" };

  // Idempotency: don't send if a successful bench email already went out.
  const { data: priorLog } = await sb
    .from("email_log")
    .select("resend_id, error")
    .eq("candidate_id", candidate.id)
    .eq("kind", "bench")
    .is("error", null)
    .limit(1);
  if (priorLog && priorLog.length > 0) {
    if (candidate.stage !== "bench") {
      await sb.from("stage_history").insert({
        candidate_id: candidate.id,
        from_stage: candidate.stage,
        to_stage: "bench",
        changed_by_email: null,
      });
      await sb
        .from("candidates")
        .update({ stage: "bench", is_reviewed: true })
        .eq("id", candidate.id);
    }
    return { ok: true, skipped: true, reason: "bench email already sent" };
  }

  let roleTitle = "the role";
  if (candidate.role_id) {
    const { data: roleRow } = await sb
      .from("roles")
      .select("title")
      .eq("id", candidate.role_id)
      .maybeSingle<{ title: string }>();
    if (roleRow?.title) roleTitle = roleRow.title;
  }

  const tplArgs = {
    firstName: firstName(candidate.name),
    roleTitle,
  };
  const subject = benchSubject(tplArgs);
  const text = benchText(tplArgs);
  const html = benchHtml(tplArgs);

  const sendResult = await sendEmail({
    to: candidate.email,
    subject,
    text,
    html,
  });

  await sb.from("email_log").insert({
    candidate_id: candidate.id,
    kind: "bench",
    to_email: candidate.email,
    subject,
    body: text,
    resend_id: sendResult.id,
    error: sendResult.error,
  });

  if (sendResult.error) {
    return { ok: false, error: sendResult.error };
  }

  // Make sure the stage reflects the bench move.
  const nextStage: PipelineStage = "bench";
  if (candidate.stage !== nextStage) {
    await sb.from("stage_history").insert({
      candidate_id: candidate.id,
      from_stage: candidate.stage,
      to_stage: nextStage,
      changed_by_email: null,
    });
  }
  await sb
    .from("candidates")
    .update({ stage: nextStage, is_reviewed: true })
    .eq("id", candidate.id);

  await sb.from("notes").insert({
    candidate_id: candidate.id,
    author_email: "📧 auto-email",
    body: [
      `📧 **Bench email sent** to ${candidate.email}`,
      ``,
      `**Subject:** ${subject}`,
      ``,
      `---`,
      text,
      `---`,
    ].join("\n"),
  });

  return { ok: true, emailId: sendResult.id };
}
