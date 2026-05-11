"use client";
import { useMemo, useState } from "react";
import type { Candidate, Role } from "@/lib/types";

interface Props {
  candidates: Candidate[];
  roles: Role[];
  // Optional: limit aggregation to a single role (when the inbox role filter is set).
  // Hover-tooltip role split shows the per-role breakdown for the *unfiltered*
  // dataset slice; we keep it simple and always aggregate over `candidates`.
  activeBucket: string | null;
  onSelectBucket: (bucket: string | null) => void;
}

interface BucketAgg {
  bucket: string;
  count: number;
  byRole: { roleId: string | null; roleTitle: string; count: number }[];
}

// Distinct, accessible donut palette — high contrast against the dark bg, hue
// rotation keeps adjacent slices visually separable.
const PALETTE = [
  "rgb(96 165 250)",   // blue-400
  "rgb(250 204 21)",   // yellow-400
  "rgb(74 222 128)",   // green-400
  "rgb(248 113 113)",  // red-400
  "rgb(192 132 252)",  // purple-400
  "rgb(45 212 191)",   // teal-400
  "rgb(251 146 60)",   // orange-400
  "rgb(244 114 182)",  // pink-400
  "rgb(163 230 53)",   // lime-400
  "rgb(125 211 252)",  // sky-300
];

const MUTED = "rgb(82 82 91)";

function aggregate(candidates: Candidate[], roles: Role[]): BucketAgg[] {
  const roleTitle = new Map<string, string>();
  for (const r of roles) roleTitle.set(r.id, r.title);

  const map = new Map<string, BucketAgg>();
  for (const c of candidates) {
    const bucket = (c.referral_source_bucket ?? "(not provided)").trim() || "(not provided)";
    let agg = map.get(bucket);
    if (!agg) {
      agg = { bucket, count: 0, byRole: [] };
      map.set(bucket, agg);
    }
    agg.count++;
    const title = c.role_id ? roleTitle.get(c.role_id) ?? "Unknown role" : "Unassigned";
    const roleAgg = agg.byRole.find((r) => r.roleId === c.role_id);
    if (roleAgg) roleAgg.count++;
    else agg.byRole.push({ roleId: c.role_id, roleTitle: title, count: 1 });
  }

  // Sort buckets by count desc, with "(not provided)" / "(uncategorized)"
  // pinned to the bottom regardless of size — they're noise, not signal.
  const arr = Array.from(map.values());
  arr.sort((a, b) => {
    const aSpecial = a.bucket.startsWith("(");
    const bSpecial = b.bucket.startsWith("(");
    if (aSpecial !== bSpecial) return aSpecial ? 1 : -1;
    return b.count - a.count;
  });
  for (const a of arr) a.byRole.sort((x, y) => y.count - x.count);
  return arr;
}

function donutSegments(buckets: BucketAgg[], total: number) {
  // Build SVG arc path data for each slice.
  const cx = 110;
  const cy = 110;
  const rOuter = 100;
  const rInner = 66;
  let cursor = -Math.PI / 2; // start at 12 o'clock
  return buckets.map((b, i) => {
    const fraction = total > 0 ? b.count / total : 0;
    const angle = fraction * Math.PI * 2;
    const a0 = cursor;
    const a1 = cursor + angle;
    cursor = a1;
    const largeArc = angle > Math.PI ? 1 : 0;

    const x0o = cx + rOuter * Math.cos(a0);
    const y0o = cy + rOuter * Math.sin(a0);
    const x1o = cx + rOuter * Math.cos(a1);
    const y1o = cy + rOuter * Math.sin(a1);
    const x0i = cx + rInner * Math.cos(a0);
    const y0i = cy + rInner * Math.sin(a0);
    const x1i = cx + rInner * Math.cos(a1);
    const y1i = cy + rInner * Math.sin(a1);

    const path =
      `M ${x0o} ${y0o} ` +
      `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x1o} ${y1o} ` +
      `L ${x1i} ${y1i} ` +
      `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x0i} ${y0i} ` +
      `Z`;

    const color = b.bucket.startsWith("(") ? MUTED : PALETTE[i % PALETTE.length];
    return { bucket: b.bucket, path, color, count: b.count, fraction };
  });
}

