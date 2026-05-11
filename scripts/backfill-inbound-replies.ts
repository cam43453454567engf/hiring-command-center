// Backfills the body of inbound reply notes that were saved with an empty
// body because the route relied on `data.text` from the Resend webhook
// payload (which is metadata-only). Pulls every email from
// `GET /emails/receiving`, matches it to a note by sender + subject + time,
// then rewrites the note body using `GET /emails/receiving/:id`.
//
// Run:  npx --yes tsx scripts/backfill-inbound-replies.ts [--dry-run] [--limit=N]
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local", override: true });
loadEnv({ override: true });

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RESEND_API_KEY = process.env.RESEND_API_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
if (!RESEND_API_KEY) {
  console.error("Missing RESEND_API_KEY");
  process.exit(1);
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const limitArg = args.find((a) => a.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.split("=")[1]) : 200;

interface ReceivedEmailListItem {
  id: string;
  from: string;
  subject: string;
  created_at: string;
}

interface ReceivedEmailFull {
  id: string;
  from: string;
  subject: string;
  text?: string;
  html?: string;
  created_at: string;
}

interface NoteRow {
  id: string;
  candidate_id: string;
  body: string;
  created_at: string;
  author_email: string | null;
}

async function listReceivedEmails(): Promise<ReceivedEmailListItem[]> {
  const out: ReceivedEmailListItem[] = [];
  let cursor: string | null = null;
  // Resend paginates. Walk until we have enough or run out.
  while (out.length < limit) {
    const url = new URL("https://api.resend.com/emails/receiving");
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("after", cursor);
    const r = await fetch(url, {
      headers: { Authorization: `Bearer ${RESEND_API_KEY}` },
    });
    if (!r.ok) {
      throw new Error(`list /emails/receiving → ${r.status} ${await r.text()}`);
    }
    const j = (await r.json()) as {
      data?: ReceivedEmailListItem[];
      has_more?: boolean;
    };
    const page = j.data ?? [];
    out.push(...page);
    if (!j.has_more || page.length === 0) break;
    cursor = page[page.length - 1].id;
  }
  return out.slice(0, limit);
}

async function fetchReceivedEmail(id: string): Promise<ReceivedEmailFull | null> {
  const r = await fetch(`https://api.resend.com/emails/receiving/${id}`, {
    headers: { Authorization: `Bearer ${RESEND_API_KEY}` },
  });
  if (!r.ok) {
    console.warn(`  [skip] ${id} → ${r.status}`);
    return null;
  }
  return (await r.json()) as ReceivedEmailFull;
}

function htmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "")
    .replace(/<div class="gmail_quote[\s\S]*?<\/div>/gi, "")
    .replace(/<div class="gmail_signature[\s\S]*?<\/div>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(p|div|li|tr)[^>]*>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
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
    .trim();
}

function stripQuotedReply(s: string): string {
  const cleaned = s.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const cutoff = cleaned.search(/^>|^On\b.*wrote:/m);
  return cutoff > 0 ? cleaned.slice(0, cutoff).trim() : cleaned;
}

function bodyIsEmpty(noteBody: string): boolean {
  // Walk the lines and pull the slice between the first and last `---`
  // separator. Earlier this used a regex split with `\n---\s*\n` whose
  // greedy `\s*` matched across blank lines and left "---" inside the
  // returned slice, defeating the empty check.
  const lines = noteBody.split("\n");
  const firstDash = lines.findIndex((l) => /^---\s*$/.test(l));
  if (firstDash < 0) return false;
  let lastDash = -1;
  for (let i = lines.length - 1; i > firstDash; i--) {
    if (/^---\s*$/.test(lines[i])) {
      lastDash = i;
      break;
    }
  }
  if (lastDash <= firstDash) return false;
  const inner = lines.slice(firstDash + 1, lastDash).join("\n").trim();
  return inner.length === 0;
}

function buildNoteBody(args: {
  fromName: string | null;
  fromEmail: string;
  subject: string;
  body: string;
}): string {
  const display = args.fromName ?? args.fromEmail;
  return [
    `📧 **Reply from ${display}** (${args.fromEmail})`,
    ``,
    `**Subject:** ${args.subject}`,
    ``,
    `---`,
    args.body,
    `---`,
  ].join("\n");
}

function parseFromHeader(raw: string): { email: string; name: string | null } {
  const angle = raw.match(/<([^>]+)>/);
  if (angle) {
    return {
      email: angle[1].trim().toLowerCase(),
      name: raw.replace(/<[^>]+>/, "").trim().replace(/^"|"$/g, "") || null,
    };
  }
  return { email: raw.trim().toLowerCase(), name: null };
}

async function main() {
  const sb = createClient(SUPABASE_URL!, SUPABASE_SERVICE_ROLE!);

  // Find all empty-body inbound notes from the last 30 days.
  const since = new Date(Date.now() - 30 * 86400e3).toISOString();
  const { data: rawNotes, error } = await sb
    .from("notes")
    .select("id, candidate_id, body, created_at, author_email")
    .gte("created_at", since)
    .ilike("body", "%Reply from%")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw error;

  const empty = (rawNotes ?? []).filter((n) =>
    bodyIsEmpty((n as NoteRow).body),
  ) as NoteRow[];
  console.log(`[backfill] ${empty.length} empty inbound notes in last 30d`);
  if (empty.length === 0) return;

  // List received emails from Resend.
  console.log(`[backfill] fetching received-emails list (limit=${limit})…`);
  const received = await listReceivedEmails();
  console.log(`[backfill] got ${received.length} received emails from Resend`);

  let updated = 0;
  let unmatched = 0;

  for (const note of empty) {
    const noteSubject = note.body.match(/\*\*Subject:\*\*\s*([^\n]+)/)?.[1]?.trim() ?? "";
    const noteFrom = (note.author_email ?? "").toLowerCase();
    const noteTime = new Date(note.created_at).getTime();

    // Match by from + subject, take the closest one in time within ±10 minutes.
    const candidates = received
      .map((r) => ({
        r,
        delta: Math.abs(new Date(r.created_at).getTime() - noteTime),
      }))
      .filter(({ r }) => {
        const parsed = parseFromHeader(r.from);
        return parsed.email === noteFrom && r.subject === noteSubject;
      })
      .sort((a, b) => a.delta - b.delta);

    const best = candidates[0];
    if (!best || best.delta > 10 * 60 * 1000) {
      console.log(
        `  [unmatched] ${note.id} from=${noteFrom} subject="${noteSubject.slice(0, 40)}"`,
      );
      unmatched++;
      continue;
    }

    const full = await fetchReceivedEmail(best.r.id);
    if (!full) {
      unmatched++;
      continue;
    }

    const text = (full.text ?? "").trim() || htmlToText(full.html ?? "");
    const body = stripQuotedReply(text);
    if (!body) {
      console.log(`  [empty-after-fetch] ${note.id} (${noteFrom})`);
      unmatched++;
      continue;
    }

    const parsed = parseFromHeader(full.from);
    const newBody = buildNoteBody({
      fromName: parsed.name,
      fromEmail: parsed.email,
      subject: full.subject,
      body,
    });

    if (dryRun) {
      console.log(`  [dry] ${note.id} ${noteFrom} → ${body.length} chars`);
      updated++;
      continue;
    }

    const { error: upErr } = await sb
      .from("notes")
      .update({ body: newBody })
      .eq("id", note.id);
    if (upErr) {
      console.warn(`  [error] ${note.id}: ${upErr.message}`);
    } else {
      console.log(`  [ok] ${note.id} ${noteFrom} (${body.length} chars)`);
      updated++;
    }
  }

  console.log(
    `[backfill] done — updated=${updated} unmatched=${unmatched} dry=${dryRun}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
