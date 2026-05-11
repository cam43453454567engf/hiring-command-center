// Routes a unified hiring-form response to the right Role record by reading
// the candidate's answer to "What position are you applying for?" and matching
// it (loosely) to an existing role title.
//
// The unified Typeform's options + the role title they map to:
//
//   "Sales Rep"                       -> "Closer"
//   "Setter"                          -> "Appointment Setter"
//   "AI Specialist / Account Manager" -> "AI Specialist"
//   "Hiring Manager"                  -> "Recruiting Coordinator"
//   "VA"                              -> "Operations Specialist"
//
// If the candidate picks something we don't recognize, we return null and the
// cron skips inserting (so the row doesn't end up role-less in the inbox).

import type { Role } from "../types";

interface Rule {
  /** Match against the position answer text. */
  match: RegExp;
  /** Match against the existing role title (case-insensitive). */
  roleTitle: RegExp;
}

const RULES: Rule[] = [
  // Order matters: more specific patterns first.
  // "AI Specialist / Account Manager" must come before any /sales/ rule.
  { match: /\bai\b.*specialist|account\s*manager|implementation\s*specialist/i, roleTitle: /^ai\s+specialist$/i },
  // "Marketing AI Lead" — only match when the answer explicitly says marketing.
  { match: /marketing.*ai|marketing\s+lead/i, roleTitle: /marketing\s+ai\s+lead/i },
  // "Sales Rep" / "Sales Representative" / "Closer"
  { match: /^sales\s*rep|sales\s*representative|^closer$/i, roleTitle: /^closer$/i },
  // "Setter" or "Appointment Setter"
  { match: /\bsetter\b|appointment\s+setter/i, roleTitle: /^appointment\s+setter$|^setter$/i },
  // "Hiring Manager" / "Recruiting Coordinator"
  { match: /hiring\s*manager|recruiting/i, roleTitle: /recruiting\s+coordinator|hr\s+manager/i },
  // "VA" / "Virtual Assistant" → Operations Specialist (closest fit on the new public roles page)
  { match: /\bva\b|virtual\s*assistant|operations\s*specialist/i, roleTitle: /operations\s+specialist|virtual\s+assistant/i },
  // "Client Success Manager" — kept for legacy applications, will land on inactive role
  { match: /client\s*success|^csm$/i, roleTitle: /client\s+success/i },
];

export function mapPositionToRole(
  positionAnswer: string | null | undefined,
  roles: Role[],
): Role | null {
  if (!positionAnswer) return null;
  const trimmed = positionAnswer.trim();
  if (!trimmed) return null;

  for (const rule of RULES) {
    if (rule.match.test(trimmed)) {
      const role = roles.find((r) => rule.roleTitle.test(r.title));
      if (role) return role;
    }
  }
  return null;
}
