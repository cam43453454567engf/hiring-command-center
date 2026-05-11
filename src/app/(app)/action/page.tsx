import Link from "next/link";
import { Mail, AlertTriangle, Clock, ExternalLink, UserPlus } from "lucide-react";
import { getActionNeeded } from "@/lib/queries/actionNeeded";
import { STAGE_LABEL } from "@/lib/types";
import ReplyBox from "@/components/ReplyBox";
import DecisionButtons from "@/components/DecisionButtons";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const d = Math.floor(hr / 24);
  return `${d}d ago`;
}

export default async function ActionNeededPage() {
  const { awaitingReply, decisionNeeded, unreviewedApplicants, staleApplicants } = await getActionNeeded();
  // Stale is a subset of unreviewed — don't double-count.
  const total = awaitingReply.length + decisionNeeded.length + unreviewedApplicants.length;

  return (
    <div className="fade-in">
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0, letterSpacing: "-0.02em" }}>
          Action Needed
        </h1>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
          {total === 0
            ? "Nothing needs your attention right now."
            : `${total} item${total === 1 ? "" : "s"} waiting on you.`}
        </div>
      </div>

      <Section
        icon={<Mail size={15} color="rgb(248 113 113)" />}
        title="Awaiting your reply"
        empty="No unanswered emails."
        count={awaitingReply.length}
      >
        {awaitingReply.map((item) => (
          <div
            key={item.candidate.id}
            className="card"
            style={{ padding: 14 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 600 }}>{item.candidate.name}</span>
                  {item.role && (
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{item.role.title}</span>
                  )}
                  <span
                    style={{
                      fontSize: 10,
                      color: "rgb(248 113 113)",
                      background: "rgba(220,38,38,0.10)",
                      border: "1px solid rgba(220,38,38,0.30)",
                      padding: "1px 6px",
                      borderRadius: 4,
                      fontWeight: 600,
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                    }}
                  >
                    {relativeTime(item.latestEmailAt)}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 13,
                    color: "var(--text-muted)",
                    marginTop: 8,
                    lineHeight: 1.55,
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                    maxHeight: 400,
                    overflowY: "auto",
                    paddingRight: 4,
                  }}
                >
                  {item.snippet}
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", flexShrink: 0 }}>
                <Link
                  href={`/inbox?candidate=${item.candidate.id}`}
                  className="btn btn-ghost"
                  style={{ fontSize: 11, padding: "4px 8px", display: "inline-flex", alignItems: "center", gap: 4 }}
                  title="Open candidate profile"
                >
                  Profile <ExternalLink size={11} />
                </Link>
              </div>
            </div>
            <div style={{ marginTop: 8 }}>
              <ReplyBox candidateId={item.candidate.id} candidateName={item.candidate.name} />
            </div>
          </div>
        ))}
      </Section>

      <Section
        icon={<AlertTriangle size={15} color="rgb(251 191 36)" />}
        title="Decision needed"
        empty="No interviews waiting on a decision."
        count={decisionNeeded.length}
      >
        {decisionNeeded.map(({ candidate, role }) => (
          <div
            key={candidate.id}
            className="card"
            style={{ padding: 14 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 600 }}>{candidate.name}</span>
                  {role && (
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{role.title}</span>
                  )}
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    · {STAGE_LABEL[candidate.stage]}
                  </span>
                  {candidate.interview_at && (
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      · interviewed {relativeTime(candidate.interview_at)}
                    </span>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
                <Link
                  href={`/inbox?candidate=${candidate.id}`}
                  className="btn btn-ghost"
                  style={{ fontSize: 11, padding: "4px 8px", display: "inline-flex", alignItems: "center", gap: 4 }}
                >
                  Profile <ExternalLink size={11} />
                </Link>
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <DecisionButtons
                candidateId={candidate.id}
                candidateEmail={candidate.email}
                size="full"
              />
            </div>
          </div>
        ))}
      </Section>

      <Section
        icon={<UserPlus size={15} color="rgb(74 222 128)" />}
        title="Unreviewed applicants"
        empty="Inbox zero — every applicant reviewed."
        count={unreviewedApplicants.length}
      >
        {unreviewedApplicants.map(({ candidate, role }) => {
          const score = candidate.overall_score;
          const badgeBg =
            score == null ? "var(--surface-2)" :
            score >= 8 ? "rgb(22 163 74)" :
            score >= 6 ? "rgb(202 138 4)" :
            "rgb(220 38 38)";
          return (
            <Link
              key={candidate.id}
              href={`/inbox?candidate=${candidate.id}`}
              className="card card-interactive"
              style={{ display: "flex", padding: 14, textDecoration: "none", color: "inherit", alignItems: "center", justifyContent: "space-between", gap: 12 }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
                {score != null && (
                  <span
                    title={candidate.application_score_summary ?? undefined}
                    style={{
                      background: badgeBg,
                      color: "white",
                      borderRadius: 4,
                      fontSize: 11,
                      fontWeight: 700,
                      padding: "2px 7px",
                      lineHeight: 1.3,
                      minWidth: 32,
                      textAlign: "center",
                      flexShrink: 0,
                    }}
                  >
                    {score.toFixed(1)}
                  </span>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 600 }}>{candidate.name}</span>
                    {role && (
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{role.title}</span>
                    )}
                    <span
                      style={{
                        fontSize: 10,
                        color: "rgb(74 222 128)",
                        background: "rgba(34,197,94,0.10)",
                        border: "1px solid rgba(34,197,94,0.30)",
                        padding: "1px 6px",
                        borderRadius: 4,
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                      }}
                    >
                      NEW
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                    Applied {relativeTime(candidate.applied_at)}
                    {candidate.location ? ` · ${candidate.location}` : ""}
                  </div>
                </div>
              </div>
              <ExternalLink size={12} color="var(--text-muted)" />
            </Link>
          );
        })}
      </Section>

      <Section
        icon={<Clock size={15} color="var(--text-muted)" />}
        title="Stale applicants (no review for 7+ d)"
        empty="No stale applicants."
        count={staleApplicants.length}
      >
        {staleApplicants.map(({ candidate, role }) => (
          <Link
            key={candidate.id}
            href={`/inbox?candidate=${candidate.id}`}
            className="card card-interactive"
            style={{ display: "flex", padding: 14, textDecoration: "none", color: "inherit", alignItems: "center", justifyContent: "space-between", gap: 12 }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontWeight: 600 }}>{candidate.name}</span>
                {role && (
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{role.title}</span>
                )}
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                Applied {relativeTime(candidate.applied_at)}
              </div>
            </div>
            <ExternalLink size={12} color="var(--text-muted)" />
          </Link>
        ))}
      </Section>
    </div>
  );
}

function Section({
  icon,
  title,
  empty,
  count,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  empty: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 28 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          marginBottom: 10,
          paddingBottom: 6,
          borderBottom: "1px solid var(--border)",
        }}
      >
        {icon}
        <span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>
        <span
          style={{
            fontSize: 11,
            color: "var(--text-muted)",
            background: "var(--surface-2)",
            padding: "1px 6px",
            borderRadius: 10,
          }}
        >
          {count}
        </span>
      </div>
      {count === 0 ? (
        <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "8px 0" }}>{empty}</div>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>{children}</div>
      )}
    </div>
  );
}
