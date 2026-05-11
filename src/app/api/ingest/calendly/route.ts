import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getServiceClient } from "@/lib/supabase/server";
import { notifyInterviewBooked, notifyInterviewCanceled } from "@/lib/slack/notify";
import { findCandidate } from "@/lib/matching";
import type { Candidate, PipelineStage } from "@/lib/types";

// Only fire pipeline + Slack actions for this Calendly event type.
// Configurable via env in case the event gets renamed; falls back to the
// canonical name. Match is case + whitespace insensitive.
const HIRING_EVENT_NAME = (process.env.CALENDLY_HIRING_EVENT_NAME || "Hiring Intro Call")
  .trim()
  .toLowerCase();

// Calendly v2 webhook signature spec:
//   header: Calendly-Webhook-Signature: t=<unix>,v1=<hex>
//   v1 = HMAC-SHA256(signingKey, `${t}.${rawBody}`) hex-encoded
function verifySignature(rawBody: string, header: string | null): boolean {
  const key = process.env.CALENDLY_WEBHOOK_SIGNING_KEY;
  if (!key) return true;
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const [k, v] = p.split("=");
      return [k.trim(), (v ?? "").trim()];
    }),
  ) as Record<string, string>;
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  const expected = crypto
    .createHmac("sha256", key)
    .update(`${t}.${rawBody}`)
    .digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(v1, "hex"), Buffer.from(expected, "hex"));
  } catch {
    return false;
  }
}

interface CalendlyPayload {
  event?: string;
  payload?: {
    uri?: string;
    email?: string;
    name?: string;
    questions_and_answers?: { question?: string; answer?: string }[];
    scheduled_event?: {
      start_time?: string;
      end_time?: string;
      uri?: string;
      name?: string;
    };
    cancellation?: {
      reason?: string;
      canceled_by?: string;
    };
  };
}

