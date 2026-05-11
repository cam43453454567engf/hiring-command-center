// Sends the our rejection email and moves the candidate to the Bad Fit
// (disqualified) stage. Idempotent: skips if email_log already has a
// 'rejection' entry for this candidate so we don't double-email if the
// stage gets toggled back and forth.

import "server-only";
import { sendEmail, firstName } from "./send";
import {
  rejectionSubject,
  rejectionText,
  rejectionHtml,
} from "./templates/rejection";
import { getServiceClient } from "../supabase/server";
import type { Candidate, PipelineStage } from "../types";

export interface SendRejectionResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  emailId?: string | null;
  error?: string;
}

export async function sendRejection(candidateId: string): Promise<SendRejectionResult> {
  const sb = getServiceClient();

  const { data: candidate, error: fetchErr } = await sb
    .from("candidates")
    .select("*")
    .eq("id", candidateId)
    .single<Candidate>();
  if (fetchErr || !candidate) return { ok: false, error: "candidate not found" };
  if (!candidate.email) return { ok: false, error: "candidate has no email" };

  // Idempotency: don't send if a successful rejection email already went out.
  const { data: priorLog } = await sb
    .from("email_log")
    .select("resend_id, error")
    .eq("candidate_id", candidate.id)
    .eq("kind", "rejection")
    .is("error", null)
    .limit(1);
  if (priorLog && priorLog.length > 0) {
    // Make sure stage is at least disqualified, even if we skip the send.
    if (candidate.stage !== "disqualified") {
      await sb.from("stage_history").insert({
        candidate_id: candidate.id,
        from_stage: candidate.stage,
        to_stage: "disqualified",
        changed_by_email: null,
      });
      await sb
        .from("candidates")
        .update({ stage: "disqualified", is_reviewed: true })
        .eq("id", candidate.id);
    }
    return { ok: true, skipped: true, reason: "rejection already sent" };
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
  const subject = rejectionSubject(tplArgs);
  const text = rejectionText(tplArgs);
  const html = rejectionHtml(tplArgs);

  const sendResult = await sendEmail({
    to: candidate.email,
    subject,
    text,
    html,
  });

  await sb.from("email_log").insert({
    candidate_id: candidate.id,
    kind: "rejection",
    to_email: candidate.email,
    subject,
    body: text,
    resend_id: sendResult.id,
    error: sendResult.error,
  });

  if (sendResult.error) {
    return { ok: false, error: sendResult.error };
  }

  // Flip stage to disqualified (Bad Fit).
  const nextStage: PipelineStage = "disqualified";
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

  // Drop a note so the team can see the rejection went out.
  await sb.from("notes").insert({
    candidate_id: candidate.id,
    author_email: "📧 auto-email",
    body: [
      `📧 **Rejection email sent** to ${candidate.email}`,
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
