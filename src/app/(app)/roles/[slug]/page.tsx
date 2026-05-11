import Link from "next/link";
import { notFound } from "next/navigation";
import { getServiceClient } from "@/lib/supabase/server";
import type { Candidate, Role, RoleResource } from "@/lib/types";
import { STAGE_LABEL } from "@/lib/types";
import { ExternalLink, FileText, FileSignature, BookOpen, GraduationCap } from "lucide-react";
import AddRoleDialog from "@/components/AddRoleDialog";

export const dynamic = "force-dynamic";

export default async function RoleDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const sb = getServiceClient();

  const { data: role } = await sb
    .from("roles")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (!role) notFound();
  const r = role as Role;

  const { data: candidates } = await sb
    .from("candidates")
    .select("*")
    .eq("role_id", r.id)
    .order("is_pinned", { ascending: false })
    .order("applied_at", { ascending: false });

  const cs = (candidates ?? []) as Candidate[];

  return (
    <div>
      <Link href="/roles" style={{ fontSize: 12, color: "var(--text-muted)", textDecoration: "none" }}>
        ← All roles
      </Link>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", margin: "16px 0 24px" }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 600, margin: 0 }}>{r.title}</h1>
          {r.apply_url && (
            <a
              href={r.apply_url}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8, display: "inline-block" }}
            >
              {r.apply_url} <ExternalLink size={10} style={{ display: "inline" }} />
            </a>
          )}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <AddRoleDialog role={r} />
          <Link href={`/pipeline?role=${r.slug}`} className="btn btn-primary">
            View Pipeline →
          </Link>
        </div>
      </div>

      <ResourceList role={r} />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Hiring knowledge base */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, padding: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Hiring Knowledge Base</div>
          {r.kb_markdown ? (
            <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>
              {r.kb_markdown}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
              No knowledge base content yet. Add role breakdown, interview framework, sourcing playbook, and hiring flow checklist here.
              <br /><br />
              (Editable KB coming in v2 — drop markdown via Supabase SQL for now.)
            </div>
          )}
        </div>

        {/* Active candidates */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>Candidates ({cs.length})</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 500, overflow: "auto" }}>
            {cs.map((c) => (
              <Link
                key={c.id}
                href={`/inbox?candidate=${c.id}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: 10,
                  background: c.is_pinned ? "rgba(251,191,36,0.06)" : "var(--surface-2)",
                  border: `1px solid ${c.is_pinned ? "var(--accent)" : "var(--border)"}`,
                  borderRadius: 6,
                  textDecoration: "none",
                  color: "inherit",
                  fontSize: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 500 }}>{c.name}</div>
                  <div style={{ color: "var(--text-muted)", fontSize: 11 }}>{c.email}</div>
                </div>
                <span className="chip">{STAGE_LABEL[c.stage]}</span>
              </Link>
            ))}
            {cs.length === 0 && (
              <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)", fontSize: 12 }}>
                No candidates yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ResourceList({ role }: { role: Role }) {
  const items: { icon: React.ReactNode; label: string; url: string | null }[] = [
    { icon: <FileText size={14} />, label: "Application form", url: role.apply_url },
    { icon: <FileText size={14} />, label: "Role description", url: role.role_description_url },
    { icon: <FileSignature size={14} />, label: "Contractor agreement", url: role.contractor_agreement_url },
    { icon: <BookOpen size={14} />, label: "Onboarding guide", url: role.onboarding_guide_url },
    { icon: <GraduationCap size={14} />, label: "Bootcamp / training", url: role.bootcamp_url },
  ];
  const extra: RoleResource[] = role.additional_resources ?? [];
  const present = items.filter((i) => i.url);
  if (present.length === 0 && extra.length === 0) return null;

  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: 16,
        marginBottom: 16,
      }}
    >
      <div className="label-eyebrow" style={{ marginBottom: 10 }}>Resources</div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
          gap: 8,
        }}
      >
        {present.map((i) => (
          <a
            key={i.label}
            href={i.url!}
            target="_blank"
            rel="noreferrer"
            className="card-interactive"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 12px",
              border: "1px solid var(--border)",
              borderRadius: 6,
              fontSize: 13,
              color: "inherit",
              textDecoration: "none",
              background: "var(--surface-2)",
            }}
          >
            <span style={{ color: "var(--text-muted)" }}>{i.icon}</span>
            <span style={{ flex: 1 }}>{i.label}</span>
            <ExternalLink size={11} color="var(--text-muted)" />
          </a>
        ))}
        {extra.map((r, i) => (
          <a
            key={`x-${i}`}
            href={r.url}
            target="_blank"
            rel="noreferrer"
            className="card-interactive"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 12px",
              border: "1px solid var(--border)",
              borderRadius: 6,
              fontSize: 13,
              color: "inherit",
              textDecoration: "none",
              background: "var(--surface-2)",
            }}
          >
            <span style={{ color: "var(--text-muted)" }}>•</span>
            <span style={{ flex: 1 }}>{r.label}</span>
            <ExternalLink size={11} color="var(--text-muted)" />
          </a>
        ))}
      </div>
    </div>
  );
}
