import { getServiceClient } from "@/lib/supabase/server";
import PipelineBoard from "@/components/PipelineBoard";
import type { Candidate, Role } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  const { role: roleSlug } = await searchParams;
  const sb = getServiceClient();

  const [{ data: roles }] = await Promise.all([
    sb.from("roles").select("*").eq("is_active", true).order("priority"),
  ]);

  const activeRoles = (roles ?? []) as Role[];
  const selectedRole = roleSlug ? activeRoles.find((r) => r.slug === roleSlug) : null;

  const query = sb
    .from("candidates")
    .select("*")
    .order("overall_score", { ascending: false, nullsFirst: false })
    .order("applied_at", { ascending: false })
    .limit(1000);
  if (selectedRole) query.eq("role_id", selectedRole.id);

  const { data: candidates } = await query;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>Pipeline</h1>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
            Drag candidates between stages.
          </div>
        </div>
      </div>
      <PipelineBoard
        roles={activeRoles}
        selectedRoleId={selectedRole?.id ?? null}
        candidates={(candidates ?? []) as Candidate[]}
      />
    </div>
  );
}
