"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Star,
  CheckCircle2,
  Filter,
  Search,
  Video,
  XCircle,
  Send,
} from "lucide-react";
import type { Candidate, Role, PipelineStage } from "@/lib/types";
import { STAGE_LABEL, PIPELINE_STAGES } from "@/lib/types";
import CandidateDrawer from "./CandidateDrawer";
import DecisionButtons from "./DecisionButtons";
import LoomPlayer from "./LoomPlayer";

function fmtDate(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const mins = Math.round((now.getTime() - d.getTime()) / 60000);
  if (mins < 60) return `${mins}m ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h ago`;
  const days = Math.round(mins / (60 * 24));
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString();
}

const STAGE_TONE: Record<PipelineStage, "neutral" | "info" | "success" | "warning" | "orange" | "danger"> = {
  applied: "neutral",
  interview_requested: "orange",
  interview_booked: "info",
  interview_completed: "warning",
  test_project: "info",
  decision_needed: "warning",
  bench: "neutral",
  hired: "success",
  disqualified: "danger",
};

function stageChipClass(stage: PipelineStage): string {
  const tone = STAGE_TONE[stage] ?? "neutral";
  return `chip chip-${tone === "neutral" ? "" : tone}`.trim();
}

export default function InboxTable({
  candidates,
  roles,
  bucketFilter = null,
  onClearBucketFilter,
}: {
  candidates: Candidate[];
  roles: Role[];
  bucketFilter?: string | null;
  onClearBucketFilter?: () => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [unreviewedOnly, setUnreviewedOnly] = useState(false);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [search, setSearch] = useState("");
  // Open the drawer based on `?candidate=<id>` so links shared in Slack/email
  // land directly on a candidate's profile. The state is the source of truth;
  // the URL is synced to it via the effect below.
  const [openId, setOpenId] = useState<string | null>(
    () => searchParams?.get("candidate") ?? null,
  );

  // Sync openId → URL: changes to the open candidate (open or close) update
  // the address bar without re-fetching the page, so the visible URL is always
  // shareable.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const current = params.get("candidate");
    if (current === openId) return;
    if (openId) params.set("candidate", openId);
    else params.delete("candidate");
    const qs = params.toString();
    const next = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", next);
  }, [openId]);

  // External URL changes (back/forward, deep link) → openId.
  useEffect(() => {
    const id = searchParams?.get("candidate") ?? null;
    setOpenId(id);
  }, [searchParams]);
  const [loomFor, setLoomFor] = useState<{ candidate: Candidate; url: string; name: string } | null>(null);
  const [localPatch, setLocalPatch] = useState<Record<string, Partial<Candidate>>>({});
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{
    text: string;
    tone: "info" | "success" | "error";
  } | null>(null);

  function showToast(text: string, tone: "info" | "success" | "error") {
    setToast({ text, tone });
    if (tone !== "info") {
      window.setTimeout(() => setToast(null), 3500);
    }
  }

  // Finds the next candidate after `currentId` (in the same filtered queue)
  // who has a loom video, so the modal can auto-advance after an action.
  // Snapshot taken BEFORE the optimistic update so the just-actioned row
  // doesn't shift the index out from under us.
  function pickNextLoomCandidate(
    list: Candidate[],
    currentId: string,
  ): Candidate | null {
    const idx = list.findIndex((c) => c.id === currentId);
    if (idx < 0) return null;
    for (let i = idx + 1; i < list.length; i++) {
      if (list[i].loom_url) return list[i];
    }
    return null;
  }

  // Returns false to keep the LoomPlayer modal open with new content; the
  // modal sees `loomFor` switch to the next candidate. Returns undefined to
  // let the modal close (no more candidates with a loom in the queue).
  function advanceLoom(next: Candidate | null): boolean | void {
    if (!next || !next.loom_url) {
      showToast("End of queue — no more videos to review", "info");
      window.setTimeout(() => setToast(null), 2000);
      return; // close
    }
    setLoomFor({ candidate: next, url: next.loom_url, name: next.name });
    return false; // tell the modal NOT to close — we replaced the video
  }

  function applyLocal(c: Candidate): Candidate {
    return localPatch[c.id] ? { ...c, ...localPatch[c.id] } : c;
  }

  const filtered = useMemo(() => {
    return candidates
      .map(applyLocal)
      .filter((c) => {
        if (deletedIds.has(c.id)) return false;
        if (roleFilter !== "all" && c.role_id !== roleFilter) return false;
        if (stageFilter !== "all" && c.stage !== stageFilter) return false;
        if (sourceFilter !== "all" && c.source !== sourceFilter) return false;
        if (bucketFilter && (c.referral_source_bucket ?? "(not provided)") !== bucketFilter) return false;
        if (unreviewedOnly && c.is_reviewed) return false;
        if (pinnedOnly && !c.is_pinned) return false;
        if (search) {
          const q = search.toLowerCase();
          const hay = `${c.name} ${c.email ?? ""} ${c.location ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
        return new Date(b.applied_at).getTime() - new Date(a.applied_at).getTime();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, localPatch, deletedIds, roleFilter, stageFilter, sourceFilter, bucketFilter, unreviewedOnly, pinnedOnly, search]);

  const rolesById = new Map(roles.map((r) => [r.id, r]));
  const openCandidate = openId ? candidates.find((c) => c.id === openId) ?? null : null;

  async function togglePin(id: string, current: boolean) {
    const next = !current;
    const payload: Record<string, unknown> = { is_pinned: next };
    if (next) {
      payload.stage = "interview_requested";
      payload.is_reviewed = true;
    }
    setLocalPatch((p) => ({
      ...p,
      [id]: {
        ...p[id],
        is_pinned: next,
        ...(next ? { stage: "interview_requested", is_reviewed: true } : {}),
      },
    }));

    if (next) showToast("Sending to Slack…", "info");

    try {
      const res = await fetch(`/api/candidates/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (next) {
        if (!res.ok) {
          showToast("Failed to update candidate", "error");
        } else {
          const json = (await res.json().catch(() => null)) as
            | { slackNotified?: boolean }
            | null;
          if (json?.slackNotified) {
            showToast("Sent to Slack ✓", "success");
          } else {
            showToast(
              "Saved, but Slack notification didn't fire — check server logs",
              "error",
            );
          }
        }
      }
    } catch (err) {
      console.warn("togglePin failed", err);
      if (next) showToast("Network error — try again", "error");
    }
    router.refresh();
  }

  async function approve(id: string) {
    setLocalPatch((p) => ({
      ...p,
      [id]: { ...p[id], is_reviewed: true, stage: "interview_requested" },
    }));
    await fetch(`/api/candidates/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_reviewed: true, stage: "interview_requested" }),
    });
    router.refresh();
  }

  async function disqualify(id: string) {
    const c = candidates.find((x) => x.id === id);
    const name = c?.name ?? "this candidate";
    // No confirm prompt — single click sends the rejection. The optimistic
    // local update + toast give the team enough feedback.
    showToast(`Sending rejection email to ${name}...`, "info");
    setLocalPatch((p) => ({
      ...p,
      [id]: { ...p[id], stage: "disqualified", is_reviewed: true },
    }));
    try {
      const res = await fetch(`/api/candidates/${id}/send-rejection`, { method: "POST" });
      const json = (await res.json().catch(() => null)) as { error?: string; skipped?: boolean } | null;
      if (!res.ok) {
        showToast(json?.error ?? "Failed to send rejection", "error");
        setLocalPatch((p) => {
          const next = { ...p };
          delete next[id];
          return next;
        });
      } else if (json?.skipped) {
        showToast("Already rejected, just moved to Bad Fit", "success");
        router.refresh();
      } else {
        showToast(`Rejection sent ✓ ${name} moved to Bad Fit`, "success");
        router.refresh();
      }
    } catch (err) {
      console.warn("disqualify failed", err);
      showToast("Network error - try again", "error");
    }
  }

  async function moveToBench(c: Candidate) {
    if (c.stage === "bench") return;
    setLocalPatch((p) => ({
      ...p,
      [c.id]: { ...p[c.id], stage: "bench", is_reviewed: true },
    }));
    try {
      const res = await fetch(`/api/candidates/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: "bench", is_reviewed: true }),
      });
      if (!res.ok) {
        showToast("Failed to bench candidate", "error");
        setLocalPatch((p) => {
          const next = { ...p };
          delete next[c.id];
          return next;
        });
      } else {
        const json = (await res.json().catch(() => null)) as
          | { benchSent?: boolean; benchError?: string }
          | null;
        if (json?.benchSent) {
          showToast(`${c.name} moved to Bench · email sent ✓`, "success");
        } else if (json?.benchError) {
          showToast(`${c.name} moved to Bench · email failed: ${json.benchError}`, "error");
        } else {
          showToast(`${c.name} moved to Bench`, "success");
        }
        router.refresh();
      }
    } catch (err) {
      console.warn("moveToBench failed", err);
      showToast("Network error - try again", "error");
    }
  }

  async function sendTestProjectDirect(c: Candidate) {
    if (!c.email) {
      showToast("Candidate has no email on file", "error");
      return;
    }
    if (!confirm(`Send the ${c.role_id ? "role" : "default"} test project email to ${c.name} now? This skips the interview and moves them to Test Project.`)) {
      return;
    }
    showToast("Sending test project…", "info");
    setLocalPatch((p) => ({
      ...p,
      [c.id]: { ...p[c.id], stage: "test_project", is_reviewed: true },
    }));
    try {
      const res = await fetch(`/api/candidates/${c.id}/send-test-project`, {
        method: "POST",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        showToast(json?.error ?? "Failed to send test project", "error");
        setLocalPatch((p) => {
          const next = { ...p };
          delete next[c.id];
          return next;
        });
      } else {
        showToast("Test project sent ✓", "success");
        router.refresh();
      }
    } catch (err) {
      console.warn("sendTestProjectDirect failed", err);
      showToast("Network error — try again", "error");
    }
  }

  async function sendInvite(c: Candidate) {
    if (!c.email) {
      showToast("Candidate has no email on file", "error");
      return;
    }
    if (c.invited_at) {
      showToast("Invite already sent", "error");
      return;
    }
    showToast("Sending interview invite…", "info");
    setLocalPatch((p) => ({
      ...p,
      [c.id]: {
        ...p[c.id],
        stage: "interview_requested",
        invited_at: new Date().toISOString(),
        is_reviewed: true,
      },
    }));
    try {
      const res = await fetch(`/api/candidates/${c.id}/send-invite`, {
        method: "POST",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        showToast(json?.error ?? "Failed to send invite", "error");
        // Roll back optimistic patch.
        setLocalPatch((p) => {
          const next = { ...p };
          delete next[c.id];
          return next;
        });
      } else {
        showToast("Invite sent ✓", "success");
        router.refresh();
      }
    } catch (err) {
      console.warn("sendInvite failed", err);
      showToast("Network error — try again", "error");
    }
  }

  return (
    <>
      {/* Keyboard shortcut legend — only triggered when watching a video, but
          shown above the table so reviewers don't have to discover them. */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: 10,
          padding: "8px 12px",
          fontSize: 11,
          color: "var(--text-muted)",
          background: "rgba(255,255,255,0.02)",
          border: "1px solid var(--border)",
          borderRadius: 8,
          flexWrap: "wrap",
        }}
      >
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: "var(--text-faint)",
          }}
        >
          Video shortcuts
        </span>
        <ShortcutHint hotkey="A" label="Approve & invite" tone="success" />
        <ShortcutHint hotkey="B" label="Bench" tone="muted" />
        <ShortcutHint hotkey="D" label="Bad fit" tone="danger" />
        <ShortcutHint hotkey="Esc" label="Close" tone="faint" />
        <span style={{ marginLeft: "auto", color: "var(--text-faint)", fontSize: 11 }}>
          Open any candidate's video, then press a key
        </span>
      </div>

      {/* Filter bar */}
      <div
        className="card"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 16,
          padding: 12,
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, paddingRight: 4 }}>
          <Filter size={14} style={{ color: "var(--text-muted)" }} />
          <span className="label-eyebrow">Filter</span>
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="btn"
        >
          <option value="all">All roles</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.title}
            </option>
          ))}
        </select>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="btn"
        >
          <option value="all">All stages</option>
          {PIPELINE_STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="btn"
        >
          <option value="all">All sources</option>
          <option value="jotform">JotForm</option>
          <option value="typeform">TypeForm</option>
        </select>
        {bucketFilter && (
          <button
            type="button"
            onClick={() => onClearBucketFilter?.()}
            className="btn"
            style={{
              fontSize: 12,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: "rgba(96,165,250,0.10)",
              borderColor: "rgba(96,165,250,0.4)",
              color: "rgb(147 197 253)",
            }}
            title="Clear source filter"
          >
            Source: {bucketFilter}
            <span style={{ marginLeft: 2, opacity: 0.8 }}>×</span>
          </button>
        )}
        <label
          style={{
            fontSize: 12,
            color: "var(--text-muted)",
            display: "flex",
            alignItems: "center",
            gap: 6,
            cursor: "pointer",
            paddingLeft: 6,
          }}
        >
          <input
            type="checkbox"
            checked={unreviewedOnly}
            onChange={(e) => setUnreviewedOnly(e.target.checked)}
          />
          Unreviewed only
        </label>
        <label
          style={{
            fontSize: 12,
            color: "var(--text-muted)",
            display: "flex",
            alignItems: "center",
            gap: 6,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={pinnedOnly}
            onChange={(e) => setPinnedOnly(e.target.checked)}
          />
          Pinned only
        </label>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ position: "relative" }}>
            <Search
              size={13}
              style={{
                color: "var(--text-muted)",
                position: "absolute",
                left: 10,
                top: "50%",
                transform: "translateY(-50%)",
                pointerEvents: "none",
              }}
            />
            <input
              placeholder="Search name, email, location…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: 280,
                paddingLeft: 30,
              }}
            />
          </div>
          <span className="badge">
            {filtered.length} / {candidates.length}
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="card" style={{ overflow: "hidden" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ background: "var(--surface-2)", textAlign: "left" }}>
              <th style={th}></th>
              <th style={th}>Name</th>
              <th style={th}>Role</th>
              <th style={th}>Location</th>
              <th style={th}>Stage</th>
              <th style={th}>Source</th>
              <th style={th}>Applied</th>
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c) => {
              const role = c.role_id ? rolesById.get(c.role_id) : null;
              const isFresh =
                !c.is_reviewed &&
                Date.now() - new Date(c.applied_at).getTime() < 24 * 60 * 60 * 1000;
              const rowClass =
                c.stage === "interview_requested"
                  ? "row-orange"
                  : c.is_pinned
                    ? "pinned-row"
                    : isFresh
                      ? "row-new"
                      : undefined;
              const canInvite =
                !!c.email &&
                !c.invited_at &&
                (c.stage === "applied" || c.stage === "interview_requested");
              return (
                <tr
                  key={c.id}
                  className={rowClass}
                  style={{ borderTop: "1px solid var(--border)", cursor: "pointer" }}
                  onClick={() => setOpenId(c.id)}
                >
                  <td
                    style={td}
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePin(c.id, c.is_pinned);
                    }}
                    title={
                      c.is_pinned
                        ? "Unstar"
                        : "Flag as strong candidate → moves to Good Candidates & notifies HR on Slack"
                    }
                  >
                    <Star
                      size={15}
                      fill={c.is_pinned ? "var(--accent)" : "transparent"}
                      color={c.is_pinned ? "var(--accent)" : "var(--text-muted)"}
                      style={{ transition: "transform 120ms var(--ease-spring)" }}
                    />
                  </td>
                  <td style={td}>
                    <div style={{ fontWeight: 500, display: "flex", alignItems: "center", gap: 8 }}>
                      <ScoreBadge score={c.overall_score} hasInterview={c.interview_score != null} />
                      <span>{c.name}</span>
                      {!c.is_reviewed && <span className="chip chip-info">NEW</span>}
                    </div>
                    {c.stage === "interview_completed" && (
                      <div style={{ marginTop: 6 }}>
                        <DecisionButtons
                          candidateId={c.id}
                          candidateEmail={c.email}
                          size="compact"
                          onMoved={(next) =>
                            setLocalPatch((p) => ({
                              ...p,
                              [c.id]: { ...p[c.id], stage: next },
                            }))
                          }
                        />
                      </div>
                    )}
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                      {c.email}
                    </div>
                  </td>
                  <td style={td}>{role?.title ?? "—"}</td>
                  <td style={td}>{c.location ?? "—"}</td>
                  <td style={td}>
                    <span className={stageChipClass(c.stage as PipelineStage)}>
                      {STAGE_LABEL[c.stage as PipelineStage]}
                    </span>
                  </td>
                  <td style={td}>
                    <span className="chip" style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}>
                      {c.source}
                    </span>
                  </td>
                  <td style={{ ...td, color: "var(--text-muted)", fontSize: 12 }}>
                    {fmtDate(c.applied_at)}
                  </td>
                  <td style={td} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
                      {c.loom_url && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          title="Play Loom"
                          style={{ padding: "5px 8px" }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setLoomFor({ candidate: c, url: c.loom_url!, name: c.name });
                          }}
                        >
                          <Video size={13} />
                        </button>
                      )}
                      <button
                        className="btn btn-ghost"
                        onClick={() => approve(c.id)}
                        title="Approve → Good Candidate"
                        style={{ padding: "5px 8px" }}
                      >
                        <CheckCircle2
                          size={13}
                          color={
                            c.stage === "interview_requested" || c.is_reviewed
                              ? "var(--accent-2)"
                              : "var(--text-muted)"
                          }
                        />
                      </button>
                      <button
                        className="btn"
                        onClick={() => sendInvite(c)}
                        disabled={!canInvite}
                        title={
                          !c.email
                            ? "No email on file"
                            : c.invited_at
                              ? `Invite already sent ${new Date(c.invited_at).toLocaleString()}`
                              : "Email this candidate the Calendly booking link"
                        }
                        style={{
                          padding: "5px 10px",
                          fontSize: 12,
                          fontWeight: 600,
                          gap: 5,
                          background: c.invited_at
                            ? "var(--orange-bg)"
                            : canInvite
                              ? "rgba(249, 115, 22, 0.12)"
                              : "var(--surface-2)",
                          borderColor: c.invited_at
                            ? "var(--orange-border)"
                            : canInvite
                              ? "var(--orange-border)"
                              : "var(--border)",
                          color: c.invited_at
                            ? "var(--orange-text)"
                            : canInvite
                              ? "#fb923c"
                              : "var(--text-muted)",
                          opacity: canInvite || c.invited_at ? 1 : 0.4,
                          cursor: canInvite ? "pointer" : "not-allowed",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <Send size={12} />
                        {c.invited_at ? "Invite sent" : "Send invite"}
                      </button>
                      {(() => {
                        // "Skip to test project" shortcut for meh-but-not-disqualifying
                        // candidates. Only shown when we haven't already advanced them
                        // past test_project (test_project / hired / bench / bad fit).
                        const canSendTp =
                          !!c.email &&
                          (c.stage === "applied" ||
                            c.stage === "interview_requested" ||
                            c.stage === "interview_booked" ||
                            c.stage === "interview_completed");
                        return (
                          <button
                            className="btn"
                            onClick={() => sendTestProjectDirect(c)}
                            disabled={!canSendTp}
                            title={
                              !c.email
                                ? "No email on file"
                                : !canSendTp
                                  ? "Already past test project"
                                  : "Skip the interview, send test project now"
                            }
                            style={{
                              padding: "5px 10px",
                              fontSize: 12,
                              fontWeight: 600,
                              gap: 5,
                              background: canSendTp ? "rgba(168, 85, 247, 0.12)" : "var(--surface-2)",
                              borderColor: canSendTp ? "rgba(168, 85, 247, 0.5)" : "var(--border)",
                              color: canSendTp ? "rgb(192 132 252)" : "var(--text-muted)",
                              opacity: canSendTp ? 1 : 0.4,
                              cursor: canSendTp ? "pointer" : "not-allowed",
                              whiteSpace: "nowrap",
                            }}
                          >
                            📤 Test project
                          </button>
                        );
                      })()}
                      {(() => {
                        const canBench = c.stage !== "bench" && c.stage !== "hired" && c.stage !== "disqualified";
                        return (
                          <button
                            className="btn"
                            onClick={() => moveToBench(c)}
                            disabled={!canBench}
                            title={
                              !canBench
                                ? "Already past bench stage"
                                : "Park this candidate. Decent but not for this role right now."
                            }
                            style={{
                              padding: "5px 10px",
                              fontSize: 12,
                              fontWeight: 600,
                              gap: 5,
                              background: canBench ? "var(--surface-2)" : "var(--surface-2)",
                              borderColor: "var(--border)",
                              color: canBench ? "var(--text)" : "var(--text-muted)",
                              opacity: canBench ? 1 : 0.4,
                              cursor: canBench ? "pointer" : "not-allowed",
                              whiteSpace: "nowrap",
                            }}
                          >
                            🪑 Bench
                          </button>
                        );
                      })()}
                      <button
                        className="btn btn-ghost"
                        onClick={() => disqualify(c.id)}
                        title="Disqualify"
                        style={{ padding: "5px 8px" }}
                      >
                        <XCircle size={13} color="var(--danger)" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={8}
                  style={{
                    padding: 48,
                    textAlign: "center",
                    color: "var(--text-muted)",
                    fontSize: 13,
                  }}
                >
                  No candidates match your filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <CandidateDrawer
        candidate={openCandidate}
        role={openCandidate?.role_id ? rolesById.get(openCandidate.role_id) ?? null : null}
        onClose={() => setOpenId(null)}
      />

      <LoomPlayer
        url={loomFor?.url ?? null}
        title={loomFor?.name}
        open={loomFor !== null}
        onClose={() => setLoomFor(null)}
        actions={
          loomFor
            ? {
                approveLabel: "Approve & invite",
                approveDisabled:
                  loomFor.candidate.stage === "interview_requested" ||
                  loomFor.candidate.stage === "interview_booked" ||
                  loomFor.candidate.stage === "interview_completed" ||
                  loomFor.candidate.stage === "test_project" ||
                  loomFor.candidate.stage === "hired",
                onApprove: async () => {
                  const next = pickNextLoomCandidate(filtered, loomFor.candidate.id);
                  await approve(loomFor.candidate.id);
                  showToast(`${loomFor.candidate.name} approved · invite sent`, "success");
                  return advanceLoom(next);
                },
                benchDisabled: loomFor.candidate.stage === "bench",
                onBench: async () => {
                  const next = pickNextLoomCandidate(filtered, loomFor.candidate.id);
                  await moveToBench(loomFor.candidate);
                  return advanceLoom(next);
                },
                badFitDisabled: loomFor.candidate.stage === "disqualified",
                onBadFit: async () => {
                  const next = pickNextLoomCandidate(filtered, loomFor.candidate.id);
                  await disqualify(loomFor.candidate.id);
                  return advanceLoom(next);
                },
                // T (test project) is intentionally omitted from the video
                // shortcut bar — sending a test project requires picking up
                // post-interview, which doesn't fit the "watching their loom"
                // flow this UI is designed for. Use the row button instead.
              }
            : undefined
        }
      />

      {toast && (
        <div
          className="slide-up"
          role="status"
          style={{
            position: "fixed",
            bottom: 24,
            right: 24,
            padding: "11px 16px",
            borderRadius: 10,
            border: "1px solid",
            borderColor:
              toast.tone === "success"
                ? "var(--success-border)"
                : toast.tone === "error"
                  ? "var(--danger-border)"
                  : "var(--border-strong)",
            background:
              toast.tone === "success"
                ? "var(--success-bg)"
                : toast.tone === "error"
                  ? "var(--danger-bg)"
                  : "var(--surface-2)",
            color:
              toast.tone === "success"
                ? "var(--success-text)"
                : toast.tone === "error"
                  ? "var(--danger-text)"
                  : "var(--text)",
            fontSize: 13,
            fontWeight: 500,
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255,255,255,0.02)",
            backdropFilter: "blur(8px)",
            zIndex: 200,
            letterSpacing: "-0.01em",
          }}
        >
          {toast.text}
        </div>
      )}
    </>
  );
}

