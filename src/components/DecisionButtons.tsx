"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PipelineStage } from "@/lib/types";

interface Props {
  candidateId: string;
  candidateEmail: string | null;
  /** Compact = small inline buttons for cards. Full = standard padding for drawer. */
  size?: "compact" | "full";
  /** Called immediately after a successful move so the parent can update its
   *  local state without waiting for a server refresh. */
  onMoved?: (nextStage: PipelineStage) => void;
}

export default function DecisionButtons({
  candidateId,
  candidateEmail,
  size = "compact",
  onMoved,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<"tp" | "bench" | "bad" | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "err" } | null>(null);

  async function moveTo(next: PipelineStage, label: string, key: "bench" | "bad") {
    setBusy(key);
    setMsg(null);
    // Optimistic — tell the parent right away so the card jumps columns.
    onMoved?.(next);
    try {
      const res = await fetch(`/api/candidates/${candidateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: next }),
      });
      if (!res.ok) {
        setMsg({ text: `Failed to move`, tone: "err" });
      } else {
        setMsg({ text: `Moved to ${label}`, tone: "ok" });
        router.refresh();
      }
    } catch {
      setMsg({ text: "Network error", tone: "err" });
    } finally {
      setBusy(null);
    }
  }

  async function sendTp() {
    if (!candidateEmail) {
      setMsg({ text: "No email on file", tone: "err" });
      return;
    }
    setBusy("tp");
    setMsg(null);
    onMoved?.("test_project");
    try {
      const res = await fetch(`/api/candidates/${candidateId}/send-test-project`, { method: "POST" });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setMsg({ text: json?.error ?? "Failed", tone: "err" });
        // Revert optimistic move on failure.
        onMoved?.("interview_completed");
      } else {
        setMsg({ text: "Test project sent", tone: "ok" });
        router.refresh();
      }
    } catch {
      setMsg({ text: "Network error", tone: "err" });
      onMoved?.("interview_completed");
    } finally {
      setBusy(null);
    }
  }

  const stop = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const isCompact = size === "compact";
  const btnStyle: React.CSSProperties = {
    fontSize: isCompact ? 10 : 12,
    fontWeight: 600,
    padding: isCompact ? "3px 7px" : "5px 10px",
    borderRadius: 4,
    border: "1px solid",
    cursor: "pointer",
    lineHeight: 1.2,
    whiteSpace: "nowrap",
    transition: "opacity 120ms",
  };

  return (
    <div
      onClick={stop}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        marginTop: isCompact ? 6 : 0,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          fontSize: isCompact ? 9 : 11,
          fontWeight: 700,
          color: "rgb(248 113 113)",
          textTransform: "uppercase",
          letterSpacing: "0.04em",
        }}
      >
        🚩 Status update needed
      </div>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button
          onClick={(e) => { stop(e); sendTp(); }}
          disabled={busy !== null}
          style={{
            ...btnStyle,
            background: "rgb(168 85 247)",
            color: "white",
            borderColor: "rgb(168 85 247)",
            opacity: busy && busy !== "tp" ? 0.5 : 1,
          }}
          title="Send role's test project email + move to Test Project"
        >
          {busy === "tp" ? "…" : "📤 Test"}
        </button>
        <button
          onClick={(e) => { stop(e); moveTo("bench", "Bench", "bench"); }}
          disabled={busy !== null}
          style={{
            ...btnStyle,
            background: "var(--surface-2)",
            color: "var(--text)",
            borderColor: "var(--border)",
            opacity: busy && busy !== "bench" ? 0.5 : 1,
          }}
          title="Good candidate, holding for later"
        >
          {busy === "bench" ? "…" : "🪑 Bench"}
        </button>
        <button
          onClick={(e) => { stop(e); moveTo("disqualified", "Bad Fit", "bad"); }}
          disabled={busy !== null}
          style={{
            ...btnStyle,
            background: "rgb(220 38 38)",
            color: "white",
            borderColor: "rgb(220 38 38)",
            opacity: busy && busy !== "bad" ? 0.5 : 1,
          }}
          title="Bad fit — disqualify"
        >
          {busy === "bad" ? "…" : "❌ Bad Fit"}
        </button>
      </div>
      {msg && (
        <div
          style={{
            fontSize: isCompact ? 9 : 11,
            color: msg.tone === "ok" ? "var(--success-text)" : "var(--danger-text)",
            marginTop: 2,
          }}
        >
          {msg.text}
        </div>
      )}
    </div>
  );
}
