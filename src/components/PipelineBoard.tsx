"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  type DragEndEvent,
} from "@dnd-kit/core";
import { Star, Video, Search, X } from "lucide-react";
import type { Candidate, Role, PipelineStage } from "@/lib/types";
import { STAGE_LABEL } from "@/lib/types";
import CandidateDrawer from "./CandidateDrawer";
import DecisionButtons from "./DecisionButtons";
import LoomPlayer from "./LoomPlayer";

const MAIN_STAGES: PipelineStage[] = [
  "applied",
  "interview_requested",
  "interview_booked",
  "interview_completed",
  "test_project",
  "decision_needed",
  "hired",
  "bench",
  "disqualified",
];

// Visual accent per stage column.
type StageAccent = {
  /** Top→bottom subtle gradient tint. */
  tint?: string;
  /** Left border accent line. */
  rail?: string;
  /** Color used for the column header label & count chip. */
  text?: string;
  /** Class for count badge. */
  badgeClass?: string;
};

const STAGE_ACCENT: Record<PipelineStage, StageAccent> = {
  applied: {
    rail: "var(--border-strong)",
    text: "var(--text-muted)",
  },
  interview_requested: {
    tint: "linear-gradient(180deg, rgba(249,115,22,0.06), rgba(249,115,22,0))",
    rail: "var(--orange-border)",
    text: "var(--orange-text)",
    badgeClass: "chip-orange",
  },
  interview_booked: {
    tint: "linear-gradient(180deg, rgba(59,130,246,0.05), rgba(59,130,246,0))",
    rail: "var(--info-border)",
    text: "var(--info-text)",
    badgeClass: "chip-info",
  },
  interview_completed: {
    tint: "linear-gradient(180deg, rgba(251,146,60,0.10), rgba(251,146,60,0))",
    rail: "rgb(251 146 60)",
    text: "rgb(251 191 36)",
    badgeClass: "chip-warning",
  },
  test_project: {
    tint: "linear-gradient(180deg, rgba(168,85,247,0.06), rgba(168,85,247,0))",
    rail: "rgb(168 85 247)",
    text: "rgb(192 132 252)",
    badgeClass: "chip-info",
  },
  decision_needed: {
    tint: "linear-gradient(180deg, rgba(236,72,153,0.08), rgba(236,72,153,0))",
    rail: "rgb(236 72 153)",
    text: "rgb(244 114 182)",
    badgeClass: "chip-warning",
  },
  bench: {
    tint: "linear-gradient(180deg, rgba(148,163,184,0.05), rgba(148,163,184,0))",
    rail: "var(--border-strong)",
    text: "var(--text-muted)",
  },
  hired: {
    tint: "linear-gradient(180deg, rgba(34,197,94,0.07), rgba(34,197,94,0))",
    rail: "var(--success-border)",
    text: "var(--success-text)",
    badgeClass: "chip-success",
  },
  disqualified: {
    rail: "var(--danger-border)",
    text: "var(--danger-text)",
    badgeClass: "chip-danger",
  },
};