export default function SourcesDonut({
  candidates,
  roles,
  activeBucket,
  onSelectBucket,
}: Props) {
  const [hoverBucket, setHoverBucket] = useState<string | null>(null);

  const buckets = useMemo(() => aggregate(candidates, roles), [candidates, roles]);
  const total = buckets.reduce((a, b) => a + b.count, 0);
  const segments = useMemo(() => donutSegments(buckets, total), [buckets, total]);

  const focused = hoverBucket ?? activeBucket;
  const focusedAgg = focused ? buckets.find((b) => b.bucket === focused) : null;

  const centerLabel = focusedAgg ? focusedAgg.bucket.toUpperCase() : "TOTAL APPLICANTS";
  const centerCount = focusedAgg ? focusedAgg.count : total;
  const centerPct = focusedAgg && total > 0 ? `${Math.round((focusedAgg.count / total) * 1000) / 10}%` : null;

  return (
    <div
      className="card"
      style={{
        padding: 18,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        minHeight: 240,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, letterSpacing: "-0.01em" }}>Sources</div>
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
            Where candidates heard about the job · click to filter
          </div>
        </div>
        {activeBucket && (
          <button
            type="button"
            onClick={() => onSelectBucket(null)}
            style={{
              fontSize: 11,
              color: "var(--accent)",
              background: "transparent",
              border: "none",
              cursor: "pointer",
              padding: "2px 6px",
            }}
          >
            Clear
          </button>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 18, marginTop: 4 }}>
        <div style={{ position: "relative", flexShrink: 0 }}>
          <svg width={220} height={220} viewBox="0 0 220 220">
            {total === 0 ? (
              <circle cx={110} cy={110} r={83} fill="none" stroke={MUTED} strokeWidth={34} opacity={0.25} />
            ) : (
              segments.map((s) => {
                const isFocused = focused === s.bucket;
                const isDimmed = focused !== null && !isFocused;
                return (
                  <path
                    key={s.bucket}
                    d={s.path}
                    fill={s.color}
                    opacity={isDimmed ? 0.28 : 1}
                    stroke="var(--bg)"
                    strokeWidth={isFocused ? 3 : 1.5}
                    style={{ cursor: "pointer", transition: "opacity 120ms" }}
                    onMouseEnter={() => setHoverBucket(s.bucket)}
                    onMouseLeave={() => setHoverBucket(null)}
                    onClick={() =>
                      onSelectBucket(activeBucket === s.bucket ? null : s.bucket)
                    }
                  />
                );
              })
            )}
          </svg>
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              textAlign: "center",
              padding: 28,
            }}
          >
            <div
              style={{
                fontSize: 9,
                letterSpacing: "0.08em",
                color: "var(--text-muted)",
                fontWeight: 600,
                textTransform: "uppercase",
                lineHeight: 1.2,
                maxWidth: 110,
              }}
            >
              {centerLabel}
            </div>
            <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4, letterSpacing: "-0.02em" }}>
              {centerCount}
            </div>
            {centerPct && (
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{centerPct}</div>
            )}
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          {buckets.length === 0 && (
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
              No applicants yet. New submissions will populate this chart automatically.
            </div>
          )}
          {buckets.map((b, i) => {
            const color = b.bucket.startsWith("(") ? MUTED : PALETTE[i % PALETTE.length];
            const isFocused = focused === b.bucket;
            const isDimmed = focused !== null && !isFocused;
            const pct = total > 0 ? Math.round((b.count / total) * 100) : 0;
            return (
              <button
                key={b.bucket}
                type="button"
                onMouseEnter={() => setHoverBucket(b.bucket)}
                onMouseLeave={() => setHoverBucket(null)}
                onClick={() =>
                  onSelectBucket(activeBucket === b.bucket ? null : b.bucket)
                }
                style={{
                  display: "grid",
                  gridTemplateColumns: "10px 1fr auto auto",
                  alignItems: "center",
                  gap: 8,
                  padding: "4px 6px",
                  borderRadius: 6,
                  background: isFocused
                    ? "rgba(255,255,255,0.04)"
                    : activeBucket === b.bucket
                    ? "rgba(255,255,255,0.025)"
                    : "transparent",
                  opacity: isDimmed ? 0.45 : 1,
                  border: "none",
                  cursor: "pointer",
                  textAlign: "left",
                  fontSize: 12,
                  color: "var(--text)",
                  transition: "opacity 120ms, background 120ms",
                }}
              >
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    background: color,
                    display: "inline-block",
                  }}
                />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {b.bucket}
                </span>
                <span style={{ color: "var(--text-muted)", fontSize: 11, fontVariantNumeric: "tabular-nums" }}>
                  {pct}%
                </span>
                <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums", minWidth: 24, textAlign: "right" }}>
                  {b.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Per-role split for the focused bucket */}
      {focusedAgg && focusedAgg.byRole.length > 0 && (
        <div
          style={{
            marginTop: 8,
            paddingTop: 8,
            borderTop: "1px solid var(--border)",
            display: "flex",
            flexWrap: "wrap",
            gap: "6px 12px",
            fontSize: 11,
            color: "var(--text-muted)",
          }}
        >
          <span className="label-eyebrow" style={{ fontSize: 10 }}>By role</span>
          {focusedAgg.byRole.map((r) => (
            <span key={r.roleId ?? "none"}>
              <span style={{ color: "var(--text)", fontWeight: 600 }}>{r.roleTitle}</span>{" "}
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{r.count}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
