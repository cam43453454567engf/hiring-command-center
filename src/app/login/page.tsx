"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createSupabaseBrowser } from "@/lib/supabase/browser";

function LoginForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sp = useSearchParams();
  const urlErr = sp.get("error");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const sb = createSupabaseBrowser();
    const { error } = await sb.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/inbox`,
      },
    });
    if (error) setError(error.message);
    else setSent(true);
  }

  return (
    <form
      onSubmit={handleSubmit}
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        padding: 32,
        width: 380,
      }}
    >
      <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 4 }}>
        Hiring Command Center
      </div>
      <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 20 }}>
        Sign in with your work email.
      </div>

      {urlErr === "not_allowed" && (
        <div
          style={{
            padding: 10,
            background: "rgba(239,68,68,0.1)",
            border: "1px solid var(--danger)",
            borderRadius: 6,
            fontSize: 12,
            marginBottom: 12,
          }}
        >
          That email is not on the allowlist.
        </div>
      )}

      {sent ? (
        <div style={{ fontSize: 13 }}>
          Check <strong>{email}</strong> for a magic link.
        </div>
      ) : (
        <>
          <input
            type="email"
            required
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 12px",
              background: "var(--bg)",
              border: "1px solid var(--border)",
              borderRadius: 6,
              color: "var(--text)",
              fontSize: 14,
              marginBottom: 12,
            }}
          />
          <button type="submit" className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }}>
            Send magic link
          </button>
          {error && (
            <div style={{ marginTop: 10, fontSize: 12, color: "var(--danger)" }}>{error}</div>
          )}
        </>
      )}
    </form>
  );
}

export default function LoginPage() {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
