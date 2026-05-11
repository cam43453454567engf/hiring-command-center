import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getServiceClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/email/send";
import { draftReplyEmail } from "@/lib/email/draftReply";

const SLACK_API = "https://slack.com/api";
const SLACK_TOKEN = process.env.SLACK_BOT_TOKEN;
const SLACK_SIGNING_SECRET = process.env.SLACK_SIGNING_SECRET;
const HIRING_CHANNEL = process.env.SLACK_CHANNEL_HIRING_APPS ?? "";

// Slack signs every event with the request timestamp + raw body. The signature
// scheme is documented at https://api.slack.com/authentication/verifying-requests-from-slack.
// We require a SLACK_SIGNING_SECRET in prod; in dev (no secret) we skip verification.
function verifySlackSignature(rawBody: string, headers: Headers): boolean {
  if (!SLACK_SIGNING_SECRET) return true;
  const ts = headers.get("x-slack-request-timestamp");
  const sig = headers.get("x-slack-signature");
  if (!ts || !sig) return false;
  // Reject events older than 5 min to prevent replay attacks.
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 60 * 5) return false;
  const base = `v0:${ts}:${rawBody}`;
  const expected = `v0=${crypto
    .createHmac("sha256", SLACK_SIGNING_SECRET)
    .update(base)
    .digest("hex")}`;
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

interface SlackEvent {
  type: string;
  text?: string;
  user?: string;
  ts?: string;
  thread_ts?: string;
  channel?: string;
  bot_id?: string;
  subtype?: string;
}

interface SlackEnvelope {
  type: string; // "url_verification" | "event_callback"
  challenge?: string;
  event?: SlackEvent;
  event_id?: string;
}

interface ConversationsRepliesResponse {
  ok: boolean;
  messages?: Array<{
    ts: string;
    metadata?: {
      event_type?: string;
      event_payload?: {
        candidate_id?: string;
        reply_to_email?: string;
        subject?: string;
      };
    };
  }>;
  error?: string;
}

interface UsersInfoResponse {
  ok: boolean;
  user?: { profile?: { email?: string; real_name?: string } };
}

