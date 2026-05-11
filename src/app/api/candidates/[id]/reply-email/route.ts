// Send an email reply to a candidate from inside the dashboard (Action Needed
// page). Same plumbing as the Slack-thread reply flow: optional Claude draft,
// then sendEmail, then write a note so the inbound thread is visibly resolved.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/email/send";
import { draftReplyEmail } from "@/lib/email/draftReply";
import type { Candidate, Note, Role } from "@/lib/types";

interface ReplyBody {
  mode: "ai" | "verbatim";
  text: string;
}

function extractReplyContext(notes: Pick<Note, "body" | "created_at">[]): {
  email: string | null;
  subject: string | null;
  inboundBody: string | null;
} {
  for (const n of notes) {
    if (!n.body.includes("Reply from")) continue;
    const emailMatch = n.body.match(/\(([^()\s]+@[^()\s]+)\)/);
    const subjectMatch = n.body.match(/\*\*Subject:\*\*\s*([^\n]+)/);
    const splitMarker = n.body.split(/\n---\s*\n/);
    const inboundBody = splitMarker.length >= 2 ? splitMarker[1].split(/\n---/)[0].trim() : null;
    return {
      email: emailMatch?.[1] ?? null,
      subject: subjectMatch?.[1]?.trim() ?? null,
      inboundBody,
    };
  }
  return { email: null, subject: null, inboundBody: null };
}

function buildPriorThread(notes: Pick<Note, "body">[]): { from: "candidate" | "us"; body: string; subject?: string }[] {
  const out: { from: "candidate" | "us"; body: string; subject?: string }[] = [];
  for (const n of notes) {
    const body = n.body;
    if (body.includes("Reply from")) {
      out.push({ from: "candidate", body });
    } else if (
      body.includes("Reply sent via Slack") ||
      body.includes("Test project email sent") ||
      body.includes("Interview invite sent") ||
      body.includes("Rejection email sent")
    ) {
      out.push({ from: "us", body });
    }
  }
  return out.slice(0, 6);
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as Partial<ReplyBody>;
  const mode = body.mode === "verbatim" ? "verbatim" : "ai";
  const text = (body.text ?? "").trim();
  if (!text) {
    return NextResponse.json({ error: "text is required" }, { status: 400 });
  }

  const sb = getServiceClient();
  const { data: candidate } = await sb
    .from("candidates")
    .select("*")
    .eq("id", id)
    .maybeSingle<Candidate>();
  if (!candidate) return NextResponse.json({ error: "candidate not found" }, { status: 404 });

  const { data: notes } = await sb
    .from("notes")
    .select("body, created_at")
    .eq("candidate_id", id)
    .order("created_at", { ascending: false })
    .limit(10);

  const { email: emailFromNote, subject: subjectFromNote } = extractReplyContext(notes ?? []);
  const toEmail = emailFromNote ?? candidate.email;
  if (!toEmail) {
    return NextResponse.json({ error: "no candidate email available" }, { status: 400 });
  }

  let role: Role | null = null;
  if (candidate.role_id) {
    const { data: r } = await sb.from("roles").select("*").eq("id", candidate.role_id).maybeSingle<Role>();
    role = r ?? null;
  }

  let emailBody = text;
  if (mode === "ai") {
    try {
      emailBody = await draftReplyEmail({
        candidateName: candidate.name,
        roleTitle: role?.title ?? null,
        priorThread: buildPriorThread(notes ?? []),
        instruction: text,
      });
    } catch (err) {
      return NextResponse.json(
        { error: `drafter failed: ${err instanceof Error ? err.message : String(err)}` },
        { status: 500 },
      );
    }
  }

  const subject = subjectFromNote
    ? subjectFromNote.toLowerCase().startsWith("re:")
      ? subjectFromNote
      : `Re: ${subjectFromNote}`
    : `Re: Your application for ${role?.title ?? "the role"}`;

  const result = await sendEmail({ to: toEmail, subject, text: emailBody });
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  // Use the same outbound marker pattern the Slack handler does so the
  // Action Needed query treats this as a resolved reply.
  await sb.from("notes").insert({
    candidate_id: id,
    author_email: "dashboard@hiring",
    body: [
      `📨 **Reply sent via Slack** by dashboard${mode === "ai" ? " (AI-drafted)" : " (verbatim)"}`,
      ``,
      `**To:** ${toEmail}`,
      `**Subject:** ${subject}`,
      ``,
      `---`,
      emailBody,
      `---`,
    ].join("\n"),
  });

  return NextResponse.json({ ok: true, sent: true, body: emailBody, subject, to: toEmail });
}
