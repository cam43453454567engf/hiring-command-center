"use client";

// Despite the file name (kept for back-compat with imports), this is a generic
// video player. Candidates send links from Loom, YouTube, Vimeo, Google Drive,
// Dropbox, Tella, Wistia, Streamable, or just a raw .mp4 — handle all of them.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, ExternalLink, Check, FlaskConical, Sofa, ThumbsDown } from "lucide-react";

export interface VideoActions {
  // Each handler returns a Promise so the modal can show a busy state during
  // the request. Returning false tells the modal to keep itself open (e.g.
  // a guard rejected the action); anything else closes after success.
  onApprove?: () => Promise<boolean | void> | boolean | void;
  onTestProject?: () => Promise<boolean | void> | boolean | void;
  onBench?: () => Promise<boolean | void> | boolean | void;
  onBadFit?: () => Promise<boolean | void> | boolean | void;
  // What to show when the email/disqualification/bench has already happened
  // for this candidate so we don't pretend the buttons are enabled.
  approveLabel?: string;
  approveDisabled?: boolean;
  benchDisabled?: boolean;
  badFitDisabled?: boolean;
  testProjectDisabled?: boolean;
}

interface Props {
  url: string | null;
  title?: string;
  open: boolean;
  onClose: () => void;
  actions?: VideoActions;
}

type EmbedKind =
  | { kind: "iframe"; src: string; provider: string }
  | { kind: "video"; src: string; provider: string }
  | { kind: "unknown"; provider: string };

function detectEmbed(rawInput: string): EmbedKind {
  const input = rawInput.trim();
  if (!input) return { kind: "unknown", provider: "Video" };

  // 1. Loom
  if (/^[a-f0-9]{24,}$/i.test(input)) {
    return { kind: "iframe", src: `https://www.loom.com/embed/${input}`, provider: "Loom" };
  }
  let m = input.match(/loom\.com\/(?:share|embed)\/([a-zA-Z0-9-]+)/i);
  if (m) return { kind: "iframe", src: `https://www.loom.com/embed/${m[1]}`, provider: "Loom" };

  // 2. YouTube — youtu.be/<id>, youtube.com/watch?v=, /shorts/, /embed/
  m = input.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|v\/))([a-zA-Z0-9_-]{11})/i);
  if (m) return { kind: "iframe", src: `https://www.youtube.com/embed/${m[1]}`, provider: "YouTube" };

  // 3. Vimeo — vimeo.com/<id> or player.vimeo.com/video/<id>
  m = input.match(/vimeo\.com\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,})/i);
  if (m) return { kind: "iframe", src: `https://player.vimeo.com/video/${m[1]}`, provider: "Vimeo" };

  // 4. Google Drive — drive.google.com/file/d/<id>/view
  m = input.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (m) return { kind: "iframe", src: `https://drive.google.com/file/d/${m[1]}/preview`, provider: "Google Drive" };
  // Drive open?id= variant
  m = input.match(/drive\.google\.com\/(?:open|uc)\?(?:[^&]*&)*id=([a-zA-Z0-9_-]+)/i);
  if (m) return { kind: "iframe", src: `https://drive.google.com/file/d/${m[1]}/preview`, provider: "Google Drive" };

  // 5. Dropbox — flip ?dl=0 to ?raw=1 for inline play
  if (/dropbox\.com/i.test(input)) {
    const direct = input.replace(/\?dl=\d/i, "?raw=1").replace(/&dl=\d/gi, "");
    if (/\.(mp4|m4v|mov|webm)$/i.test(direct.split("?")[0])) {
      return { kind: "video", src: direct, provider: "Dropbox" };
    }
    return { kind: "iframe", src: direct, provider: "Dropbox" };
  }

  // 6. Tella — tella.tv/video/<id> or tella.tv/share/<id>
  m = input.match(/tella\.tv\/(?:video|share)\/([a-zA-Z0-9-]+)/i);
  if (m) return { kind: "iframe", src: `https://www.tella.tv/video/${m[1]}/embed`, provider: "Tella" };

  // 7. Wistia — <account>.wistia.com/medias/<id>
  m = input.match(/wistia\.com\/(?:medias|embed\/medias)\/([a-zA-Z0-9]+)/i);
  if (m) return { kind: "iframe", src: `https://fast.wistia.net/embed/iframe/${m[1]}`, provider: "Wistia" };

  // 8. Streamable — streamable.com/<id>
  m = input.match(/streamable\.com\/(?:e\/)?([a-zA-Z0-9]+)/i);
  if (m) return { kind: "iframe", src: `https://streamable.com/e/${m[1]}`, provider: "Streamable" };

  // 9. Vidyard — share.vidyard.com/watch/<id> or vidyard.com/watch/<id>
  m = input.match(/vidyard\.com\/(?:watch|embed\/v4\/share)\/([a-zA-Z0-9_-]+)/i);
  if (m) return { kind: "iframe", src: `https://play.vidyard.com/${m[1]}`, provider: "Vidyard" };

  // 10. Direct video file (mp4/webm/mov/m4v) — render with <video>
  if (/\.(mp4|m4v|mov|webm|ogg)(\?|#|$)/i.test(input)) {
    return { kind: "video", src: input, provider: "Video" };
  }

  // 11. Anything else — try to embed as iframe (works for many sites);
  // fall back to "open in new tab" if it refuses with X-Frame-Options.
  if (/^https?:\/\//i.test(input)) {
    return { kind: "iframe", src: input, provider: "Link" };
  }

  return { kind: "unknown", provider: "Video" };
}

