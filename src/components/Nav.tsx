"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/browser";

const LINKS: { href: string; label: string; badge?: "actionCount" }[] = [
  { href: "/inbox", label: "Inbox" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/roles", label: "Roles" },
  { href: "/action", label: "Action Needed", badge: "actionCount" },
];

export default function Nav({ email, actionCount = 0 }: { email: string; actionCount?: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showProgress, setShowProgress] = useState(false);
  const lastPathRef = useRef(pathname);

  // Show top progress bar briefly on every pathname change.
  useEffect(() => {
    if (lastPathRef.current === pathname) return;
    lastPathRef.current = pathname;
    setShowProgress(true);
    const t = window.setTimeout(() => setShowProgress(false), 350);
    return () => window.clearTimeout(t);
  }, [pathname]);

  // While useTransition is pending (during navigation start), keep bar visible.
  useEffect(() => {
    if (isPending) setShowProgress(true);
  }, [isPending]);

  async function signOut() {
    const sb = createSupabaseBrowser();
    await sb.auth.signOut();
    router.push("/login");
  }

  function handleNavClick(href: string) {
    if (pathname?.startsWith(href)) return;
    setShowProgress(true);
    startTransition(() => {
      router.push(href);
    });
  }

  return (
    <nav
      style={{
        position: "relative",
        borderBottom: "1px solid var(--border)",
        padding: "12px 32px",
        display: "flex",
        alignItems: "center",
        gap: 24,
        background: "var(--surface)",
        backdropFilter: "saturate(180%) blur(8px)",
      }}
    >
      <div style={{ fontWeight: 600, fontSize: 14, display: "flex", alignItems: "center", gap: 8, letterSpacing: "-0.01em" }}>
        <span className="logo-dot" style={{ color: "var(--accent)", display: "inline-block" }}>●</span>
        <span>Hiring Command Center</span>
      </div>
      <div style={{ display: "flex", gap: 2 }}>
        {LINKS.map((l) => {
          const active = pathname?.startsWith(l.href) ?? false;
          return (
            <Link
              key={l.href}
              href={l.href}
              prefetch={true}
              onMouseEnter={() => router.prefetch(l.href)}
              onFocus={() => router.prefetch(l.href)}
              onClick={(e) => {
                e.preventDefault();
                handleNavClick(l.href);
              }}
              className={`nav-link ${active ? "nav-link-active" : ""}`}
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              {l.label}
              {l.badge === "actionCount" && actionCount > 0 && (
                <span
                  style={{
                    background: "rgb(220 38 38)",
                    color: "white",
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "1px 6px",
                    borderRadius: 9,
                    lineHeight: 1.4,
                    minWidth: 16,
                    textAlign: "center",
                  }}
                >
                  {actionCount > 99 ? "99+" : actionCount}
                </span>
              )}
            </Link>
          );
        })}
      </div>
      <div style={{ marginLeft: "auto", display: "flex", gap: 12, alignItems: "center" }}>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{email}</span>
        <button className="btn btn-ghost" onClick={signOut} style={{ fontSize: 12 }}>
          Sign out
        </button>
      </div>

      {showProgress && <div className="nav-progress" />}
    </nav>
  );
}
