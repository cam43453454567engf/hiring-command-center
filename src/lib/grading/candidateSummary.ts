// Quick "who is this and what do I need to know" summary, generated from the
// application + qualification fields. Pinned at the top of the Notes tab so
// the interviewer can scan it before jumping on the call without reading the
// raw application.
//
// Uses Claude Haiku — cheap, fast, plenty for a 3-5 bullet briefing.

import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { Candidate, Role } from "../types";

const SYSTEM_PROMPT = `You write tight pre-interview briefings for hiring managers at this company.

Output exactly 3-5 markdown bullets. No preamble, no headings, no closing line.

Each bullet should be ONE sentence. Together they should answer:
- Who is this person? (background, role they're applying for, where they are)
- What's their relevant experience or evidence of skill?
- What's their current situation / motivation?
- What's the single most interesting or concerning thing to ask about?

Use bold (**...**) for the 1-3 words that matter most in each bullet. No fluff. If a field is missing, skip it — don't pad. Quote specific phrases from the application when they're striking.`;

function buildUserMessage(candidate: Candidate, role: Role | null): string {
  const lines: string[] = [];
  lines.push(`Name: ${candidate.name}`);
  if (role?.title) lines.push(`Role applied for: ${role.title}`);
  if (candidate.location) lines.push(`Location: ${candidate.location}`);
  if (candidate.availability) lines.push(`Availability: ${candidate.availability}`);
  if (candidate.current_situation) lines.push(`Current situation: ${candidate.current_situation}`);
  if (candidate.monthly_earnings) lines.push(`Current monthly earnings: ${candidate.monthly_earnings}`);
  if (candidate.ai_tech_experience) lines.push(`Self-reported AI/tech experience: ${candidate.ai_tech_experience}`);
  if (candidate.portfolio_url) lines.push(`Portfolio: ${candidate.portfolio_url}`);
  if (candidate.loom_url) lines.push(`Loom intro: ${candidate.loom_url}`);
  if (candidate.ultimate_goal) lines.push(`Stated goal: ${candidate.ultimate_goal}`);
  if (candidate.application_score_summary) {
    lines.push("");
    lines.push(`AI scoring rationale (already computed): ${candidate.application_score_summary}`);
  }
  return lines.join("\n");
}

export async function generateCandidateSummary(
  candidate: Candidate,
  role: Role | null,
): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is required");
  const client = new Anthropic({ apiKey });

  const message = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 500,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildUserMessage(candidate, role) }],
  });

  const text = message.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { text: string }).text)
    .join("")
    .trim();

  return text;
}
