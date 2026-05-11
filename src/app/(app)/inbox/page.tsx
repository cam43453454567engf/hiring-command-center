import { getServiceClient } from "@/lib/supabase/server";
import InboxBoard from "@/components/InboxBoard";
import LoomExplainer from "@/components/LoomExplainer";
import type { Candidate, Role } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const sb = getServiceClient();
  const [{ data: candidates }, { data: roles }] = await Promise.all([
    sb
      .from("candidates")
      .select("*")
      .order("is_pinned", { ascending: false })
      .order("overall_score", { ascending: false, nullsFirst: false })
      .order("applied_at", { ascending: false })
      .limit(500),
    sb.from("roles").select("*").eq("is_active", true).order("priority"),
  ]);

  return (
    <div className="fade-in">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 16,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0, letterSpacing: "-0.02em" }}>Inbox</h1>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
            All applications — newest first. Pinned rows stay on top.
          </div>
        </div>
      </div>

      <InboxBoard
        candidates={(candidates ?? []) as Candidate[]}
        roles={(roles ?? []) as Role[]}
      />

      <LoomExplainer />
    </div>
  );
}
