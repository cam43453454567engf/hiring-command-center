// Shared interview-invite logic. Used by:
//   - POST /api/candidates/:id/send-invite (explicit button click)
//   - PATCH /api/candidates/:id (auto-fire when stage moves to interview_requested)
//
// Idempotent: if invited_at is already set, returns { skipped: true } without
// resending. Returns a structured result so callers can react to email failures
// without rolling back the stage change.

import "server-only";
import { sendEmail, firstName } from "./send";
import {
  interviewInviteSubject,
  interviewInviteText,
  interviewInviteHtml,
} from "./templates/interview-invite";
import { getServiceClient } from "../supabase/server";
import type { Candidate, PipelineStage } from "../types";

export interface SendInviteResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  emailId?: string | null;
  error?: string;
}

export async function sendInterviewInvite(candidateId: string): Promise<SendInviteResult> {
  const sb = getServiceClient();

  const { data: candidate, error: fetchErr } = await sb
    .from("candidates")
    .select("*")
    .eq("id", candidateId)
    .single<Candidate>();
  if (fetchErr || !candidate) return { ok: false, error: "candidate not found" };

  if (!candidate.email) return { ok: false, error: "candidate has no email" };
  if (candidate.invited_at) {
    return { ok: true, skipped: true, reason: "invited_at already set" };
  }

  const bookingLink = process.env.CALENDLY_BOOKING_URL;
  if (!bookingLink) return { ok: false, error: "CALENDLY_BOOKING_URL is not set" };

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
    bookingLink,
  };
  const subject = interviewInviteSubject(tplArgs);
  const text = interviewInviteText(tplArgs);
  const html = interviewInviteHtml(tplArgs);

  const sendResult = await sendEmail({ to: candidate.email, subject, text, html });

  // Always log the attempt (success or failure).
  await sb.from("email_log").insert({
    candidate_id: candidate.id,
    kind: "interview_invite",
    to_email: candidate.email,
    subject,
    body: text,
    resend_id: sendResult.id,
    error: sendResult.error,
  });

  if (sendResult.error) {
    return { ok: false, error: sendResult.error };
  }

  // Flip stage + timestamps. (Caller may have already moved stage; the update
  // is idempotent.)
  const nextStage: PipelineStage = "interview_requested";
  const nowIso = new Date().toISOString();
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
    .update({ stage: nextStage, invited_at: nowIso, is_reviewed: true })
    .eq("id", candidate.id);

  // Drop a copy in the candidate's notes so reviewers can see what was sent.
  await sb.from("notes").insert({
    candidate_id: candidate.id,
    author_email: "📧 auto-email",
    body: [
      `📧 **Interview invite sent** to ${candidate.email}`,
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
