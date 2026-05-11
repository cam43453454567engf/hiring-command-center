import React from "react";

/**
 * Tiny inline markdown renderer for note bodies. Handles the subset we
 * actually use: **bold**, [text](url), and bare http(s) URLs. Intentionally
 * not a full markdown parser — keeps the bundle small and the render fast.
 */
export default function NoteBody({ body }: { body: string }) {
  // Strip our internal idempotency signature (e.g. "<!--grain-id:abc-->").
  const cleaned = body.replace(/<!--[^>]*-->/g, "").trimEnd();
  const lines = cleaned.split("\n");

  return (
    <div style={{ fontSize: 13, lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
      {lines.map((line, i) => (
        <div key={i} style={{ minHeight: line.trim() === "" ? "0.6em" : undefined }}>
          {renderInline(line)}
        </div>
      ))}
    </div>
  );
}

const TOKEN_RE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)|(https?:\/\/[^\s<>"']+)/g;

function renderInline(line: string): React.ReactNode {
  const out: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(line)) !== null) {
    if (m.index > lastIndex) {
      out.push(line.slice(lastIndex, m.index));
    }
    if (m[1] !== undefined) {
      // **bold**
      out.push(<strong key={key++}>{m[1]}</strong>);
    } else if (m[2] !== undefined && m[3] !== undefined) {
      // [text](url)
      out.push(
        <a
          key={key++}
          href={m[3]}
          target="_blank"
          rel="noreferrer"
          style={{ color: "var(--accent)", textDecoration: "underline" }}
        >
          {m[2]}
        </a>,
      );
    } else if (m[4] !== undefined) {
      // bare URL
      out.push(
        <a
          key={key++}
          href={m[4]}
          target="_blank"
          rel="noreferrer"
          style={{ color: "var(--accent)", textDecoration: "underline" }}
        >
          {m[4]}
        </a>,
      );
    }
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < line.length) {
    out.push(line.slice(lastIndex));
  }
  return out.length > 0 ? out : line;
}
