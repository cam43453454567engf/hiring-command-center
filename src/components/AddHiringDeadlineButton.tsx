"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import type { Role, RoleUrgency } from "@/lib/types";

/**
 * Quick-add button for the inbox urgency header. Lets the user pick an
 * existing role and attach a hire-by date + urgency without going to /roles.
 * Sets the role's hire_by_date so it shows up in RoleUrgencyHeader.
 */
export default function AddHiringDeadlineButton({ roles }: { roles: Role[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setMounted(true), []);

  // Default: roles that don't yet have a deadline (the ones the user is
  // most likely to be adding to the urgency header).
  const candidates = roles.filter((r) => !r.hire_by_date);
  const allRoles = roles;

  const [roleId, setRoleId] = useState(candidates[0]?.id ?? roles[0]?.id ?? "");
  const [hireBy, setHireBy] = useState(defaultDate());
  const [headcount, setHeadcount] = useState(1);
  const [urgency, setUrgency] = useState<RoleUrgency>("urgent");

  function defaultDate(): string {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  }

  async function submit() {
    if (!roleId) {
      setError("Pick a role");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/roles/${roleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hire_by_date: hireBy,
          target_headcount: headcount,
          urgency,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "save failed");
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="btn"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          fontSize: 12,
          padding: "5px 10px",
        }}
      >
        <Plus size={13} /> Add role we're hiring for
      </button>
    );
  }

  if (!mounted) return null;

  return createPortal(
    <div
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) setOpen(false);
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        zIndex: 100,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "60px 20px",
      }}
    >
      <div
        className="card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 440, width: "100%", padding: 22, position: "relative" }}
      >
        <button
          onClick={() => setOpen(false)}
          style={{
            position: "absolute",
            top: 12,
            right: 12,
            background: "none",
            border: "none",
            cursor: "pointer",
            color: "var(--text-muted)",
          }}
        >
          <X size={18} />
        </button>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Add role we're hiring for</h2>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
          Sets a deadline + urgency on an existing role. It will show up at the top of the inbox until you remove the deadline.
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
          <div>
            <div className="label-eyebrow" style={{ marginBottom: 4 }}>Role</div>
            <select
              className="input"
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
              style={{ width: "100%" }}
            >
              {candidates.length > 0 && (
                <optgroup label="Without deadline">
                  {candidates.map((r) => (
                    <option key={r.id} value={r.id}>{r.title}</option>
                  ))}
                </optgroup>
              )}
              {allRoles.filter((r) => r.hire_by_date).length > 0 && (
                <optgroup label="Already on the list">
                  {allRoles.filter((r) => r.hire_by_date).map((r) => (
                    <option key={r.id} value={r.id}>{r.title} (current: {r.hire_by_date?.slice(0, 10)})</option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <div>
              <div className="label-eyebrow" style={{ marginBottom: 4 }}>Hire by</div>
              <input
                className="input"
                type="date"
                value={hireBy}
                onChange={(e) => setHireBy(e.target.value)}
              />
            </div>
            <div>
              <div className="label-eyebrow" style={{ marginBottom: 4 }}>Headcount</div>
              <input
                className="input"
                type="number"
                min={1}
                value={headcount}
                onChange={(e) => setHeadcount(Math.max(1, parseInt(e.target.value || "1", 10)))}
              />
            </div>
            <div>
              <div className="label-eyebrow" style={{ marginBottom: 4 }}>Urgency</div>
              <select
                className="input"
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as RoleUrgency)}
              >
                <option value="urgent">Urgent</option>
                <option value="normal">Normal</option>
                <option value="back-burner">Back-burner</option>
              </select>
            </div>
          </div>
          {error && <div style={{ color: "var(--danger-text)", fontSize: 12 }}>{error}</div>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
            <button className="btn" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
            <button
              className="btn btn-primary"
              onClick={submit}
              disabled={busy || !roleId}
            >
              {busy ? "Saving..." : "Add to hiring list"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
