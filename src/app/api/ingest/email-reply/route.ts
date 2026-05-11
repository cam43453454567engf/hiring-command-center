import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getServiceClient } from "@/lib/supabase/server";
import { findCandidate } from "@/lib/matching";
import { notifyCandidateEmailReply } from "@/lib/slack/notify";
import type { Candidate, Role } from "@/lib/types";

// Resend signs webhooks with Svix. The header values look like:
//   svix-id: msg_xxx
//   svix-timestamp: <unix>
//   svix-signature: v1,<base64>
// where the signature is HMAC-SHA256 of `${id}.${timestamp}.${rawBody}` with
// the secret bytes (Svix secrets are base64-encoded after the "whsec_" prefix).
function verifyResendSignature(
  rawBody: string,
  headers: Headers,
): boolean {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return true;
  const id = headers.get("svix-id");
  const ts = headers.get("svix-timestamp");
  const sigHeader = headers.get("svix-signature");
  if (!id || !ts || !sigHeader) return false;

  const secretBytes = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signedContent = `${id}.${ts}.${rawBody}`;
  const expected = crypto
    .createHmac("sha256", secretBytes)
    .update(signedContent)
    .digest("base64");

  // svix-signature can be a space-separated list: "v1,abc v1,def"
  for (const part of sigHeader.split(" ")) {
    const [, sig] = part.split(",");
    if (!sig) continue;
    try {
      if (
        crypto.timingSafeEqual(
          Buffer.from(sig, "base64"),
          Buffer.from(expected, "base64"),
        )
      ) {
        return true;
      }
    } catch {
      // length mismatch — skip
    }
  }
  return false;
}

// Resend sends `from` in different shapes depending on the event source.
// Outbound delivery events use `{ name, email }`; inbound (email.received)
// usually comes as a string `"Name <email@x.com>"` or as `{ address, name }`,
// and sometimes as an array. We accept all of them.
type LooseAddress =
  | string
  | string[]
  | { name?: string; email?: string; address?: string }
  | { name?: string; email?: string; address?: string }[]
  | null
  | undefined;

interface ResendInboundPayload {
  type?: string;
  data?: {
    from?: LooseAddress;
    to?: LooseAddress;
    subject?: string;
    text?: string;
    html?: string;
    email_id?: string;
    message_id?: string;
    headers?: { name: string; value: string }[];
    received_at?: string;
  };
}

