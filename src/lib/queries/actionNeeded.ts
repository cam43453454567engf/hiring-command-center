// Server-side queries that power the "Action Needed" page + nav badge.
//
// Uses note-body markers we control to detect inbound vs outbound email
// activity per candidate. If the latest inbound note is more recent than any
// outbound, the candidate is "awaiting your reply".

import "server-only";
import { getServiceClient } from "../supabase/server";
import type { Candidate, Role } from "../types";

const INBOUND_MARKER = "Reply from";
const OUTBOUND_MARKERS = [
  "Reply sent via Slack",
  "Test project email sent",
  "Interview invite sent",
  "Rejection email sent",
];

const STALE_DAYS = 7;
// Only inbound emails from the last 60 days count — we don't want to surface
// candidates who emailed months ago.
const INBOUND_LOOKBACK_DAYS = 60;

interface NoteRow {
  candidate_id: string;
  body: string;
  created_at: string;
}

export interface AwaitingReply {
  candidate: Candidate;
  role: Role | null;
  latestEmailAt: string;
  snippet: string;
}

export interface ActionNeededSummary {
  awaitingReply: AwaitingReply[];
  decisionNeeded: { candidate: Candidate; role: Role | null }[];
  unreviewedApplicants: { candidate: Candidate; role: Role | null }[];
  staleApplicants: { candidate: Candidate; role: Role | null }[];
}

function isInbound(body: string): boolean {
  return body.includes(INBOUND_MARKER);
}

function isOutbound(body: string): boolean {
  return OUTBOUND_MARKERS.some((m) => body.includes(m));
}

function snippetOf(body: string, limit = 4000): string {
  const cleaned = body
    .replace(/<!--[\s\S]*?-->/g, "")
    // Drop markdown bold/headers + emoji header line + Subject: line.
    .replace(/\*\*/g, "")
    .replace(/^📧\s*Reply from[^\n]*\n+/m, "")
    .replace(/^Subject:[^\n]*\n+/m, "")
    // Strip ALL `---` separator lines (we wrap the inbound body with them).
    // The previous version used `^---\s*\n/m` whose greedy `\s*` matched
    // across blank lines, so an empty body wrapped in `---\n\n---` left a
    // stray "---" behind as the snippet text.
    .replace(/^[ \t]*---[ \t]*\r?\n?/gm, "")
    .replace(/\r?\n{3,}/g, "\n\n")
    .trim();
  if (!cleaned) {
    return "(empty body — sender's mail client only sent HTML; older replies may not render until they re-send)";
  }
  return cleaned.length > limit ? cleaned.slice(0, limit).trim() + "…" : cleaned;
}

