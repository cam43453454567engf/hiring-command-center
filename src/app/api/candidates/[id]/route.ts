import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import type { PipelineStage } from "@/lib/types";
import { PIPELINE_STAGES } from "@/lib/types";
import { notifyStarredCandidate } from "@/lib/slack/notify";
import { sendInterviewInvite } from "@/lib/email/sendInterviewInvite";
import { sendRejection } from "@/lib/email/sendRejection";
import { sendBench } from "@/lib/email/sendBench";

// Stages that we consider "before" interview_requested. Moving from one of
// these to interview_requested is the trigger for auto-firing the invite.
const PRE_INVITE_STAGES = new Set<PipelineStage>(["applied"]);

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const body = (await req.json()) as {
    stage?: PipelineStage;
    is_pinned?: boolean;
    is_reviewed?: boolean;
  };

  if (body.stage && !PIPELINE_STAGES.includes(body.stage)) {
    return NextResponse.json({ error: "invalid stage" }, { status: 400 });
  }

  const sb = getServiceClient();

  // Need prior state for stage history + pin transition detection.
  const needPrior = body.stage !== undefined || body.is_pinned !== undefined;
  let prior: { stage: PipelineStage; is_pinned: boolean } | null = null;
  if (needPrior) {
    const { data: existing } = await sb
      .from("candidates")
      .select("stage, is_pinned")
      .eq("id", id)
      .single<{ stage: PipelineStage; is_pinned: boolean }>();
    prior = existing;
  }

  if (body.stage && prior && prior.stage !== body.stage) {
    await sb.from("stage_history").insert({
      candidate_id: id,
      from_stage: prior.stage,
      to_stage: body.stage,
      changed_by_email: null,
    });
  }

  const updates: Record<string, unknown> = {};
  if (body.stage !== undefined) updates.stage = body.stage;
  if (body.is_pinned !== undefined) updates.is_pinned = body.is_pinned;
  if (body.is_reviewed !== undefined) updates.is_reviewed = body.is_reviewed;

  const { data, error } = await sb
    .from("candidates")
    .update(updates)
    .eq("id", id)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Fire Slack notification when a candidate transitions to starred (false → true).
  const starJustTurnedOn =
    body.is_pinned === true && prior !== null && prior.is_pinned === false;
  let slackNotified = false;
  if (starJustTurnedOn && data) {
    let roleTitle = "—";
    if (data.role_id) {
      const { data: roleRow } = await sb
        .from("roles")
        .select("title")
        .eq("id", data.role_id)
        .maybeSingle<{ title: string }>();
      if (roleRow?.title) roleTitle = roleRow.title;
    }
    console.log("[slack] firing starred-candidate notify", {
      candidateId: data.id,
      name: data.name,
      roleTitle,
    });
    try {
      await notifyStarredCandidate({
        name: data.name,
        email: data.email ?? null,
        roleTitle,
        candidateId: data.id,
        location: data.location ?? null,
        loomUrl: data.loom_url ?? null,
      });
      slackNotified = true;
      console.log("[slack] starred-candidate notify done");
    } catch (err) {
      console.warn("[slack] starred notify failed:", err);
    }
  }

  // Auto-fire interview invite when stage flips into interview_requested for
  // the first time. Idempotent (helper checks invited_at).
  let inviteSent = false;
  let inviteError: string | undefined;
  if (
    body.stage === "interview_requested" &&
    prior &&
    PRE_INVITE_STAGES.has(prior.stage) &&
    data &&
    !data.invited_at
  ) {
    try {
      const result = await sendInterviewInvite(id);
      if (result.ok && !result.skipped) inviteSent = true;
      else if (!result.ok) inviteError = result.error;
    } catch (err) {
      inviteError = err instanceof Error ? err.message : String(err);
      console.warn("[send-invite] auto-fire failed:", err);
    }
  }

  // Auto-fire rejection email when stage flips to disqualified. Idempotent
  // (helper checks email_log for prior rejection).
  let rejectionSent = false;
  let rejectionError: string | undefined;
  if (body.stage === "disqualified" && prior && prior.stage !== "disqualified") {
    try {
      const result = await sendRejection(id);
      if (result.ok && !result.skipped) rejectionSent = true;
      else if (!result.ok) rejectionError = result.error;
    } catch (err) {
      rejectionError = err instanceof Error ? err.message : String(err);
      console.warn("[send-rejection] auto-fire failed:", err);
    }
  }

  // Auto-fire bench email when stage flips to bench. Same idempotency pattern.
  let benchSent = false;
  let benchError: string | undefined;
  if (body.stage === "bench" && prior && prior.stage !== "bench") {
    try {
      const result = await sendBench(id);
      if (result.ok && !result.skipped) benchSent = true;
      else if (!result.ok) benchError = result.error;
    } catch (err) {
      benchError = err instanceof Error ? err.message : String(err);
      console.warn("[send-bench] auto-fire failed:", err);
    }
  }

  return NextResponse.json({
    candidate: data,
    slackNotified,
    inviteSent,
    inviteError,
    rejectionSent,
    rejectionError,
    benchSent,
    benchError,
  });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const sb = getServiceClient();
  const { error } = await sb.from("candidates").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