const th: React.CSSProperties = {
  padding: "11px 14px",
  fontSize: 10,
  fontWeight: 600,
  color: "var(--text-muted)",
  textTransform: "uppercase",
  letterSpacing: "0.06em",
};
const td: React.CSSProperties = { padding: "12px 14px", verticalAlign: "middle" };

function ScoreBadge({ score, hasInterview }: { score: number | null; hasInterview: boolean }) {
  if (score == null) return null;
  let bg = "rgb(220 38 38)";
  if (score >= 8) bg = "rgb(22 163 74)";
  else if (score >= 6) bg = "rgb(202 138 4)";
  return (
    <span
      title={hasInterview ? "Application + interview score" : "Application-only score (no interview yet)"}
      style={{
        background: bg,
        color: "white",
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 700,
        padding: "1px 6px",
        lineHeight: 1.4,
        border: hasInterview ? "1px solid rgba(255,255,255,0.4)" : "1px solid transparent",
        minWidth: 28,
        textAlign: "center",
        flexShrink: 0,
      }}
    >
      {score.toFixed(1)}
    </span>
  );
}

function ShortcutHint({
  hotkey,
  label,
  tone,
}: {
  hotkey: string;
  label: string;
  tone: "success" | "muted" | "danger" | "faint";
}) {
  const color =
    tone === "success" ? "rgb(74 222 128)"
    : tone === "danger" ? "rgb(248 113 113)"
    : tone === "muted" ? "var(--text)"
    : "var(--text-faint)";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <span
        style={{
          display: "inline-block",
          padding: "1px 6px",
          border: "1px solid var(--border)",
          borderRadius: 4,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: 10,
          fontWeight: 700,
          color: "var(--text)",
          background: "var(--surface)",
          minWidth: 18,
          textAlign: "center",
        }}
      >
        {hotkey}
      </span>
      <span style={{ color, fontWeight: 500 }}>{label}</span>
    </span>
  );
}
