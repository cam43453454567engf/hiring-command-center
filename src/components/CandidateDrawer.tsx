"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X, ExternalLink, Video, Check, Send, Sparkles, RefreshCw, Link as LinkIcon } from "lucide-react";
import type { Candidate, Role, Note, ChecklistItem, PipelineStage } from "@/lib/types";
import { STAGE_LABEL, ACTIVE_STAGES } from "@/lib/types";
import CustomDropdown from "./CustomDropdown";
import NoteBody from "./NoteBody";

const STAGE_ORDER: PipelineStage[] = ACTIVE_STAGES;

type Tab = "details" | "framework" | "pipeline" | "notes";

export default function CandidateDrawer({
  candidate,
  role,
  onClose,
}: {
  candidate: Candidate | null;
  role: Role | null;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("details");
  const [notes, setNotes] = useState<Note[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [newNote, setNewNote] = useState("");
  const [stage, setStage] = useState<PipelineStage>("applied");
  const [submitting, setSubmitting] = useState(false);
  const [invitedAt, setInvitedAt] = useState<string | null>(null);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [inviteMsg, setInviteMsg] = useState<{
    text: string;
    tone: "success" | "error";
  } | null>(null);
  const [sendingTp, setSendingTp] = useState(false);
  const [tpMsg, setTpMsg] = useState<{ text: string; tone: "success" | "error" } | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [regeneratingSummary, setRegeneratingSummary] = useState(false);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  async function copyShareLink() {
    if (!candidate || typeof window === "undefined") return;
    const url = `${window.location.origin}/inbox?candidate=${candidate.id}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Fallback for browsers without async clipboard access (rare on https).
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  useEffect(() => {
    if (!candidate) return;
    setStage(candidate.stage);
    setInvitedAt(candidate.invited_at ?? null);
    setInviteMsg(null);
    setTab("details");
    setNewNote("");
    setSummary(candidate.summary ?? null);
    Promise.all([
      fetch(`/api/candidates/${candidate.id}/notes`).then((r) => r.json()),
      fetch(`/api/candidates/${candidate.id}/checklist`).then((r) => r.json()),
    ]).then(([n, c]) => {
      setNotes(n.notes ?? []);
      setChecklist(c.items ?? []);
    });
  }, [candidate?.id]);

  // Auto-grow textarea.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [newNote, tab]);

  // Close on Esc.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    if (candidate) document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [candidate, onClose]);

  if (!candidate) return null;

  async function addNote() {
    if (!newNote.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/candidates/${candidate!.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: newNote }),
      });
      const data = await res.json();
      setNotes((cur) => [data.note, ...cur]);
      setNewNote("");
    } finally {
      setSubmitting(false);
    }
  }

  async function regenerateSummary() {
    if (regeneratingSummary) return;
    setRegeneratingSummary(true);
    try {
      const res = await fetch(`/api/candidates/${candidate!.id}/summary`, {
        method: "POST",
      });
      if (res.ok) {
        const data = await res.json();
        setSummary(data.summary ?? null);
      }
    } finally {
      setRegeneratingSummary(false);
    }
  }

  async function changeStage(next: PipelineStage) {
    setStage(next);
    await fetch(`/api/candidates/${candidate!.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage: next }),
    });
  }

  async function sendInvite() {
    if (!candidate || sendingInvite) return;
    setSendingInvite(true);
    setInviteMsg(null);
    try {
      const res = await fetch(`/api/candidates/${candidate.id}/send-invite`, {
        method: "POST",
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; candidate?: { invited_at?: string } }
        | null;
      if (!res.ok) {
        setInviteMsg({ text: json?.error ?? "Failed to send invite", tone: "error" });
      } else {
        setInviteMsg({ text: "Invite sent ✓", tone: "success" });
        setStage("interview_requested");
        setInvitedAt(json?.candidate?.invited_at ?? new Date().toISOString());
      }
    } catch (err) {
      console.warn("sendInvite failed", err);
      setInviteMsg({ text: "Network error — try again", tone: "error" });
    } finally {
      setSendingInvite(false);
    }
  }

  async function sendTestProject() {
    if (!candidate || sendingTp) return;
    setSendingTp(true);
    setTpMsg(null);
    try {
      const res = await fetch(`/api/candidates/${candidate.id}/send-test-project`, {
        method: "POST",
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok) {
        setTpMsg({ text: json?.error ?? "Failed to send test project", tone: "error" });
      } else {
        setTpMsg({ text: "Test project sent ✓", tone: "success" });
        setStage("test_project");
      }
    } catch (err) {
      console.warn("sendTestProject failed", err);
      setTpMsg({ text: "Network error — try again", tone: "error" });
    } finally {
      setSendingTp(false);
    }
  }

  async function moveToStage(next: PipelineStage, label: string) {
    if (!candidate) return;
    setTpMsg({ text: `Moving to ${label}…`, tone: "success" });
    try {
      const res = await fetch(`/api/candidates/${candidate.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: next }),
      });
      if (!res.ok) {
        setTpMsg({ text: `Failed to move to ${label}`, tone: "error" });
      } else {
        setStage(next);
        setTpMsg({ text: `Moved to ${label} ✓`, tone: "success" });
      }
    } catch (err) {
      console.warn("moveToStage failed", err);
      setTpMsg({ text: "Network error — try again", tone: "error" });
    }
  }

  async function toggleChecklist(item: ChecklistItem) {
    const next = !item.is_done;
    setChecklist((cur) =>
      cur.map((x) =>
        x.id === item.id ? { ...x, is_done: next, done_at: next ? new Date().toISOString() : null } : x,
      ),
    );
    await fetch(`/api/candidates/${candidate!.id}/checklist`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, is_done: next }),
    });
  }

  const stageGroups = Array.from(new Set(checklist.map((c) => c.stage)));
  const currentIdx = STAGE_ORDER.indexOf(stage);

  return (
    <div
      onClick={onClose}
      className="drawer-backdrop"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.55)",
        backdropFilter: "blur(6px)",
        zIndex: 100,
        display: "flex",
        justifyContent: "flex-end",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="slide-in-right"
        style={{
          width: 660,
          maxWidth: "100vw",
          height: "100vh",
          background: "var(--surface)",
          borderLeft: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          boxShadow: "-24px 0 60px rgba(0, 0, 0, 0.5)",
        }}
      >
        {/* Header */}
        <div style={{ padding: "20px 24px 16px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
                {candidate.name}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
                {role?.title ?? "—"} • Applied{" "}
                {new Date(candidate.applied_at).toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
              <button
                className="btn btn-ghost"
                onClick={copyShareLink}
                aria-label="Copy shareable link"
                title="Copy shareable link"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  color: copied ? "var(--accent)" : "var(--text-muted)",
                  transition: "color 120ms",
                }}
              >
                {copied ? <Check size={13} /> : <LinkIcon size={13} />}
                {copied ? "Copied" : "Copy link"}
              </button>
              <button className="btn btn-ghost" onClick={onClose} aria-label="Close drawer">
                <X size={15} />
              </button>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <span className="label-eyebrow">Stage</span>
            <CustomDropdown<PipelineStage>
              value={stage}
              options={STAGE_ORDER.map((s) => ({ value: s, label: STAGE_LABEL[s] }))}
              onChange={(v) => changeStage(v)}
              ariaLabel="Change stage"
              width={200}
            />
            {(() => {
              const canInvite =
                !!candidate.email &&
                !invitedAt &&
                stage === "applied";
              return (
                <button
                  className="btn"
                  onClick={sendInvite}
                  disabled={!canInvite || sendingInvite}
                  title={
                    !candidate.email
                      ? "No email on file"
                      : invitedAt
                        ? `Invite sent ${new Date(invitedAt).toLocaleString()}`
                        : "Send interview invite (Calendly link)"
                  }
                  style={{
                    marginLeft: "auto",
                    opacity: canInvite ? 1 : 0.5,
                    cursor: canInvite && !sendingInvite ? "pointer" : "not-allowed",
                    borderColor: invitedAt ? "var(--orange-border)" : undefined,
                    color: invitedAt ? "var(--orange-text)" : undefined,
                  }}
                >
                  <Send size={13} />
                  {sendingInvite
                    ? "Sending…"
                    : invitedAt
                      ? "Invite sent"
                      : "Send interview invite"}
                </button>
              );
            })()}
            {inviteMsg && (
              <span
                className="fade-in"
                style={{
                  fontSize: 12,
                  color:
                    inviteMsg.tone === "success"
                      ? "var(--success-text)"
                      : "var(--danger-text)",
                  marginLeft: 4,
                }}
              >
                {inviteMsg.text}
              </span>
            )}
            {stage === "interview_completed" && (
              <div
                style={{
                  display: "flex",
                  gap: 6,
                  marginLeft: "auto",
                  alignItems: "center",
                  padding: "4px 8px",
                  background: "rgba(251,146,60,0.10)",
                  border: "1px solid rgb(251 146 60 / 0.45)",
                  borderRadius: 8,
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 600, color: "rgb(251 191 36)", marginRight: 4 }}>
                  ⚠ DECIDE:
                </span>
                <button
                  className="btn"
                  onClick={sendTestProject}
                  disabled={!candidate.email || sendingTp}
                  title={!candidate.email ? "No email on file" : "Send role's test project email + move to Test Project"}
                  style={{ background: "rgb(168 85 247)", color: "white", borderColor: "rgb(168 85 247)", fontSize: 12 }}
                >
                  📤 {sendingTp ? "Sending…" : "Test Project"}
                </button>
                <button
                  className="btn"
                  onClick={() => moveToStage("bench", "Bench")}
                  title="Good candidate, holding for later"
                  style={{ fontSize: 12 }}
                >
                  🪑 Bench
                </button>
                <button
                  className="btn"
                  onClick={() => moveToStage("disqualified", "Disqualified")}
                  title="Bad fit — disqualify"
                  style={{ background: "rgb(220 38 38)", color: "white", borderColor: "rgb(220 38 38)", fontSize: 12 }}
                >
                  ❌ Bad Fit
                </button>
              </div>
            )}
            {tpMsg && (
              <span
                className="fade-in"
                style={{
                  fontSize: 12,
                  color: tpMsg.tone === "success" ? "var(--success-text)" : "var(--danger-text)",
                  marginLeft: 4,
                }}
              >
                {tpMsg.text}
              </span>
            )}
          </div>

          {/* Stage progress pill track */}
          <div style={{ marginTop: 14 }}>
            <div className="stage-track">
              {STAGE_ORDER.map((s, i) => {
                const done = i < currentIdx;
                const current = i === currentIdx;
                return (
                  <div
                    key={s}
                    className={`stage-pill ${done ? "stage-pill-done" : ""} ${current ? "stage-pill-current" : ""}`}
                    title={STAGE_LABEL[s]}
                  />
                );
              })}
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 10,
                color: "var(--text-faint)",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                marginTop: 6,
                fontWeight: 600,
              }}
            >
              {STAGE_ORDER.map((s, i) => (
                <span
                  key={s}
                  style={{
                    color:
                      i === currentIdx
                        ? "var(--accent)"
                        : i < currentIdx
                          ? "var(--accent-2)"
                          : "var(--text-faint)",
                  }}
                >
                  {STAGE_LABEL[s]}
                </span>
              ))}
            </div>
          </div>
        </div>

        <ScoreSummary candidate={candidate} />

        {/* Tabs */}
        <div style={{ padding: "12px 24px", borderBottom: "1px solid var(--border)" }}>
          <div className="pill-tabs">
            {(["details", "framework", "pipeline", "notes"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`pill-tab ${tab === t ? "pill-tab-active" : ""}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: "auto", padding: "20px 24px" }}>
          {tab === "details" && (
            <div className="fade-in" style={{ display: "grid", gap: 18 }}>
              <Field label="Email" value={candidate.email} />
              <Field label="Phone" value={candidate.phone} />
              <Field label="Location" value={candidate.location} />
              {candidate.loom_url && (
                <Field
                  label="Loom"
                  value={
                    <a
                      href={candidate.loom_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--accent)" }}
                    >
                      <Video size={12} style={{ display: "inline", marginRight: 4 }} />
                      Watch video <ExternalLink size={10} style={{ display: "inline" }} />
                    </a>
                  }
                />
              )}
              {candidate.portfolio_url && (
                <Field
                  label="Portfolio"
                  value={
                    <a
                      href={candidate.portfolio_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--accent)", wordBreak: "break-all" }}
                    >
                      {candidate.portfolio_url}{" "}
                      <ExternalLink size={10} style={{ display: "inline" }} />
                    </a>
                  }
                />
              )}
              <Field label="Availability" value={candidate.availability} />
              {candidate.qa_pairs && candidate.qa_pairs.length > 0 ? (
                candidate.qa_pairs.map((qa, i) => (
                  <Field key={`qa-${i}`} label={qa.label} value={qa.value} long />
                ))
              ) : (
                <>
                  <Field label="AI / Tech experience" value={candidate.ai_tech_experience} long />
                  <Field label="Current situation" value={candidate.current_situation} long />
                  <Field label="Monthly earnings" value={candidate.monthly_earnings} />
                  <Field label="Ultimate goal" value={candidate.ultimate_goal} long />
                </>
              )}
              <Field label="Source" value={candidate.source.toUpperCase()} />
              <details style={{ marginTop: 4 }}>
                <summary
                  style={{
                    cursor: "pointer",
                    fontSize: 12,
                    color: "var(--text-muted)",
                  }}
                >
                  Raw submission
                </summary>
                <pre
                  style={{
                    background: "var(--bg)",
                    padding: 14,
                    borderRadius: 8,
                    border: "1px solid var(--border)",
                    fontSize: 11,
                    overflow: "auto",
                    maxHeight: 320,
                    marginTop: 10,
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                  }}
                >
                  {JSON.stringify(candidate.raw_payload, null, 2)}
                </pre>
              </details>
            </div>
          )}

          {tab === "framework" && (
            <div className="fade-in">
              {role?.interview_framework_url ? (
                <div
                  style={{
                    padding: "20px 22px",
                    background: "var(--surface-2)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                    gap: 14,
                  }}
                >
                  <div>
                    <div className="label-eyebrow" style={{ marginBottom: 4 }}>
                      Interview framework
                    </div>
                    <div style={{ fontSize: 13, color: "var(--text)" }}>
                      {role.title} — opens in a new tab.
                    </div>
                  </div>
                  <a
                    href={role.interview_framework_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-primary"
                    style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, padding: "10px 16px" }}
                  >
                    <ExternalLink size={14} />
                    Open Interview Framework
                  </a>
                </div>
              ) : (
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-muted)",
                    textAlign: "center",
                    padding: 32,
                    border: "1px dashed var(--border)",
                    borderRadius: 10,
                  }}
                >
                  No interview framework URL set for {role?.title ?? "this role"} yet. Add one in
                  Roles → edit role → Interview framework.
                </div>
              )}
            </div>
          )}

          {tab === "pipeline" && (
            <div className="fade-in">
              {stageGroups.map((sg) => {
                const items = checklist.filter((c) => c.stage === sg);
                const doneCount = items.filter((i) => i.is_done).length;
                return (
                  <div key={sg} style={{ marginBottom: 22 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: 10,
                      }}
                    >
                      <div className="label-eyebrow">{sg.replace(/_/g, " ")}</div>
                      <span className="badge">
                        {doneCount}/{items.length}
                      </span>
                    </div>
                    <div className="card-2" style={{ padding: 4 }}>
                      {items.map((item) => (
                        <label
                          key={item.id}
                          className="note-card"
                          style={{
                            display: "flex",
                            gap: 10,
                            alignItems: "center",
                            padding: "10px 12px",
                            cursor: "pointer",
                            borderRadius: 8,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={item.is_done}
                            onChange={() => toggleChecklist(item)}
                          />
                          <span
                            style={{
                              fontSize: 13,
                              textDecoration: item.is_done ? "line-through" : "none",
                              color: item.is_done ? "var(--text-muted)" : "var(--text)",
                              transition: "color 140ms var(--ease-out)",
                            }}
                          >
                            {item.label}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
              {stageGroups.length === 0 && (
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-muted)",
                    textAlign: "center",
                    padding: 32,
                  }}
                >
                  No checklist items.
                </div>
              )}
            </div>
          )}

          {tab === "notes" && (
            <div className="fade-in">
              <div
                style={{
                  marginBottom: 18,
                  padding: "12px 14px",
                  background: summary ? "rgba(168,85,247,0.06)" : "var(--surface-2)",
                  border: `1px solid ${summary ? "rgba(168,85,247,0.35)" : "var(--border)"}`,
                  borderRadius: 10,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: summary ? 8 : 0,
                  }}
                >
                  <div
                    className="label-eyebrow"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      color: summary ? "rgb(192 132 252)" : "var(--text-muted)",
                    }}
                  >
                    <Sparkles size={12} />
                    Quick summary
                  </div>
                  <button
                    type="button"
                    className="btn"
                    onClick={regenerateSummary}
                    disabled={regeneratingSummary}
                    title="Regenerate summary from application"
                    style={{
                      fontSize: 11,
                      padding: "4px 8px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <RefreshCw size={11} />
                    {regeneratingSummary ? "Generating…" : summary ? "Regenerate" : "Generate"}
                  </button>
                </div>
                {summary ? (
                  <NoteBody body={summary} />
                ) : (
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    No summary yet. Click Generate to write a 3-5 bullet snapshot from the application.
                  </div>
                )}
              </div>
              <div style={{ marginBottom: 18 }}>
                <textarea
                  ref={textareaRef}
                  className="field"
                  placeholder="Add a note (call notes, references, etc.) — Cmd/Ctrl + Enter to submit"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      addNote();
                    }
                  }}
                  style={{
                    fontSize: 13,
                    padding: "10px 12px",
                    overflow: "hidden",
                  }}
                  rows={3}
                />
                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    marginTop: 8,
                    gap: 8,
                    alignItems: "center",
                    minHeight: 32,
                  }}
                >
                  {newNote.trim() && (
                    <span
                      className="fade-in"
                      style={{ fontSize: 11, color: "var(--text-muted)" }}
                    >
                      ⌘ + Enter
                    </span>
                  )}
                  <button
                    className="btn btn-primary slide-up"
                    style={{
                      opacity: newNote.trim() ? 1 : 0,
                      pointerEvents: newNote.trim() ? "auto" : "none",
                      transition: "opacity 160ms var(--ease-out)",
                    }}
                    onClick={addNote}
                    disabled={submitting}
                  >
                    {submitting ? "Adding…" : (
                      <>
                        <Check size={13} />
                        Add note
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {notes.map((n) => (
                  <div
                    key={n.id}
                    className="note-card"
                    style={{
                      padding: "12px 14px",
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        color: "var(--text-muted)",
                        marginBottom: 6,
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <span style={{ fontWeight: 500, color: "var(--text)" }}>
                        {n.author_email ?? "—"}
                      </span>
                      <span>•</span>
                      <span>{new Date(n.created_at).toLocaleString()}</span>
                    </div>
                    <NoteBody body={n.body} />
                  </div>
                ))}
              </div>
              {notes.length === 0 && (
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-muted)",
                    textAlign: "center",
                    padding: 32,
                  }}
                >
                  No notes yet.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  long,
}: {
  label: string;
  value: React.ReactNode;
  long?: boolean;
}) {
  if (!value) return null;
  return (
    <div>
      <div className="label-eyebrow" style={{ marginBottom: 4 }}>
        {label}
      </div>
      <div
        style={{
          fontSize: 13,
          whiteSpace: long ? "pre-wrap" : "normal",
          lineHeight: long ? 1.55 : 1.4,
        }}
      >
        {value}
      </div>
    </div>
  );
}

function ScoreSummary({ candidate }: { candidate: Candidate }) {
  const overall = candidate.overall_score;
  if (overall == null) return null;
  const tier =
    overall >= 8 ? { bg: "rgba(22,163,74,0.10)", border: "rgba(22,163,74,0.4)", text: "rgb(74 222 128)", label: "Strong" } :
    overall >= 6 ? { bg: "rgba(202,138,4,0.10)", border: "rgba(202,138,4,0.4)", text: "rgb(250 204 21)", label: "Decent" } :
    { bg: "rgba(220,38,38,0.10)", border: "rgba(220,38,38,0.45)", text: "rgb(248 113 113)", label: "Weak" };
  const hasInterview = candidate.interview_score != null;
  return (
    <div
      style={{
        margin: "0 24px",
        marginTop: 14,
        padding: "12px 14px",
        background: tier.bg,
        border: `1px solid ${tier.border}`,
        borderRadius: 8,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: tier.text, letterSpacing: "-0.02em" }}>
          {overall.toFixed(1)}
        </div>
        <div style={{ fontSize: 11, fontWeight: 600, color: tier.text, textTransform: "uppercase", letterSpacing: "0.06em" }}>
          {tier.label} · {hasInterview ? "App + Interview" : "App only"}
        </div>
        {hasInterview && candidate.application_score != null && (
          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
            (interview {candidate.interview_score?.toFixed(1)} · app {candidate.application_score.toFixed(1)})
          </div>
        )}
      </div>
      {candidate.application_score_summary && (
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6, lineHeight: 1.5 }}>
          {candidate.application_score_summary}
        </div>
      )}
    </div>
  );
}
