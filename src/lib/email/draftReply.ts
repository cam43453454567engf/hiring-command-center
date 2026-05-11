// Drafts an email reply to a candidate using Claude Opus 4.6.
// The hiring manager types short instructions ("reply saying he can use any
// stack he likes" or "tell her the test is on for tomorrow"); Claude turns
// that into a properly written reply that matches the team voice and the prior
// thread context.

import "server-only";
import Anthropic from "@anthropic-ai/sdk";

interface PriorMessage {
  from: "candidate" | "us";
  body: string;
  subject?: string;
}

export interface DraftReplyArgs {
  candidateName: string;
  roleTitle: string | null;
  priorThread: PriorMessage[];
  instruction: string;
  fromName?: string;
}

const SYSTEM_PROMPT = `You write email replies to job candidates on behalf of the hiring team.

Voice + style:
- Direct, warm, no corporate fluff
- Short paragraphs, plain English
- Sign off as "The team" unless told otherwise
- Never use em-dashes (—) or en-dashes (–). Use commas, periods, parentheses, or hyphens (-)
- No emojis unless the user explicitly asks for them

Inputs you receive:
1. The prior email thread (most recent first) so you understand what the candidate asked
2. A short instruction from someone on the team telling you what to say back
3. The candidate's name and the role they applied for

Your job: write the body of the reply email. Just the body, no subject line, no "Hi candidate," / "Best, team" needed (those will be added separately... actually no, INCLUDE the greeting and sign-off, just write the whole body of the email).

Keep it tight. If the instruction is short, the reply should be short. Don't pad. Answer their actual question.

Return ONLY the email body, no JSON, no markdown code fences, no commentary.`;

export async function draftReplyEmail(args: DraftReplyArgs): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY required");
  const client = new Anthropic({ apiKey });

  const lines: string[] = [];
  lines.push(`# Candidate: ${args.candidateName}`);
  if (args.roleTitle) lines.push(`# Role they applied for: ${args.roleTitle}`);
  lines.push("");
  lines.push("# Prior email thread (most recent first)");
  for (const m of args.priorThread) {
    lines.push(`--- ${m.from === "candidate" ? args.candidateName : "Us"} ---`);
    if (m.subject) lines.push(`Subject: ${m.subject}`);
    lines.push(m.body);
    lines.push("");
  }
  lines.push("");
  lines.push("# Instruction from the team");
  lines.push(args.instruction);
  lines.push("");
  lines.push(
    "Now write the reply email body. Greeting + body + sign-off.",
  );

  const message = await client.messages.create({
    model: "claude-opus-4-6",
    max_tokens: 800,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: lines.join("\n") }],
  });

  const text = message.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { text: string }).text)
    .join("")
    .trim();
  return text;
}