async function slack<T>(method: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${SLACK_API}/${method}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${SLACK_TOKEN}` } });
  return (await res.json()) as T;
}

async function reactCheck(channel: string, ts: string) {
  if (!SLACK_TOKEN) return;
  await fetch(`${SLACK_API}/reactions.add`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SLACK_TOKEN}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({ channel, timestamp: ts, name: "white_check_mark" }),
  });
}

async function postThreadReply(channel: string, threadTs: string, text: string) {
  if (!SLACK_TOKEN) return;
  await fetch(`${SLACK_API}/chat.postMessage`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SLACK_TOKEN}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({ channel, thread_ts: threadTs, text }),
  });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifySlackSignature(raw, req.headers)) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  let envelope: SlackEnvelope;
  try {
    envelope = JSON.parse(raw) as SlackEnvelope;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  // Slack initial handshake when we add the events URL.
  if (envelope.type === "url_verification") {
    return NextResponse.json({ challenge: envelope.challenge });
  }

  if (envelope.type !== "event_callback" || !envelope.event) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const event = envelope.event;

  // Only act on human thread replies in the hiring channel.
  // Skip: edits / deletes (subtype set), bot's own messages, top-level posts.
  if (event.type !== "message" || event.subtype) return NextResponse.json({ ok: true, ignored: true });
  if (event.bot_id) return NextResponse.json({ ok: true, ignored: true });
  if (!event.thread_ts || event.thread_ts === event.ts) {
    return NextResponse.json({ ok: true, ignored: true });
  }
  if (event.channel && event.channel !== HIRING_CHANNEL) {
    return NextResponse.json({ ok: true, ignored: true, reason: "wrong channel" });
  }
  if (!event.text || !event.text.trim()) return NextResponse.json({ ok: true, ignored: true });

  // Pull the parent message so we can read our metadata.
  const replies = await slack<ConversationsRepliesResponse>("conversations.replies", {
    channel: event.channel!,
    ts: event.thread_ts,
    limit: "1",
    include_all_metadata: "true",
  });
  if (!replies.ok || !replies.messages || replies.messages.length === 0) {
    return NextResponse.json({ ok: true, ignored: true, reason: "parent not found" });
  }
  const parent = replies.messages[0];
  const meta = parent.metadata?.event_payload;
  if (parent.metadata?.event_type !== "candidate_email_reply" || !meta?.candidate_id || !meta.reply_to_email) {
    return NextResponse.json({ ok: true, ignored: true, reason: "parent not a candidate-reply thread" });
  }

  // Look up the human's email so we can attribute the note.
  let authorEmail = "slack@hiring";
  if (event.user) {
    const u = await slack<UsersInfoResponse>("users.info", { user: event.user });
    if (u.ok && u.user?.profile?.email) authorEmail = u.user.profile.email;
  }

  const sb = getServiceClient();

  // Look up candidate + role for context, plus recent notes (so the drafter
  // can read the prior thread).
  const { data: candidate } = await sb
    .from("candidates")
    .select("id,name,role_id")
    .eq("id", meta.candidate_id)
    .maybeSingle<{ id: string; name: string; role_id: string | null }>();
  if (!candidate) {
    return NextResponse.json({ error: "candidate not found" }, { status: 404 });
  }
  let roleTitle: string | null = null;
  if (candidate.role_id) {
    const { data: roleRow } = await sb
      .from("roles")
      .select("title")
      .eq("id", candidate.role_id)
      .maybeSingle<{ title: string }>();
    roleTitle = roleRow?.title ?? null;
  }
  const { data: recentNotes } = await sb
    .from("notes")
    .select("body, author_email, created_at")
    .eq("candidate_id", meta.candidate_id)
    .order("created_at", { ascending: false })
    .limit(6);

  // Build a compact prior-thread view from notes that look like email send/reply.
  // Most recent first. Each entry is either "candidate" or "us".
  const priorThread: { from: "candidate" | "us"; body: string; subject?: string }[] = [];
  for (const n of recentNotes ?? []) {
    const body = (n.body as string) || "";
    if (body.startsWith("📧") || body.startsWith(":envelope_with_arrow:")) {
      priorThread.push({ from: "candidate", body: stripNoteFraming(body) });
    } else if (body.startsWith("📤") || body.startsWith("📨")) {
      priorThread.push({ from: "us", body: stripNoteFraming(body) });
    }
  }

  // Decide mode: if Cameron prefixes with "verbatim:" or "raw:" we send the
  // text exactly. Otherwise we treat it as an instruction and let Claude draft.
  const text = (event.text as string).trim();
  const verbatim = /^(verbatim|raw|literal):\s*/i.test(text);
  const instruction = text.replace(/^(verbatim|raw|literal):\s*/i, "");
  // Strip Slack @-mentions like <@U123ABC> from the instruction so Claude
  // doesn't think those are part of the message.
  const cleanInstruction = instruction.replace(/<@[A-Z0-9]+>/g, "").trim();

  let emailBody: string;
  try {
    emailBody = verbatim
      ? cleanInstruction
      : await draftReplyEmail({
          candidateName: candidate.name,
          roleTitle,
          priorThread,
          instruction: cleanInstruction,
          fromName: authorEmail.split("@")[0],
        });
  } catch (err) {
    await postThreadReply(
      event.channel!,
      event.thread_ts,
      `:warning: Drafter failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return NextResponse.json({ error: "draft failed" }, { status: 500 });
  }

  const subject = meta.subject?.toLowerCase().startsWith("re:")
    ? meta.subject
    : `Re: ${meta.subject ?? "Your application"}`;
  const result = await sendEmail({
    to: meta.reply_to_email,
    subject,
    text: emailBody,
  });

  if (result.error) {
    await postThreadReply(
      event.channel!,
      event.thread_ts,
      `:warning: Failed to send email: ${result.error}`,
    );
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  // Log the outgoing message as a note on the candidate.
  await sb.from("notes").insert({
    candidate_id: meta.candidate_id,
    body: [
      `📨 **Reply sent via Slack** by ${authorEmail}${verbatim ? " (verbatim)" : " (AI-drafted)"}`,
      ``,
      `**To:** ${meta.reply_to_email}`,
      `**Subject:** ${subject}`,
      ``,
      `---`,
      emailBody,
      `---`,
    ].join("\n"),
    author_email: authorEmail,
    is_pinned: false,
  });

  // Echo back into the Slack thread so the team sees what actually got sent.
  const echo = verbatim
    ? `:envelope: *Sent verbatim to ${meta.reply_to_email}:*\n>>> ${emailBody.replace(/\n/g, "\n>>> ")}`
    : `:robot_face: *AI-drafted reply sent to ${meta.reply_to_email}:*\n>>> ${emailBody.replace(/\n/g, "\n>>> ")}`;
  await postThreadReply(event.channel!, event.thread_ts, echo);
  await reactCheck(event.channel!, event.ts!);

  return NextResponse.json({ ok: true, sent: true, candidateId: meta.candidate_id });
}

function stripNoteFraming(body: string): string {
  return body
    .replace(/<!--[^>]*-->/g, "")
    .replace(/^📧[^\n]*\n+\*\*Subject:\*\*[^\n]*\n+/m, "")
    .replace(/^📤[^\n]*\n+\*\*Subject:\*\*[^\n]*\n+/m, "")
    .replace(/^📨[^\n]*\n+\*\*To:\*\*[^\n]*\n+\*\*Subject:\*\*[^\n]*\n+/m, "")
    .replace(/^---\n/, "")
    .replace(/\n---\s*$/, "")
    .trim();
}
