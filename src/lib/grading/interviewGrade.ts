// Interview grading via Claude Opus 4.6.
//
// Rubric adapt to your needs:
//   Chemistry, Commitment, Coachable, Ego under control, Requisite Intellect.
// Each competency scored 0-10, plus an overall and a HIRE/MAYBE/PASS recommendation.
//
// The model returns strict JSON. We render it into a markdown note that gets
// pinned on the candidate.

import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { Candidate, Role } from "../types";

export interface CompetencyScore {
  score: number;
  rationale: string;
}

export interface InterviewGrade {
  overall: number;
  recommendation: "HIRE" | "MAYBE" | "PASS";
  competencies: {
    chemistry: CompetencyScore;
    commitment: CompetencyScore;
    coachable: CompetencyScore;
    ego: CompetencyScore;
    intellect: CompetencyScore;
  };
  strengths: string[];
  concerns: string[];
  airportTest: { pass: boolean; note: string };
  betterThanLast: { pass: boolean; note: string };
  companyOfThem: { pass: boolean; note: string };
}

const SYSTEM_PROMPT = `You grade hiring interviews for this company.

Score the candidate using exactly five competencies, each 0-10:

1. **Chemistry** — clear alignment with our culture, easy rapport, team fit.
2. **Commitment** — willingness to go full-time, accept overtime, all-in on the work. the team is hard.
3. **Coachable** — open to feedback, eager to learn, not ego-driven, doesn't see themselves as better than they are.
4. **Ego under control** — owns weaknesses, doesn't deflect, doesn't dominate.
5. **Requisite Intellect** — has the actual skillset to execute the role. Look for hard evidence (projects shipped, problems solved).

Then answer three pre-hire gut checks (true/false + one-sentence note each):
- **Airport test** — would you happily get stuck in an airport with this person?
- **Better than last hire** — are they better than the last person we had in this seat or anyone else in the department?
- **Company of them** — if everyone in the company was like this person, would we be better or worse?

Then give:
- Top 3 strengths (specific, evidence-based — quote the transcript when possible)
- Top 3 concerns (specific, evidence-based)
- Overall score (0-10, one decimal — weight Chemistry, Commitment, Intellect heaviest)
- Recommendation: HIRE (overall ≥ 8.0 AND no competency below 5), MAYBE (overall 6.0-7.9, or any competency below 5), PASS (overall < 6.0)

Return ONLY valid JSON. No markdown, no commentary, no preamble.

Schema:
{
  "overall": <number>,
  "recommendation": "HIRE" | "MAYBE" | "PASS",
  "competencies": {
    "chemistry":   { "score": <number>, "rationale": "<one sentence>" },
    "commitment":  { "score": <number>, "rationale": "<one sentence>" },
    "coachable":   { "score": <number>, "rationale": "<one sentence>" },
    "ego":         { "score": <number>, "rationale": "<one sentence>" },
    "intellect":   { "score": <number>, "rationale": "<one sentence>" }
  },
  "strengths": ["<bullet>", "<bullet>", "<bullet>"],
  "concerns":  ["<bullet>", "<bullet>", "<bullet>"],
  "airportTest":     { "pass": <bool>, "note": "<one sentence>" },
  "betterThanLast":  { "pass": <bool>, "note": "<one sentence>" },
  "companyOfThem":   { "pass": <bool>, "note": "<one sentence>" }
}`;

function buildUserMessage(candidate: Candidate, role: Role | null, transcript: string): string {
  const lines: string[] = [];
  lines.push(`# Candidate: ${candidate.name}`);
  if (role?.title) lines.push(`Role: ${role.title}`);
  if (candidate.location) lines.push(`Location: ${candidate.location}`);
  if (candidate.availability) lines.push(`Availability: ${candidate.availability}`);
  if (candidate.current_situation) lines.push(`Current situation: ${candidate.current_situation}`);
  if (candidate.monthly_earnings) lines.push(`Current monthly earnings: ${candidate.monthly_earnings}`);
  if (candidate.ai_tech_experience) lines.push(`Self-reported AI/tech experience: ${candidate.ai_tech_experience}`);
  if (candidate.portfolio_url) lines.push(`Portfolio / past work: ${candidate.portfolio_url}`);
  if (candidate.ultimate_goal) lines.push(`Stated goal: ${candidate.ultimate_goal}`);

  if (role?.kb_markdown) {
    lines.push("");
    lines.push("# Role knowledge base");
    lines.push(role.kb_markdown);
  }

  lines.push("");
  lines.push("# Interview transcript");
  lines.push(transcript);

  return lines.join("\n");
}