function extractPhone(qa: { question?: string; answer?: string }[] | undefined): string | null {
  if (!qa) return null;
  for (const item of qa) {
    const q = (item.question || "").toLowerCase();
    if (q.includes("phone") || q.includes("number") || q.includes("whatsapp") || q.includes("mobile")) {
      const a = (item.answer || "").trim();
      if (a) return a;
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  const signature = req.headers.get("calendly-webhook-signature");
  if (!verifySignature(raw, signature)) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  let body: CalendlyPayload;
  try {
    body = JSON.parse(raw) as CalendlyPayload;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const evt = body.event;
  const inviteeUri = body.payload?.uri ?? null;
  const inviteeEmail = body.payload?.email ?? null;
  const inviteeName = body.payload?.name ?? null;
  const inviteePhone = extractPhone(body.payload?.questions_and_answers);
  const startTime = body.payload?.scheduled_event?.start_time ?? null;
  const eventName = (body.payload?.scheduled_event?.name ?? "").trim();

  if (!evt || !inviteeEmail) {
    return NextResponse.json({ error: "missing event or email" }, { status: 400 });
  }

  if (evt !== "invitee.created" && evt !== "invitee.canceled") {
    return NextResponse.json({ ok: true, ignored: true, event: evt });
  }

  // Drop bookings on any other Calendly event (sales calls, onboarding, etc.).
  if (eventName.toLowerCase() !== HIRING_EVENT_NAME) {
    return NextResponse.json({
      ok: true,
      ignored: true,
      reason: `event "${eventName}" is not a hiring interview`,
    });
  }

  const sb = getServiceClient();

  const matchResult = await findCandidate(sb, {
    email: inviteeEmail,
    phone: inviteePhone,
    name: inviteeName,
  });
  let candidate: Candidate;
  let autoCreated = false;
  if (matchResult) {
    candidate = matchResult.candidate;
  } else {
    // No application on file — auto-create a placeholder candidate so the
    // booking still shows up in the pipeline. Team will need to assign a role
    // and review manually. Cancellation flow doesn't auto-create — silently
    // ignore cancels for unknown invitees.
    if (evt === "invitee.canceled") {
      return NextResponse.json({
        ok: true,
        matched: false,
        ignored: true,
        reason: "cancellation for unknown invitee — nothing to revert",
      });
    }
    const submissionId = inviteeUri || `calendly-${Date.now()}-${inviteeEmail}`;
    const { data: created, error: insertErr } = await sb
      .from("candidates")
      .insert({
        name: inviteeName || inviteeEmail || "Unknown candidate",
        email: inviteeEmail,
        phone: inviteePhone,
        source: "calendly",
        source_form_id: null,
        source_submission_id: submissionId,
        stage: "interview_booked",
        applied_at: new Date().toISOString(),
        booked_at: new Date().toISOString(),
        interview_at: startTime,
        is_pinned: false,
        is_reviewed: true,
        raw_payload: body.payload as Record<string, unknown>,
      })
      .select("*")
      .single();
    if (insertErr) {
      // If the unique (source, source_submission_id) constraint fires, the
      // webhook already created this row — fetch it instead.
      if (insertErr.code === "23505") {
        const { data: existing } = await sb
          .from("candidates")
          .select("*")
          .eq("source", "calendly")
          .eq("source_submission_id", submissionId)
          .maybeSingle<Candidate>();
        if (!existing) {
          return NextResponse.json({ error: insertErr.message }, { status: 500 });
        }
        candidate = existing;
      } else {
        return NextResponse.json({ error: insertErr.message }, { status: 500 });
      }
    } else {
      candidate = created as Candidate;
      autoCreated = true;
    }
  }

  let roleTitle = "—";
  if (candidate.role_id) {
    const { data: roleRow } = await sb
      .from("roles")
      .select("title")
      .eq("id", candidate.role_id)
      .maybeSingle<{ title: string }>();
    if (roleRow?.title) roleTitle = roleRow.title;
  }

  if (evt === "invitee.created") {
    const nextStage: PipelineStage = "interview_booked";
    if (candidate.stage !== nextStage) {
      await sb.from("stage_history").insert({
        candidate_id: candidate.id,
        from_stage: candidate.stage,
        to_stage: nextStage,
        changed_by_email: null,
      });
    }
    const { error: updateErr } = await sb
      .from("candidates")
      .update({
        stage: nextStage,
        booked_at: new Date().toISOString(),
        interview_at: startTime,
        is_reviewed: true,
      })
      .eq("id", candidate.id);
    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }
    try {
      await notifyInterviewBooked({
        candidateId: candidate.id,
        name: candidate.name,
        email: candidate.email,
        roleTitle,
        startTime,
        autoCreated,
      });
    } catch (err) {
      console.warn("[slack] interview-booked notify failed:", err);
    }
    return NextResponse.json({
      ok: true,
      matched: !!matchResult,
      matchedOn: matchResult?.matchedOn ?? (autoCreated ? "auto-created" : null),
      action: "booked",
      candidateId: candidate.id,
      interview_at: startTime,
    });
  }

  // invitee.canceled — revert stage and notify.
  const revertStage: PipelineStage = "interview_requested";
  if (candidate.stage !== revertStage) {
    await sb.from("stage_history").insert({
      candidate_id: candidate.id,
      from_stage: candidate.stage,
      to_stage: revertStage,
      changed_by_email: null,
    });
  }
  const { error: updateErr } = await sb
    .from("candidates")
    .update({
      stage: revertStage,
      booked_at: null,
      interview_at: null,
    })
    .eq("id", candidate.id);
  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }
  try {
    await notifyInterviewCanceled({
      candidateId: candidate.id,
      name: candidate.name,
      email: candidate.email,
      roleTitle,
      startTime,
      reason: body.payload?.cancellation?.reason ?? null,
      canceledBy: body.payload?.cancellation?.canceled_by ?? null,
    });
  } catch (err) {
    console.warn("[slack] interview-canceled notify failed:", err);
  }
  return NextResponse.json({
    ok: true,
    matched: true,
    matchedOn: matchResult?.matchedOn ?? null,
    action: "canceled",
    candidateId: candidate.id,
  });
}
