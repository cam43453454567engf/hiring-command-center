import Link from "next/link";
import { getServiceClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/types";
import { ExternalLink, ArrowRight } from "lucide-react";
import AddRoleDialog from "@/components/AddRoleDialog";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  const sb = getServiceClient();
  const [{ data: roles }, { data: counts }, { data: unreviewedRows }] = await Promise.all([
    sb.from("roles").select("*").order("priority"),
    sb.from("candidates").select("role_id, stage").neq("stage", "disqualified"),
    sb.from("candidates").select("role_id").eq("is_reviewed", false),
  ]);

  const countMap = new Map<string, number>();
  for (const c of (counts ?? []) as { role_id: string | null }[]) {
    if (!c.role_id) continue;
    countMap.set(c.role_id, (countMap.get(c.role_id) ?? 0) + 1);
  }
  const unreviewedMap = new Map<string, number>();
  for (const c of (unreviewedRows ?? []) as { role_id: string | null }[]) {
    if (!c.role_id) continue;
    unreviewedMap.set(c.role_id, (unreviewedMap.get(c.role_id) ?? 0) + 1);
  }

  return (
    <div className="fade-in">
      <div style={{ marginBottom: 20, display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0, letterSpacing: "-0.02em" }}>Roles</h1>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
            Priority-ordered. Click a role for its hiring knowledge base and active candidates.
          </div>
        </div>
        <AddRoleDialog />
      </div>

      <div style={{ display: "grid", gap: 10 }}>
        {((roles ?? []) as Role[]).map((r) => (
          <Link
            key={r.id}
            href={`/roles/${r.slug}`}
            className="card card-interactive"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 16,
              padding: 18,
              textDecoration: "none",
              color: "inherit",
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text-faint)", width: 32, letterSpacing: "-0.02em" }}>
              #{r.priority}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: "-0.01em" }}>{r.title}</div>
                {r.compensation && (
                  <span style={{ fontSize: 12, color: "var(--success-text)", fontWeight: 500 }}>
                    {r.compensation}
                  </span>
                )}
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  marginTop: 4,
                  fontSize: 11,
                  color: "var(--text-muted)",
                  flexWrap: "wrap",
                }}
              >
                {r.employment_type && <span>{r.employment_type}</span>}
                {r.role_location && <span>· {r.role_location}</span>}
                {r.apply_url && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    · Form <ExternalLink size={9} />
                  </span>
                )}
              </div>
            </div>
            <div style={{ display: "flex", gap: 24, alignItems: "center" }}>
              <Metric label="Active" value={countMap.get(r.id) ?? 0} />
              <Metric
                label="Unreviewed"
                value={unreviewedMap.get(r.id) ?? 0}
                accent={(unreviewedMap.get(r.id) ?? 0) > 0}
              />
              <Metric
                label="Source"
                value={r.jotform_id ? "JotForm" : r.typeform_id ? "TypeForm" : "—"}
                small
              />
              <AddRoleDialog role={r} variant="icon" />
              <ArrowRight size={16} color="var(--text-muted)" />
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  accent,
  small,
}: {
  label: string;
  value: React.ReactNode;
  accent?: boolean;
  small?: boolean;
}) {
  return (
    <div style={{ textAlign: "center", minWidth: 70 }}>
      <div
        style={{
          fontSize: small ? 13 : 22,
          fontWeight: 700,
          color: accent ? "var(--accent-2)" : "var(--text)",
          letterSpacing: "-0.02em",
          lineHeight: 1.1,
        }}
      >
        {value}
      </div>
      <div className="label-eyebrow" style={{ marginTop: 3 }}>
        {label}
      </div>
    </div>
  );
}