export default function PipelineBoard({
  roles,
  selectedRoleId,
  candidates,
}: {
  roles: Role[];
  selectedRoleId: string | null;
  candidates: Candidate[];
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const [local, setLocal] = useState(candidates);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loomFor, setLoomFor] = useState<{ url: string; name: string } | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => setLocal(candidates), [candidates]);

  const rolesById = new Map(roles.map((r) => [r.id, r]));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  async function onDragEnd(e: DragEndEvent) {
    const candidateId = e.active.id as string;
    const overId = e.over?.id as string | undefined;
    if (!overId) return;
    const stage = (overId.startsWith("col:") ? overId.slice(4) : overId) as PipelineStage;
    if (!MAIN_STAGES.includes(stage)) return;
    const moved = local.find((c) => c.id === candidateId);
    if (!moved || moved.stage === stage) return;

    setLocal((cur) => cur.map((c) => (c.id === candidateId ? { ...c, stage } : c)));
    await fetch(`/api/candidates/${candidateId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage }),
    });
    router.refresh();
  }

  function byStage(stage: PipelineStage) {
    const q = search.trim().toLowerCase();
    return local.filter((c) => {
      if (c.stage !== stage) return false;
      if (!q) return true;
      const hay = `${c.name} ${c.email ?? ""} ${c.location ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function setRole(slug: string) {
    const params = new URLSearchParams(sp);
    if (slug === "all") params.delete("role");
    else params.set("role", slug);
    const qs = params.toString();
    router.push(qs ? `/pipeline?${qs}` : "/pipeline");
  }

  const openCandidate = openId ? local.find((c) => c.id === openId) ?? null : null;

  return (
    <>
      <div
        style={{
          display: "flex",
          gap: 12,
          marginBottom: 16,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", flex: 1 }}>
          <span className="label-eyebrow" style={{ marginRight: 4 }}>Role</span>
          <RoleChip
            label="All"
            active={selectedRoleId === null}
            onClick={() => setRole("all")}
          />
          {roles.map((r) => (
            <RoleChip
              key={r.id}
              label={r.title}
              active={selectedRoleId === r.id}
              onClick={() => setRole(r.slug)}
            />
          ))}
        </div>
        <div style={{ position: "relative", minWidth: 240 }}>
          <Search
            size={14}
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-muted)",
              pointerEvents: "none",
            }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, location..."
            className="input"
            style={{ paddingLeft: 30, fontSize: 12, height: 30, width: "100%" }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              title="Clear"
              style={{
                position: "absolute",
                right: 6,
                top: "50%",
                transform: "translateY(-50%)",
                background: "transparent",
                border: "none",
                cursor: "pointer",
                color: "var(--text-muted)",
                padding: 2,
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <div
          style={{
            display: "grid",
            // Interview Completed column gets extra room because each card has
            // the inline decision UI (warning + 3 buttons) stacked underneath.
            gridTemplateColumns: MAIN_STAGES
              .map((s) => (s === "interview_completed" ? "minmax(230px, 1.4fr)" : "minmax(160px, 1fr)"))
              .join(" "),
            gap: 6,
          }}
        >
          {MAIN_STAGES.map((stage) => (
            <Column
              key={stage}
              stage={stage}
              candidates={byStage(stage)}
              rolesById={rolesById}
              onOpen={setOpenId}
              onPlayLoom={(url, name) => setLoomFor({ url, name })}
              onCandidateMoved={(id, next) =>
                setLocal((cur) => cur.map((c) => (c.id === id ? { ...c, stage: next } : c)))
              }
            />
          ))}
        </div>
      </DndContext>

      <CandidateDrawer
        candidate={openCandidate}
        role={openCandidate?.role_id ? rolesById.get(openCandidate.role_id) ?? null : null}
        onClose={() => setOpenId(null)}
      />

      <LoomPlayer
        url={loomFor?.url ?? null}
        title={loomFor?.name}
        open={loomFor !== null}
        onClose={() => setLoomFor(null)}
      />
    </>
  );
}

function RoleChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="btn"
      style={{
        background: active ? "var(--text)" : "var(--surface-2)",
        color: active ? "var(--bg)" : "var(--text)",
        borderColor: active ? "var(--text)" : "var(--border)",
        fontWeight: active ? 600 : 500,
      }}
    >
      {label}
    </button>
  );
}

function Column({
  stage,
  candidates,
  rolesById,
  onOpen,
  onPlayLoom,
  onCandidateMoved,
}: {
  stage: PipelineStage;
  candidates: Candidate[];
  rolesById: Map<string, Role>;
  onOpen: (id: string) => void;
  onPlayLoom: (url: string, name: string) => void;
  onCandidateMoved: (id: string, next: PipelineStage) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${stage}` });
  const accent = STAGE_ACCENT[stage];
  return (
    <div
      ref={setNodeRef}
      className="card"
      style={{
        background: accent.tint
          ? `${accent.tint}, var(--surface)`
          : "var(--surface)",
        borderColor: isOver ? "var(--accent)" : "var(--border)",
        padding: 12,
        minHeight: 480,
        position: "relative",
        transition: "border-color 160ms var(--ease-out), background 160ms var(--ease-out)",
      }}
    >
      {/* Sticky header — stays pinned to viewport while the column scrolls past */}
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 5,
          marginInline: -12,
          marginTop: -12,
          paddingInline: 12,
          paddingTop: 14,
          paddingBottom: 12,
          marginBottom: 12,
          background: accent.tint
            ? `${accent.tint}, var(--surface)`
            : "var(--surface)",
          borderTopLeftRadius: 10,
          borderTopRightRadius: 10,
          borderBottom: `2px solid ${accent.rail ?? "var(--border)"}`,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          backdropFilter: "blur(6px)",
        }}
      >
        <div
          style={{
            fontSize: 14,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
            color: accent.text ?? "var(--text)",
          }}
        >
          {STAGE_LABEL[stage]}
        </div>
        <span
          className={`chip ${accent.badgeClass ?? ""}`}
          style={{ fontSize: 12, fontWeight: 700 }}
        >
          {candidates.length}
        </span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {candidates.map((c) => (
          <Card
            key={c.id}
            candidate={c}
            role={c.role_id ? rolesById.get(c.role_id) : null}
            onOpen={() => onOpen(c.id)}
            onPlayLoom={onPlayLoom}
            onMoved={(next) => onCandidateMoved(c.id, next)}
          />
        ))}
        {candidates.length === 0 && (
          <div
            style={{
              padding: 20,
              border: "1px dashed var(--border)",
              borderRadius: 10,
              color: "var(--text-faint)",
              fontSize: 11,
              textAlign: "center",
              transition: "border-color 160ms var(--ease-out)",
              borderColor: isOver ? "var(--accent)" : "var(--border)",
            }}
          >
            Drop here
          </div>
        )}
      </div>
    </div>
  );
}

function Card({
  candidate,
  role,
  onOpen,
  onPlayLoom,
  onMoved,
}: {
  candidate: Candidate;
  role: Role | null | undefined;
  onOpen: () => void;
  onPlayLoom: (url: string, name: string) => void;
  onMoved: (next: PipelineStage) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: candidate.id,
  });

  const style: React.CSSProperties = {
    transform: transform
      ? `translate3d(${transform.x}px, ${transform.y}px, 0) ${isDragging ? "scale(1.02)" : ""}`
      : undefined,
    opacity: isDragging ? 0.85 : 1,
    background: candidate.is_pinned ? "rgba(251, 191, 36, 0.06)" : "var(--surface-2)",
    border: `1px solid ${candidate.is_pinned ? "var(--warning-border)" : "var(--border)"}`,
    borderRadius: 10,
    padding: 12,
    cursor: isDragging ? "grabbing" : "grab",
    fontSize: 12,
    touchAction: "none",
    transition: isDragging
      ? "none"
      : "background 140ms var(--ease-out), border-color 140ms var(--ease-out), box-shadow 140ms var(--ease-out)",
    boxShadow: isDragging
      ? "0 18px 36px rgba(0,0,0,0.5), 0 0 0 1px var(--border-strong)"
      : "0 1px 0 rgba(255,255,255,0.02)",
  };

  const days = Math.floor(
    (Date.now() - new Date(candidate.applied_at).getTime()) / (60 * 60 * 24 * 1000),
  );

  function handleClick(e: React.MouseEvent) {
    if (isDragging) return;
    e.stopPropagation();
    onOpen();
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={handleClick}
      onMouseEnter={(e) => {
        if (isDragging) return;
        e.currentTarget.style.borderColor = candidate.is_pinned
          ? "var(--accent)"
          : "var(--border-strong)";
      }}
      onMouseLeave={(e) => {
        if (isDragging) return;
        e.currentTarget.style.borderColor = candidate.is_pinned
          ? "var(--warning-border)"
          : "var(--border)";
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 6 }}>
        <div style={{ fontWeight: 500, fontSize: 13, letterSpacing: "-0.01em" }}>
          {candidate.name}
        </div>
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <ScoreBadge score={candidate.overall_score} hasInterview={candidate.interview_score != null} />
          {candidate.is_pinned && <Star size={13} fill="var(--accent)" color="var(--accent)" />}
        </div>
      </div>
      {role?.title && (
        <div style={{ color: "var(--text-muted)", marginTop: 4, fontSize: 11 }}>
          {role.title}
        </div>
      )}
      <div
        style={{
          display: "flex",
          gap: 6,
          marginTop: 8,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        {candidate.loom_url && (
          <button
            type="button"
            title="Play Loom"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onPlayLoom(candidate.loom_url!, candidate.name);
            }}
            style={{
              background: "transparent",
              border: "none",
              padding: 2,
              cursor: "pointer",
              color: "var(--accent)",
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            <Video size={12} />
          </button>
        )}
        <span style={{ fontSize: 10, color: "var(--text-faint)" }}>{days}d</span>
        <span className="chip" style={{ fontSize: 10, padding: "1px 7px" }}>
          {candidate.source}
        </span>
      </div>
      {candidate.stage === "interview_completed" && (
        <DecisionButtons
          candidateId={candidate.id}
          candidateEmail={candidate.email}
          size="compact"
          onMoved={onMoved}
        />
      )}
    </div>
  );
}

function ScoreBadge({ score, hasInterview }: { score: number | null; hasInterview: boolean }) {
  if (score == null) return null;
  // Color by tier: 8+ green, 6-7.9 amber, <6 red. Interview-grounded scores
  // get a thicker border so you can tell them apart from app-only scores.
  let bg = "var(--neutral)", fg = "white", border = "transparent";
  if (score >= 8) { bg = "rgb(22 163 74)"; fg = "white"; }
  else if (score >= 6) { bg = "rgb(202 138 4)"; fg = "white"; }
  else { bg = "rgb(220 38 38)"; fg = "white"; }
  if (hasInterview) border = "rgba(255,255,255,0.5)";
  return (
    <span
      title={hasInterview ? "Application + interview score" : "Application-only score (no interview yet)"}
      style={{
        background: bg,
        color: fg,
        borderRadius: 4,
        fontSize: 10,
        fontWeight: 700,
        padding: "1px 5px",
        lineHeight: 1.3,
        border: `1px solid ${border}`,
      }}
    >
      {score.toFixed(1)}
    </span>
  );
}
