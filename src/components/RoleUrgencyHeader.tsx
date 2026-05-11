import Link from "next/link";
import type { Role, Candidate, PipelineStage } from "@/lib/types";
import { STAGE_LABEL } from "@/lib/types";
import AddHiringDeadlineButton from "./AddHiringDeadlineButton";

interface Props {
  roles: Role[];
  candidates: Candidate[];
}

const STAGE_FUNNEL: PipelineStage[] = [
  "applied",
  "interview_requested",
  "interview_booked",
  "interview_completed",
  "test_project",
  "hired",
  "bench",
];

interface UrgencyTone {
  bg: string;
  border: string;
  text: string;
  label: string;
}

function deadlineTone(daysLeft: number | null, urgency: Role["urgency"]): UrgencyTone {
  if (urgency === "back-burner") {
    return { bg: "rgba(148,163,184,0.08)", border: "rgba(148,163,184,0.3)", text: "var(--text-muted)", label: "Back-burner" };
  }
  if (urgency === "urgent" || (daysLeft !== null && daysLeft < 14)) {
    return { bg: "rgba(220,38,38,0.10)", border: "rgba(220,38,38,0.45)", text: "rgb(248 113 113)", label: "Urgent" };
  }
  if (daysLeft !== null && daysLeft < 30) {
    return { bg: "rgba(202,138,4,0.10)", border: "rgba(202,138,4,0.4)", text: "rgb(250 204 21)", label: "Soon" };
  }
  return { bg: "rgba(34,197,94,0.08)", border: "rgba(34,197,94,0.3)", text: "rgb(74 222 128)", label: "On track" };
}

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.ceil(ms / 86_400_000);
}

export default function RoleUrgencyHeader({ roles, candidates }: Props) {
  // Only roles with an active hire-by deadline show in this header.
  // The /roles page is the directory of every role we'll ever hire for; this
  // header is "what do we need to hire RIGHT NOW with a deadline".
  const deadlineRoles = roles.filter((r) => !!r.hire_by_date);

  // Always show the empty-state CTA (the Add button) so the user can populate
  // this section from the inbox without going to /roles.
  if (deadlineRoles.length === 0) {
    return (
      <div style={{ marginBottom: 20, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div className="label-eyebrow">Roles we're hiring for</div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
            No active hiring deadlines yet. Add a role with a deadline to track it here.
          </div>
        </div>
        <AddHiringDeadlineButton roles={roles} />
      </div>
    );
  }

  // Group candidates by role + stage for funnel display.
  const byRole = new Map<string, Candidate[]>();
  for (const c of candidates) {
    if (!c.role_id) continue;
    if (!byRole.has(c.role_id)) byRole.set(c.role_id, []);
    byRole.get(c.role_id)!.push(c);
  }

  const sorted = [...deadlineRoles].sort((a, b) => {
    // Urgent first, then by deadline proximity, then by priority.
    const aDays = daysUntil(a.hire_by_date);
    const bDays = daysUntil(b.hire_by_date);
    const aUrgent = a.urgency === "urgent" ? 0 : a.urgency === "normal" ? 1 : 2;
    const bUrgent = b.urgency === "urgent" ? 0 : b.urgency === "normal" ? 1 : 2;
    if (aUrgent !== bUrgent) return aUrgent - bUrgent;
    if (aDays != null && bDays != null) return aDays - bDays;
    if (aDays != null) return -1;
    if (bDays != null) return 1;
    return a.priority - b.priority;
  });

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <div className="label-eyebrow">Roles we're hiring for</div>
        <AddHiringDeadlineButton roles={roles} />
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 10,
        }}
      >
        {sorted.map((r) => {
          const list = byRole.get(r.id) ?? [];
          const hired = list.filter((c) => c.stage === "hired").length;
          const days = daysUntil(r.hire_by_date);
          const tone = deadlineTone(days, r.urgency);
          const headcountPct = Math.min(100, Math.round((hired / Math.max(1, r.target_headcount)) * 100));
          return (
            <Link
              key={r.id}
              href={`/pipeline?role=${r.slug}`}
              className="card card-interactive"
              style={{
                padding: 12,
                textDecoration: "none",
                color: "inherit",
                background: tone.bg,
                borderColor: tone.border,
                display: "block",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 8 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.3 }}>{r.title}</div>
                  <div style={{ fontSize: 11, color: tone.text, marginTop: 2, fontWeight: 600 }}>
                    {tone.label}
                    {days != null && (
                      <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                        {" "}· {days >= 0 ? `${days}d left` : `${-days}d overdue`}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                  {hired} / {r.target_headcount}
                </div>
              </div>

              <div
                style={{
                  marginTop: 8,
                  height: 4,
                  background: "rgba(255,255,255,0.05)",
                  borderRadius: 2,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${headcountPct}%`,
                    height: "100%",
                    background: tone.text,
                    transition: "width 200ms",
                  }}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${STAGE_FUNNEL.length}, 1fr)`,
                  gap: 4,
                  marginTop: 8,
                }}
              >
                {STAGE_FUNNEL.map((s) => {
                  const count = list.filter((c) => c.stage === s).length;
                  return (
                    <div
                      key={s}
                      title={`${STAGE_LABEL[s]}: ${count}`}
                      style={{
                        textAlign: "center",
                        fontSize: 10,
                        color: "var(--text-muted)",
                        padding: "3px 0",
                        background: count > 0 ? "rgba(255,255,255,0.05)" : "transparent",
                        borderRadius: 3,
                      }}
                    >
                      <div style={{ fontWeight: 600, color: count > 0 ? "var(--text)" : "var(--text-faint)" }}>
                        {count}
                      </div>
                      <div style={{ fontSize: 9, marginTop: 1 }}>{shortLabel(s)}</div>
                    </div>
                  );
                })}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function shortLabel(s: PipelineStage): string {
  return {
    applied: "App",
    interview_requested: "Req",
    interview_booked: "Book",
    interview_completed: "Done",
    test_project: "Test",
    decision_needed: "Decide",
    bench: "Bench",
    hired: "Hired",
    disqualified: "DQ",
  }[s];
}
