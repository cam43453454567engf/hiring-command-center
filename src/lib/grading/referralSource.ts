// Bucketizes the free-text answer to "Where did you hear about this job
// opportunity?" into a short, donut-friendly label. Run at ingest, fire-and-
// forget, on Claude Haiku. The hiring team cares specifically about WHO is
// driving applications (e.g. founder's vs cofounder's content), so the prompt
// prioritizes creator+platform attribution over platform-only labels.

// Intentionally not importing "server-only" — the function reads
// ANTHROPIC_API_KEY from process.env, so it can't run in a browser anyway, and
// importing "server-only" breaks the backfill scripts (they run via tsx, not
// inside a Next.js bundle, so the module throws at load time).
import Anthropic from "@anthropic-ai/sdk";

const SYSTEM_PROMPT = `You categorize free-text answers to the application form question "Where did you hear about this job opportunity?" into a short bucket label for an analytics donut chart.

The hiring team cares specifically about WHO is driving applications. Always preserve creator/community names. Only generic public job boards collapse to a single bucket.

Output rules:
- Output ONLY the bucket label. No quotes, no preamble, no trailing punctuation.
- Keep it under 40 characters when possible.

Bucketing logic (in priority order):
1. Creator + Platform pair → "{Creator}'s {Platform}"
   - Examples: "Jane's YouTube", "Sam's Twitter", "Hormozi's Newsletter".
   - Use the possessive ('s) form. Capitalize the creator's first name.
   - Common platforms: YouTube, Twitter, Instagram, LinkedIn, TikTok, Podcast, Newsletter.
2. Named community / creator job board → keep its name as the bucket.
   - "Acme Mastermind", "Acme Job Board" → "Acme"
   - "Founder Name's Job Board" → "Founder Name's Job Board"
   - "high-ticket sales job board" (no specific creator named) → "High-ticket Job Board"
   - In general: if the answer names a SPECIFIC private community, course, mastermind, or creator-affiliated job board, return that community/creator name (Title-Case). Do NOT collapse it to generic "Job board".
3. Generic public job boards → "Job board"
   - Indeed, ZipRecruiter, LinkedIn Jobs, Wellfound, Glassdoor, Monster, Dice, FlexJobs, AngelList, Otta, Hiring Cafe.
4. Platform only (no creator) → just the platform: "YouTube", "LinkedIn", "Instagram", etc.
5. Creator only (no platform) → "{Name}'s content".
6. Paid ads → "{Platform} ad" if platform known, else "Paid ad".
   - "Facebook ad", "the facebook ad" → "Facebook ad"
   - "saw your ad on instagram" → "Instagram ad"
   - "I've seen your ad" (platform unclear) → "Paid ad"
7. Personal referral → "Friend referral".
   - "a friend told me", "my buddy john works there", "referral", "word of mouth" → "Friend referral"
8. Cold outreach / recruiter messages → "Cold outreach".
9. Search engines (Google, Bing, etc.) → "Google search".
10. Empty / whitespace → "(not provided)".
11. Truly vague one-word answers that fit none of the above → "Other".

When in doubt between a SPECIFIC named source and "Other", prefer the specific named source — better to surface the name and let the user merge later than lose the attribution.

Examples:
"Jane's YouTube videos" -> Jane's YouTube
"jane's youtube" -> Jane's YouTube
"YouTube" -> YouTube
"saw sam on twitter" -> Sam's Twitter
"Acme Mastermind" -> Acme Mastermind
"Acme - Job Board" -> Acme
"I came across it through a high-ticket sales job board" -> High-ticket Job Board
"a friend told me" -> Friend referral
"referral" -> Friend referral
"indeed" -> Job board
"linkedin jobs" -> Job board
"the facebook ad" -> Facebook ad
"google" -> Google search
"recruiter reached out on linkedin" -> Cold outreach`;

export async function categorizeReferralSource(rawAnswer: string | null): Promise<string> {
  const trimmed = (rawAnswer ?? "").trim();
  if (!trimmed) return "(not provided)";

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is required");
  const client = new Anthropic({ apiKey });

  const message = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 40,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: trimmed }],
  });

  const text = message.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { text: string }).text)
    .join("")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/[.!?]+$/, "");

  return text || "(uncategorized)";
}
