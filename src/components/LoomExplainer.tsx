"use client";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, PlayCircle } from "lucide-react";

const STORAGE_KEY = "hcc:loom-collapsed";
// Override at deploy time via NEXT_PUBLIC_ONBOARDING_LOOM_ID — leaving the
// default empty hides the explainer card so the dashboard doesn't ship with
// somebody else's walkthrough video baked in.
const LOOM_ID = process.env.NEXT_PUBLIC_ONBOARDING_LOOM_ID ?? "";

export default function LoomExplainer() {
  const [collapsed, setCollapsed] = useState(true);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      // Default to collapsed; only expand if the user previously chose to.
      const stored = localStorage.getItem(STORAGE_KEY);
      setCollapsed(stored === null ? true : stored !== "0");
    } catch {
      /* noop */
    }
    setHydrated(true);
  }, []);

  function toggle() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* noop */
      }
      return next;
    });
  }

  // Render nothing when no onboarding Loom is configured — keeps the dashboard
  // clean for fresh installs.
  if (!LOOM_ID) return null;

  return (
    <div
      className="card slide-up"
      style={{
        marginBottom: 16,
        overflow: "hidden",
      }}
    >
      <button
        type="button"
        onClick={toggle}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
          background: "transparent",
          border: 0,
          color: "var(--text)",
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <PlayCircle size={16} style={{ color: "var(--accent)" }} />
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: "-0.01em" }}>
              How to use the dashboard
            </div>
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
              Quick walkthrough — Inbox, Pipeline, and candidate workflow
            </div>
          </div>
        </div>
        {hydrated &&
          (collapsed ? (
            <ChevronDown size={16} color="var(--text-muted)" />
          ) : (
            <ChevronUp size={16} color="var(--text-muted)" />
          ))}
      </button>

      {!collapsed && hydrated && (
        <div
          className="fade-in"
          style={{
            position: "relative",
            paddingBottom: "56.25%",
            height: 0,
            background: "#000",
            borderTop: "1px solid var(--border)",
          }}
        >
          <iframe
            src={`https://www.loom.com/embed/${LOOM_ID}?hide_owner=true&hide_share=true&hide_title=true&hideEmbedTopBar=true`}
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              border: 0,
            }}
          />
        </div>
      )}
    </div>
  );
}