export async function getActionNeeded(): Promise<ActionNeededSummary> {
  const sb = getServiceClient();

  const sinceIso = new Date(Date.now() - INBOUND_LOOKBACK_DAYS * 86_400_000).toISOString();
  const { data: rawNotes } = await sb
    .from("notes")
    .select("candidate_id, body, created_at")
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(2000);

  const notes = (rawNotes ?? []) as NoteRow[];

  // Bucket by candidate: latest inbound + latest outbound timestamps.
  const latestInbound = new Map<string, NoteRow>();
  const latestOutbound = new Map<string, NoteRow>();
  for (const n of notes) {
    if (isInbound(n.body)) {
      const prev = latestInbound.get(n.candidate_id);
      if (!prev || n.created_at > prev.created_at) latestInbound.set(n.candidate_id, n);
    } else if (isOutbound(n.body)) {
      const prev = latestOutbound.get(n.candidate_id);
      if (!prev || n.created_at > prev.created_at) latestOutbound.set(n.candidate_id, n);
    }
  }

  // A candidate awaits our reply if their latest inbound is newer than any
  // outbound (or there's no outbound at all).
  const awaitingIds: { id: string; latest: string; body: string }[] = [];
  for (const [candidateId, inbound] of latestInbound.entries()) {
    const out = latestOutbound.get(candidateId);
    if (!out || out.created_at < inbound.created_at) {
      awaitingIds.push({ id: candidateId, latest: inbound.created_at, body: inbound.body });
    }
  }

  // Pull candidate + role rows for the action lists.
  const candidateIds = new Set<string>(awaitingIds.map((x) => x.id));
  const staleSinceIso = new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString();

  const { data: decisionRows } = await sb
    .from("candidates")
    .select("*")
    .eq("stage", "interview_completed")
    .order("interview_at", { ascending: true });
  for (const c of (decisionRows ?? []) as Candidate[]) candidateIds.add(c.id);

  // ALL unreviewed applicants — even brand new ones (today). The user's
  // primary triage list before the role-funnel inbox.
  const { data: unreviewedRows } = await sb
    .from("candidates")
    .select("*")
    .eq("stage", "applied")
    .eq("is_reviewed", false)
    .order("overall_score", { ascending: false, nullsFirst: false })
    .order("applied_at", { ascending: false })
    .limit(100);
  for (const c of (unreviewedRows ?? []) as Candidate[]) candidateIds.add(c.id);

  // Subset of unreviewed that have aged past the stale threshold — these get
  // their own section as a "you're really behind on these" callout.
  const staleRows = ((unreviewedRows ?? []) as Candidate[]).filter(
    (c) => c.applied_at <= staleSinceIso,
  );

  // Pull awaiting-reply candidate rows in one shot.
  const awaitingCandidates: Candidate[] = [];
  if (awaitingIds.length > 0) {
    const { data } = await sb
      .from("candidates")
      .select("*")
      .in("id", awaitingIds.map((x) => x.id));
    for (const c of (data ?? []) as Candidate[]) awaitingCandidates.push(c);
  }

  // Single pull of all roles referenced.
  const roleIds = new Set<string>();
  for (const c of awaitingCandidates) if (c.role_id) roleIds.add(c.role_id);
  for (const c of (decisionRows ?? []) as Candidate[]) if (c.role_id) roleIds.add(c.role_id);
  for (const c of (unreviewedRows ?? []) as Candidate[]) if (c.role_id) roleIds.add(c.role_id);
  for (const c of staleRows) if (c.role_id) roleIds.add(c.role_id);
  const roleMap = new Map<string, Role>();
  if (roleIds.size > 0) {
    const { data } = await sb.from("roles").select("*").in("id", Array.from(roleIds));
    for (const r of (data ?? []) as Role[]) roleMap.set(r.id, r);
  }

  const awaitingReply: AwaitingReply[] = awaitingIds
    .map((meta) => {
      const candidate = awaitingCandidates.find((c) => c.id === meta.id);
      if (!candidate) return null;
      const role = candidate.role_id ? roleMap.get(candidate.role_id) ?? null : null;
      return {
        candidate,
        role,
        latestEmailAt: meta.latest,
        snippet: snippetOf(meta.body),
      };
    })
    .filter((x): x is AwaitingReply => !!x)
    .sort((a, b) => (a.latestEmailAt > b.latestEmailAt ? -1 : 1));

  const decisionNeeded = ((decisionRows ?? []) as Candidate[]).map((c) => ({
    candidate: c,
    role: c.role_id ? roleMap.get(c.role_id) ?? null : null,
  }));

  const unreviewedApplicants = ((unreviewedRows ?? []) as Candidate[]).map((c) => ({
    candidate: c,
    role: c.role_id ? roleMap.get(c.role_id) ?? null : null,
  }));

  const staleApplicants = staleRows.map((c) => ({
    candidate: c,
    role: c.role_id ? roleMap.get(c.role_id) ?? null : null,
  }));

  return { awaitingReply, decisionNeeded, unreviewedApplicants, staleApplicants };
}

export async function getActionNeededCount(): Promise<number> {
  const summary = await getActionNeeded();
  // Don't double-count: stale is a subset of unreviewed.
  return (
    summary.awaitingReply.length +
    summary.decisionNeeded.length +
    summary.unreviewedApplicants.length
  );
}
