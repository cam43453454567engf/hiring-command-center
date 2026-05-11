"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  candidateId: string;
  candidateName: string;
}

export default function ReplyBox({ candidateId, candidateName }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"ai" | "verbatim" | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [sentBody, setSentBody] = useState<string | null>(null);

  async function send(mode: "ai" | "verbatim") {
    if (!text.trim()) {
      setMsg({ tone: "err", text: "Type something first" });
      return;
    }
    setBusy(mode);
    setMsg(null);
    try {
      const res = await fetch(`/api/candidates/${candidateId}/reply-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, text }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; body?: string; subject?: string; error?: string }
        | null;
      if (!res.ok) {
        setMsg({ tone: "err", text: json?.error ?? "Failed to send" });
      } else {
        setMsg({ tone: "ok", text: `Sent to ${candidateName} ✓` });
        setSentBody(json?.body ?? text);
        setText("");
        // Refresh after a short delay so the user sees the success state.
        setTimeout(() => router.refresh(), 1500);
      }
    } catch {
      setMsg({ tone: "err", text: "Network error" });
    } finally {
      setBusy(null);
    }
  }

  if (!open) {
    return (
      <button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className="btn"
        style={{
          fontSize: 12,
          padding: "5px 10px",
          background: "rgb(168 85 247)",
          color: "white",
          borderColor: "rgb(168 85 247)",
        }}
      >
        ↩️ Reply
      </button>
    );
  }

  if (sentBody) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          marginTop: 10,
          padding: 10,
          background: "rgba(34,197,94,0.08)",
          border: "1px solid rgba(34,197,94,0.30)",
          borderRadius: 6,
          fontSize: 12,
          whiteSpace: "pre-wrap",
        }}
      >
        <div style={{ color: "var(--success-text)", fontWeight: 600, marginBottom: 6 }}>
          ✓ Sent
        </div>
        {sentBody}
      </div>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        marginTop: 10,
        padding: 10,
        background: "var(--surface-2)",
        border: "1px solid var(--border)",
        borderRadius: 6,
      }}
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder='AI mode: type instructions ("tell him yes, deadline still stands"). Verbatim mode: type the exact email body.'
        style={{
          width: "100%",
          fontSize: 13,
          padding: 8,
          background: "var(--surface)",
          color: "var(--text)",
          border: "1px solid var(--border)",
          borderRadius: 4,
          resize: "vertical",
          fontFamily: "inherit",
          lineHeight: 1.5,
        }}
        disabled={busy !== null}
      />
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            send("ai");
          }}
          disabled={busy !== null}
          className="btn"
          style={{
            fontSize: 12,
            padding: "5px 10px",
            background: "rgb(168 85 247)",
            color: "white",
            borderColor: "rgb(168 85 247)",
            opacity: busy === "verbatim" ? 0.4 : 1,
          }}
          title="Treat your text as instructions; Claude drafts the actual email"
        >
          {busy === "ai" ? "Drafting..." : "🤖 AI-draft + send"}
        </button>
        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            send("verbatim");
          }}
          disabled={busy !== null}
          className="btn"
          style={{
            fontSize: 12,
            padding: "5px 10px",
            opacity: busy === "ai" ? 0.4 : 1,
          }}
          title="Send your text as-is, no AI"
        >
          {busy === "verbatim" ? "Sending..." : "Send verbatim"}
        </button>
        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            setText("");
            setMsg(null);
          }}
          className="btn btn-ghost"
          style={{ fontSize: 12, padding: "5px 10px" }}
          disabled={busy !== null}
        >
          Cancel
        </button>
        {msg && (
          <span
            style={{
              fontSize: 12,
              color: msg.tone === "ok" ? "var(--success-text)" : "var(--danger-text)",
              marginLeft: "auto",
            }}
          >
            {msg.text}
          </span>
        )}
      </div>
    </div>
  );
}