// Resend's `email.received` webhook is metadata-only — `from`, `subject`,
// `email_id` — and OMITS the body. Fetch the full email via the inbound API
// so we can render what the candidate actually wrote.
//
// IMPORTANT: outbound and inbound emails live on DIFFERENT endpoints.
//   GET /emails/:id            → outbound only (404 for inbound)
//   GET /emails/receiving/:id  → inbound (returns text + html)
async function fetchResendEmailBody(
  emailId: string,
): Promise<{ text: string; html: string } | null> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`https://api.resend.com/emails/receiving/${emailId}`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    if (!res.ok) {
      console.warn(`[email-reply] resend GET /emails/receiving/${emailId} → ${res.status}`);
      return null;
    }
    const json = (await res.json()) as { text?: string; html?: string };
    return {
      text: typeof json.text === "string" ? json.text : "",
      html: typeof json.html === "string" ? json.html : "",
    };
  } catch (err) {
    console.warn("[email-reply] fetch body failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

function parseAddress(raw: LooseAddress): { email: string | null; name: string | null } {
  if (!raw) return { email: null, name: null };
  // Normalize arrays — take the first entry.
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v == null) return { email: null, name: null };

  if (typeof v === "string") {
    // "Display Name <user@example.com>" or just "user@example.com".
    const angle = v.match(/<([^>]+)>/);
    if (angle) {
      const name = v.replace(/<[^>]+>/, "").trim().replace(/^"|"$/g, "");
      return { email: angle[1].trim().toLowerCase(), name: name || null };
    }
    const trimmed = v.trim();
    return { email: trimmed.includes("@") ? trimmed.toLowerCase() : null, name: null };
  }

  // Object form. Resend uses `email` for outbound, `address` for inbound.
  const email = (v.email ?? v.address ?? null);
  return {
    email: email ? email.toString().trim().toLowerCase() : null,
    name: v.name ?? null,
  };
}

/**
 * Strip the quoted-reply tail ("> On <date> ... wrote:") so we keep only
 * what the candidate actually wrote, not the original email we sent. Returns
 * the FULL trimmed body — short caller-side snippets are made separately.
 */
function stripQuotedReply(body: string): string {
  const cleaned = body.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const quoteCutoff = cleaned.search(/^>|^On\b.*wrote:/m);
  return quoteCutoff > 0 ? cleaned.slice(0, quoteCutoff).trim() : cleaned;
}

/**
 * Convert an HTML email body into readable plain text. Resend often sends
 * `data.html` without `data.text` for inbound replies (especially from
 * Gmail/Outlook web clients), and previously we stored an empty body in
 * those cases — leaving the Action Needed page showing only "---".
 */
function htmlToText(html: string): string {
  if (!html) return "";
  return (
    html
      // Gmail's quote/signature wrappers — drop entirely.
      .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "")
      .replace(/<div class="gmail_quote[\s\S]*?<\/div>/gi, "")
      .replace(/<div class="gmail_signature[\s\S]*?<\/div>/gi, "")
      // Outlook quoted body.
      .replace(/<div[^>]*id="?(divRplyFwdMsg|appendonsend)"?[\s\S]*$/gi, "")
      // Replace <br>, <p>, list items with newlines so paragraphs survive.
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(p|div|li|tr)[^>]*>/gi, "\n")
      // Style/script content is noise.
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      // Strip the rest of the tags.
      .replace(/<[^>]+>/g, "")
      // Decode the few entities we actually see in inbound mail.
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

function snippet(body: string, max = 280): string {
  const trimmed = stripQuotedReply(body);
  return trimmed.length > max ? trimmed.slice(0, max).trimEnd() + "…" : trimmed;
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyResendSignature(raw, req.headers)) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  let body: ResendInboundPayload;
  try {
    body = JSON.parse(raw) as ResendInboundPayload;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  // Resend may send other event types (delivery, bounce, etc) on the same
  // endpoint — only act on inbound.
  if (body.type && body.type !== "email.received" && body.type !== "inbound.email") {
    return NextResponse.json({ ok: true, ignored: true, type: body.type });
  }

  const data = body.data ?? {};
  const fromParsed = parseAddress(data.from);
  const fromEmail = fromParsed.email;
  const fromName = fromParsed.name;
  const subject = data.subject ?? "(no subject)";

  // The webhook payload itself rarely contains the body — only metadata. If
  // `data.email_id` is present we follow up with a GET /emails/{id} fetch
  // against the Resend API to pull the real text/html. Confirmed shape via
  // an actual production payload.
  let inlineText = typeof data.text === "string" ? data.text : "";
  let inlineHtml = typeof data.html === "string" ? data.html : "";
  if ((!inlineText.trim() && !inlineHtml.trim()) && data.email_id) {
    const fetched = await fetchResendEmailBody(data.email_id);
    if (fetched) {
      inlineText = fetched.text;
      inlineHtml = fetched.html;
    }
  }
  const textBody =
    (inlineText.trim() ? inlineText : "") || htmlToText(inlineHtml);
  if (!textBody) {
    console.warn(
      "[email-reply] empty body from",
      fromEmail ?? "(unknown)",
      "— payload keys:",
      Object.keys(data),
      "email_id:",
      data.email_id,
    );
  }
  if (!fromEmail) {
    // Log the keys we did receive so we can debug future shape changes
    // without dumping potentially-PII full bodies into the logs.
    console.warn(
      "[email-reply] missing from.email — payload keys:",
      Object.keys(data),
      "from shape:",
      typeof data.from,
      Array.isArray(data.from) ? "(array)" : "",
    );
    return NextResponse.json({ error: "missing from.email" }, { status: 400 });
  }

  const sb = getServiceClient();
  const matchResult = await findCandidate(sb, { email: fromEmail, name: fromName });
  if (!matchResult) {
    console.warn(
      `[email-reply] no candidate matched ${fromEmail} (subject="${subject}")`,
    );
    return NextResponse.json({
      ok: true,
      matched: false,
      reason: `no candidate matched ${fromEmail}`,
    });
  }
  const candidate: Candidate = matchResult.candidate;

  const fullBody = stripQuotedReply(textBody);
  const sn = snippet(textBody);
  // Prefer the explicit display name; otherwise use the matched candidate's
  // name; otherwise fall back to the bare email. Never show "email (email)".
  const displayName = fromName ?? candidate.name ?? fromEmail;

  // Diagnostic: when the extracted body is empty, attach a truncated dump of
  // the raw Resend payload so we can see exactly which fields the webhook
  // sent without needing Vercel log access. Helps adapt to new shapes.
  let diagnosticBlock = "";
  if (!fullBody.trim()) {
    const dataKeys = Object.keys(data);
    const sample = JSON.stringify(data).slice(0, 1500);
    diagnosticBlock = [
      ``,
      `_diagnostic: Resend payload had empty body. Keys: ${dataKeys.join(", ")}._`,
      `_text len: ${(data.text ?? "").length} · html len: ${(typeof data.html === "string" ? data.html.length : 0)}_`,
      ``,
      `\`\`\``,
      sample,
      `\`\`\``,
    ].join("\n");
  }

  const noteBody = [
    `📧 **Reply from ${displayName}** (${fromEmail})`,
    ``,
    `**Subject:** ${subject}`,
    ``,
    `---`,
    fullBody || diagnosticBlock,
    `---`,
  ].join("\n");

  await sb.from("notes").insert({
    candidate_id: candidate.id,
    body: noteBody,
    author_email: fromEmail,
    is_pinned: false,
  });

  let roleTitle = "—";
  if (candidate.role_id) {
    const { data: roleRow } = await sb
      .from("roles")
      .select("title")
      .eq("id", candidate.role_id)
      .maybeSingle<Pick<Role, "title">>();
    if (roleRow?.title) roleTitle = roleRow.title;
  }

  try {
    await notifyCandidateEmailReply({
      candidateId: candidate.id,
      candidateName: candidate.name,
      fromEmail,
      fromName,
      roleTitle,
      subject,
      snippet: sn,
    });
  } catch (err) {
    console.warn("[slack] email-reply notify failed:", err);
  }

  return NextResponse.json({
    ok: true,
    matched: true,
    candidateId: candidate.id,
  });
}
