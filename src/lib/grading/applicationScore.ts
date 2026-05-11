// Application-quality scoring (0-10) via Claude Sonnet 4.6.
//
// Scores a candidate's application based on completeness, specificity, and
// alignment with the role's knowledge base / requirements. Cheaper + faster
// than Opus — appropriate for screening hundreds of applications cheaply.

import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { Candidate, Role } from "../types";

export interface ApplicationScore {
  score: number; // 0-10, one decimal
  summary: string; // 1-2 sentence summary
  strengths: string[];
  gaps: string[];
}

const SYSTEM_PROMPT = `You score job applications on a 0-10 scale for this company.

You evaluate the application BEFORE any interview takes place. Score on:

1. **Completeness** — did they fill every field thoughtfully, or skip / give one-word answers?
2. **Specificity & evidence** — concrete projects shipped, named tools, real numbers — vs. vague generalities ("I love AI", "I work hard")
3. **Alignment with the role** — does their stated experience and goals match what we need? (Use the role knowledge base if provided.)
4. **Signal of seriousness** — did they record a Loom? Link a portfolio? Show they actually care about this opportunity?
5. **Red flags** — clearly unqualified for the role, mismatched expectations, copy-paste cover letter, broken English so severe communication would be impossible.

Scale guide:
- 0-2: Clearly unqualified, copy-paste, or red flags
- 3-4: Some signal but major gaps
- 5-6: Decent applicant, would interview if pipeline is light
- 7-8: Strong applicant, interview soon
- 9-10: Standout — book asap

Return ONLY valid JSON. No markdown, no commentary, no preamble.

Schema:
{
  "score": <number 0-10, one decimal>,
  "summary": "<1-2 sentence summary>",
  "strengths": ["<bullet>", "<bullet>"],
  "gaps": ["<bullet>", "<bullet>"]
}`;

function buildUserMessage(c: Candidate, role: Role | null): string {
  const lines: string[] = [];
  lines.push(`# Candidate: ${c.name}`);
  if (role?.title) lines.push(`Applying for: ${role.title}`);
  if (c.location) lines.push(`Location: ${c.location}`);
  lines.push("");
  lines.push("## Application answers");
  if (c.email) lines.push(`Email: ${c.email}`);
  if (c.phone) lines.push(`Phone: ${c.phone}`);
  if (c.availability) lines.push(`Availability: ${c.availability}`);
  if (c.current_situation) lines.push(`Current situation: ${c.current_situation}`);
  if (c.monthly_earnings) lines.push(`Current monthly earnings: ${c.monthly_earnings}`);
  if (c.ai_tech_experience) lines.push(`AI/tech experience: ${c.ai_tech_experience}`);
  if (c.portfolio_url) lines.push(`Portfolio / past work:\n${c.portfolio_url}`);
  if (c.ultimate_goal) lines.push(`Ultimate goal: ${c.ultimate_goal}`);
  lines.push(`Loom video provided: ${c.loom_url ? "yes" : "no"}`);
  if (role?.kb_markdown) {
    lines.push("");
    lines.push("## Role knowledge base / requirements");
    lines.push(role.kb_markdown);
  }
  return lines.join("\n");
}

export async function scoreApplication(
  candidate: Candidate,
  role: Role | null,
): Promise<ApplicationScore> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY required");
  const client = new Anthropic({ apiKey });

  const message = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 800,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildUserMessage(candidate, role) }],
  });

  const text =
    message.content
      .filter((b) => b.type === "text")
      .map((b) => (b as { text: string }).text)
      .join("")
      .trim();
  const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

  let parsed: ApplicationScore;
  try {
    parsed = JSON.parse(cleaned) as ApplicationScore;
  } catch {
    throw new Error(`scorer returned non-JSON: ${cleaned.slice(0, 200)}`);
  }
  parsed.score = Math.max(0, Math.min(10, Number(parsed.score)));
  return parsed;
}

/**
 * Combine app + interview scores into a single rank-able number.
 * Interview signal is much stronger than application signal — weight 70/30
 * when both exist; fall back to whichever exists.
 */
export function computeOverallScore(
  applicationScore: number | null,
  interviewScore: number | null,
): number | null {
  if (interviewScore != null && applicationScore != null) {
    return Math.round((interviewScore * 0.7 + applicationScore * 0.3) * 10) / 10;
  }
  return interviewScore ?? applicationScore ?? null;
}