export default function LoomPlayer({ url, title, open, onClose, actions }: Props) {
  const [mounted, setMounted] = useState(false);
  const [busy, setBusy] = useState<"approve" | "tp" | "bench" | "bad" | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => setMounted(true), []);

  // When the modal closes, drop the busy lock so the next candidate's modal
  // doesn't open with a phantom spinner.
  useEffect(() => {
    if (!open) setBusy(null);
  }, [open]);

  // Iframes (Loom, YouTube, etc.) capture keyboard focus once you click play,
  // and cross-origin iframes do NOT bubble keydown events to the parent. Net
  // effect: shortcuts only fire when something OUTSIDE the iframe has focus.
  // We force-focus the modal container when it opens AND every time a new
  // video URL loads (auto-advance), so shortcuts work without manual clicks.
  useEffect(() => {
    if (!open || !mounted) return;
    const t = window.setTimeout(() => containerRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [open, mounted, url]);

  useEffect(() => {
    if (!open) return;
    async function run(
      key: "approve" | "tp" | "bench" | "bad",
      handler: VideoActions[keyof VideoActions] | undefined,
    ) {
      if (!handler || busy) return;
      setBusy(key);
      try {
        const result = await (handler as () => Promise<boolean | void> | boolean | void)();
        // Default to closing on success; handler returns false to keep open.
        if (result !== false) onClose();
      } finally {
        setBusy(null);
      }
    }
    function onKey(e: KeyboardEvent) {
      // Ignore shortcuts when the user is typing in an input/textarea (they
      // shouldn't be while a modal is up, but iframes can steal focus and
      // we want to be defensive).
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (!actions) return;
      const k = e.key.toLowerCase();
      if (k === "a" && actions.onApprove && !actions.approveDisabled) {
        e.preventDefault();
        void run("approve", actions.onApprove);
      } else if (k === "t" && actions.onTestProject && !actions.testProjectDisabled) {
        e.preventDefault();
        void run("tp", actions.onTestProject);
      } else if (k === "b" && actions.onBench && !actions.benchDisabled) {
        e.preventDefault();
        void run("bench", actions.onBench);
      } else if ((k === "d" || k === "x") && actions.onBadFit && !actions.badFitDisabled) {
        e.preventDefault();
        void run("bad", actions.onBadFit);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, actions, busy]);

  if (!mounted || !open || !url) return null;

  const embed = detectEmbed(url);

  async function trigger(
    key: "approve" | "tp" | "bench" | "bad",
    handler: VideoActions[keyof VideoActions] | undefined,
  ) {
    if (!handler || busy) return;
    setBusy(key);
    try {
      const result = await (handler as () => Promise<boolean | void> | boolean | void)();
      if (result !== false) onClose();
    } finally {
      setBusy(null);
    }
  }

  return createPortal(
    <div
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.78)",
        zIndex: 200,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 32,
        backdropFilter: "blur(4px)",
      }}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation();
          // Re-focus the modal container any time the user clicks outside the
          // iframe (e.g. on the action bar or modal background). The iframe
          // steals focus on play; this lets the user reclaim shortcut control
          // by simply clicking off the video.
          containerRef.current?.focus();
        }}
        onMouseDown={() => containerRef.current?.focus()}
        style={{
          background: "var(--surface)",
          borderRadius: 12,
          boxShadow: "0 30px 80px rgba(0,0,0,0.6)",
          width: "min(1100px, 100%)",
          maxHeight: "calc(100vh - 80px)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          outline: "none",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "12px 16px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 600 }}>
            {title ? `${title} — ${embed.provider}` : `${embed.provider} recording`}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="btn"
              style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}
              title={`Open in ${embed.provider}`}
            >
              <ExternalLink size={13} /> Open in {embed.provider}
            </a>
            <button
              onClick={onClose}
              aria-label="Close"
              className="btn btn-ghost"
              style={{ padding: 6 }}
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div
          style={{
            position: "relative",
            background: "#000",
            aspectRatio: "16 / 9",
            width: "100%",
          }}
        >
          {embed.kind === "iframe" && (
            <iframe
              src={embed.src}
              allow="autoplay; fullscreen; clipboard-write; picture-in-picture"
              allowFullScreen
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                border: 0,
              }}
            />
          )}
          {embed.kind === "video" && (
            <video
              src={embed.src}
              controls
              autoPlay={false}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                background: "#000",
              }}
            >
              Your browser does not support the video tag.
            </video>
          )}
          {embed.kind === "unknown" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                color: "var(--text-muted)",
                fontSize: 13,
                padding: 16,
                textAlign: "center",
                gap: 12,
              }}
            >
              <div>This URL doesn't look like a recognized video platform.</div>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="btn"
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <ExternalLink size={13} /> Open in new tab
              </a>
            </div>
          )}
        </div>

        {actions && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              padding: "10px 16px",
              borderTop: "1px solid var(--border)",
              background: "var(--bg)",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <ShortcutButton
                hotkey="A"
                icon={<Check size={13} />}
                label={actions.approveLabel ?? "Approve"}
                tone="success"
                disabled={!actions.onApprove || actions.approveDisabled || busy !== null}
                busy={busy === "approve"}
                onClick={() => trigger("approve", actions.onApprove)}
              />
              <ShortcutButton
                hotkey="T"
                icon={<FlaskConical size={13} />}
                label="Test project"
                tone="info"
                disabled={!actions.onTestProject || actions.testProjectDisabled || busy !== null}
                busy={busy === "tp"}
                onClick={() => trigger("tp", actions.onTestProject)}
              />
              <ShortcutButton
                hotkey="B"
                icon={<Sofa size={13} />}
                label="Bench"
                tone="muted"
                disabled={!actions.onBench || actions.benchDisabled || busy !== null}
                busy={busy === "bench"}
                onClick={() => trigger("bench", actions.onBench)}
              />
              <ShortcutButton
                hotkey="D"
                icon={<ThumbsDown size={13} />}
                label="Bad fit"
                tone="danger"
                disabled={!actions.onBadFit || actions.badFitDisabled || busy !== null}
                busy={busy === "bad"}
                onClick={() => trigger("bad", actions.onBadFit)}
              />
            </div>
            <div style={{ fontSize: 11, color: "var(--text-faint)" }}>
              <Kbd>Esc</Kbd> to close
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "1px 5px",
        border: "1px solid var(--border)",
        borderRadius: 4,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: 10,
        fontWeight: 600,
        color: "var(--text-muted)",
        background: "var(--surface)",
        marginRight: 2,
      }}
    >
      {children}
    </span>
  );
}

function ShortcutButton({
  hotkey,
  icon,
  label,
  tone,
  disabled,
  busy,
  onClick,
}: {
  hotkey: string;
  icon: React.ReactNode;
  label: string;
  tone: "success" | "info" | "muted" | "danger";
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  const palette: Record<typeof tone, { bg: string; border: string; color: string }> = {
    success: {
      bg: "rgba(34,197,94,0.10)",
      border: "rgba(34,197,94,0.4)",
      color: "rgb(74 222 128)",
    },
    info: {
      bg: "rgba(96,165,250,0.10)",
      border: "rgba(96,165,250,0.4)",
      color: "rgb(147 197 253)",
    },
    muted: {
      bg: "rgba(148,163,184,0.10)",
      border: "rgba(148,163,184,0.35)",
      color: "var(--text)",
    },
    danger: {
      bg: "rgba(220,38,38,0.10)",
      border: "rgba(220,38,38,0.40)",
      color: "rgb(248 113 113)",
    },
  };
  const p = palette[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="btn"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        fontSize: 12,
        background: p.bg,
        borderColor: p.border,
        color: p.color,
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      <Kbd>{hotkey}</Kbd>
      {icon}
      {busy ? "…" : label}
    </button>
  );
}