export async function gradeInterview(
  candidate: Candidate,
  role: Role | null,
  transcript: string,
): Promise<InterviewGrade> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is required");
  const client = new Anthropic({ apiKey });

  const message = await client.messages.create({
    model: "claude-opus-4-6",
    max_tokens: 2000,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildUserMessage(candidate, role, transcript) }],
  });

  const text =
    message.content
      .filter((b) => b.type === "text")
      .map((b) => (b as { text: string }).text)
      .join("")
      .trim();

  // Strip ```json fences if the model adds them despite instructions.
  const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

  let parsed: InterviewGrade;
  try {
    parsed = JSON.parse(cleaned) as InterviewGrade;
  } catch (err) {
    throw new Error(`grading model returned non-JSON: ${cleaned.slice(0, 200)}`);
  }

  // Snap recommendation if the model deviates from the rule.
  const minComp = Math.min(
    ...Object.values(parsed.competencies).map((c) => c.score),
  );
  if (parsed.overall >= 8.0 && minComp >= 5) parsed.recommendation = "HIRE";
  else if (parsed.overall < 6.0) parsed.recommendation = "PASS";
  else parsed.recommendation = "MAYBE";

  return parsed;
}

const RECO_EMOJI: Record<InterviewGrade["recommendation"], string> = {
  HIRE: "✅",
  MAYBE: "🟡",
  PASS: "❌",
};

function checkmark(b: boolean): string {
  return b ? "✅" : "❌";
}

export function renderGradeAsNote(
  grade: InterviewGrade,
  args: { recordingUrl?: string | null; interviewDate?: string | null },
): string {
  const lines: string[] = [];
  const dateLabel = args.interviewDate
    ? new Date(args.interviewDate).toLocaleString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/New_York",
      })
    : "interview";

  lines.push(`🤖 **AI Interview Grading** — ${dateLabel}`);
  lines.push(`**${RECO_EMOJI[grade.recommendation]} ${grade.recommendation}** · Overall **${grade.overall.toFixed(1)} / 10**`);
  lines.push("");
  lines.push("**Competencies**");
  const c = grade.competencies;
  lines.push(`- Chemistry **${c.chemistry.score}/10** — ${c.chemistry.rationale}`);
  lines.push(`- Commitment **${c.commitment.score}/10** — ${c.commitment.rationale}`);
  lines.push(`- Coachable **${c.coachable.score}/10** — ${c.coachable.rationale}`);
  lines.push(`- Ego under control **${c.ego.score}/10** — ${c.ego.rationale}`);
  lines.push(`- Requisite Intellect **${c.intellect.score}/10** — ${c.intellect.rationale}`);
  lines.push("");
  lines.push("**Pre-hire gut check**");
  lines.push(`- Airport test ${checkmark(grade.airportTest.pass)} — ${grade.airportTest.note}`);
  lines.push(`- Better than last hire ${checkmark(grade.betterThanLast.pass)} — ${grade.betterThanLast.note}`);
  lines.push(`- Company of them ${checkmark(grade.companyOfThem.pass)} — ${grade.companyOfThem.note}`);
  lines.push("");
  lines.push("**Strengths**");
  for (const s of grade.strengths) lines.push(`- ${s}`);
  lines.push("");
  lines.push("**Concerns**");
  for (const c of grade.concerns) lines.push(`- ${c}`);
  if (args.recordingUrl) {
    lines.push("");
    lines.push(`🎥 [Recording](${args.recordingUrl})`);
  }
  return lines.join("\n");
}
