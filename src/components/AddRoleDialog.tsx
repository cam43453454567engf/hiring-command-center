"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Plus, X, Pencil } from "lucide-react";
import type { Role, RoleResource, RoleUrgency } from "@/lib/types";

interface Props {
  /** When provided, dialog runs in edit mode and PATCHes /api/roles/:id. */
  role?: Role;
  /** Render style of the trigger button. */
  variant?: "primary" | "icon";
}

export default function AddRoleDialog({ role, variant = "primary" }: Props = {}) {
  const router = useRouter();
  const editing = !!role;
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setMounted(true), []);

  const [title, setTitle] = useState(role?.title ?? "");
  const [hireBy, setHireBy] = useState(role?.hire_by_date?.slice(0, 10) ?? "");
  const [target, setTarget] = useState(role?.target_headcount ?? 1);
  const [urgency, setUrgency] = useState<RoleUrgency>(role?.urgency ?? "normal");
  const [applyUrl, setApplyUrl] = useState(role?.apply_url ?? "");
  const [roleDescUrl, setRoleDescUrl] = useState(role?.role_description_url ?? "");
  const [contractorUrl, setContractorUrl] = useState(role?.contractor_agreement_url ?? "");
  const [onboardingUrl, setOnboardingUrl] = useState(role?.onboarding_guide_url ?? "");
  const [bootcampUrl, setBootcampUrl] = useState(role?.bootcamp_url ?? "");
  const [frameworkUrl, setFrameworkUrl] = useState(role?.interview_framework_url ?? "");
  const [compensation, setCompensation] = useState(role?.compensation ?? "");
  const [employmentType, setEmploymentType] = useState(role?.employment_type ?? "Full Time");
  const [roleLocation, setRoleLocation] = useState(role?.role_location ?? "Remote");
  const [extra, setExtra] = useState<RoleResource[]>(role?.additional_resources ?? []);
  const [tpSubject, setTpSubject] = useState(role?.test_project_email_subject ?? "Test project: {{role}}");
  const [tpBody, setTpBody] = useState(role?.test_project_email_body ?? "");

  function reset() {
    if (editing && role) {
      setTitle(role.title);
      setHireBy(role.hire_by_date?.slice(0, 10) ?? "");
      setTarget(role.target_headcount);
      setUrgency(role.urgency);
      setApplyUrl(role.apply_url ?? "");
      setRoleDescUrl(role.role_description_url ?? "");
      setContractorUrl(role.contractor_agreement_url ?? "");
      setOnboardingUrl(role.onboarding_guide_url ?? "");
      setBootcampUrl(role.bootcamp_url ?? "");
      setFrameworkUrl(role.interview_framework_url ?? "");
      setCompensation(role.compensation ?? "");
      setEmploymentType(role.employment_type ?? "Full Time");
      setRoleLocation(role.role_location ?? "Remote");
      setExtra(role.additional_resources ?? []);
      setTpSubject(role.test_project_email_subject ?? "Test project: {{role}}");
      setTpBody(role.test_project_email_body ?? "");
    } else {
      setTitle(""); setHireBy(""); setTarget(1); setUrgency("normal");
      setApplyUrl(""); setRoleDescUrl(""); setContractorUrl("");
      setOnboardingUrl(""); setBootcampUrl(""); setFrameworkUrl(""); setExtra([]);
      setCompensation(""); setEmploymentType("Full Time"); setRoleLocation("Remote");
      setTpSubject("Test project: {{role}}"); setTpBody("");
    }
    setError(null);
  }

  async function submit() {
    if (!title.trim()) { setError("Title required"); return; }
    setBusy(true); setError(null);
    try {
      const url = editing && role ? `/api/roles/${role.id}` : "/api/roles";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          hire_by_date: hireBy || null,
          target_headcount: target,
          urgency,
          apply_url: applyUrl || null,
          role_description_url: roleDescUrl || null,
          contractor_agreement_url: contractorUrl || null,
          onboarding_guide_url: onboardingUrl || null,
          bootcamp_url: bootcampUrl || null,
          interview_framework_url: frameworkUrl || null,
          compensation: compensation || null,
          employment_type: employmentType || null,
          role_location: roleLocation || null,
          additional_resources: extra.filter((r) => r.url && r.label),
          test_project_email_subject: tpSubject || null,
          test_project_email_body: tpBody || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `${method.toLowerCase()} failed`);
      if (!editing) reset();
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    if (variant === "icon") {
      return (
        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen(true);
          }}
          aria-label="Edit role"
          title="Edit role"
          style={{
            background: "transparent",
            border: "none",
            cursor: "pointer",
            color: "var(--text-muted)",
            padding: 6,
            display: "inline-flex",
            alignItems: "center",
          }}
        >
          <Pencil size={14} />
        </button>
      );
    }
    return (
      <button
        className="btn"
        onClick={() => setOpen(true)}
        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
      >
        {editing ? <><Pencil size={13} /> Edit role</> : <><Plus size={14} /> Add role</>}
      </button>
    );
  }

  if (!mounted) return null;

  return createPortal(
    <div
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)",
        zIndex: 100, display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "60px 20px", overflowY: "auto",
      }}
      onClick={(e) => {
        // Stop bubbling so we never trigger any parent <Link>/onClick (e.g. the
        // /roles row this dialog is rendered inside in icon-variant mode).
        e.stopPropagation();
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        className="card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 600, width: "100%", padding: 24, position: "relative" }}
      >
        <button
          onClick={() => setOpen(false)}
          style={{
            position: "absolute", top: 12, right: 12, background: "none",
            border: "none", cursor: "pointer", color: "var(--text-muted)",
          }}
        >
          <X size={18} />
        </button>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
          {editing ? `Edit role — ${role?.title}` : "Add hiring role"}
        </h2>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
          Define what we're hiring for + the resources the team needs to onboard them.
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
          <Field label="Role title *">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="AI Implementation Specialist" />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Field label="Hire by">
              <input className="input" type="date" value={hireBy} onChange={(e) => setHireBy(e.target.value)} />
            </Field>
            <Field label="Headcount">
              <input className="input" type="number" min={1} value={target} onChange={(e) => setTarget(Math.max(1, parseInt(e.target.value || "1", 10)))} />
            </Field>
            <Field label="Urgency">
              <select className="input" value={urgency} onChange={(e) => setUrgency(e.target.value as RoleUrgency)}>
                <option value="urgent">Urgent</option>
                <option value="normal">Normal</option>
                <option value="back-burner">Back-burner</option>
              </select>
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10 }}>
            <Field label="Compensation">
              <input
                className="input"
                value={compensation}
                onChange={(e) => setCompensation(e.target.value)}
                placeholder="$5,000 to $20,000 / mo"
              />
            </Field>
            <Field label="Employment">
              <input
                className="input"
                value={employmentType}
                onChange={(e) => setEmploymentType(e.target.value)}
                placeholder="Full Time"
              />
            </Field>
            <Field label="Location">
              <input
                className="input"
                value={roleLocation}
                onChange={(e) => setRoleLocation(e.target.value)}
                placeholder="Remote"
              />
            </Field>
          </div>

          <Section>Resources</Section>
          <Field label="Application form URL">
            <input className="input" value={applyUrl} onChange={(e) => setApplyUrl(e.target.value)} placeholder="https://form.typeform.com/..." />
          </Field>
          <Field label="Role description doc">
            <input className="input" value={roleDescUrl} onChange={(e) => setRoleDescUrl(e.target.value)} placeholder="Responsibilities + pay structure" />
          </Field>
          <Field label="Contractor agreement">
            <input className="input" value={contractorUrl} onChange={(e) => setContractorUrl(e.target.value)} />
          </Field>
          <Field label="Onboarding guide">
            <input className="input" value={onboardingUrl} onChange={(e) => setOnboardingUrl(e.target.value)} />
          </Field>
          <Field label="Bootcamp / ramp-up training">
            <input className="input" value={bootcampUrl} onChange={(e) => setBootcampUrl(e.target.value)} />
          </Field>
          <Field label="Interview framework">
            <input
              className="input"
              value={frameworkUrl}
              onChange={(e) => setFrameworkUrl(e.target.value)}
              placeholder="https://docs.google.com/... — opens from candidate drawer during the call"
            />
          </Field>

          <div>
            <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>
              Additional resources
            </div>
            {extra.map((r, i) => (
              <div key={i} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                <input
                  className="input"
                  style={{ flex: "0 0 38%" }}
                  placeholder="Label"
                  value={r.label}
                  onChange={(e) => setExtra((x) => x.map((it, j) => j === i ? { ...it, label: e.target.value } : it))}
                />
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="https://"
                  value={r.url}
                  onChange={(e) => setExtra((x) => x.map((it, j) => j === i ? { ...it, url: e.target.value } : it))}
                />
                <button
                  type="button"
                  className="btn"
                  style={{ padding: "0 10px" }}
                  onClick={() => setExtra((x) => x.filter((_, j) => j !== i))}
                  aria-label="Remove resource"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn"
              onClick={() => setExtra((x) => [...x, { label: "", url: "" }])}
              style={{ fontSize: 12 }}
            >
              + Add resource
            </button>
          </div>

          <Section>Test project email template</Section>
          <Field label="Subject (use {{first_name}} / {{role}} for variables)">
            <input className="input" value={tpSubject} onChange={(e) => setTpSubject(e.target.value)} />
          </Field>
          <Field label="Body">
            <textarea
              className="input"
              rows={8}
              value={tpBody}
              onChange={(e) => setTpBody(e.target.value)}
              placeholder={`Hi {{first_name}},\n\nThanks for applying to be our {{role}}. Here's the test project...`}
              style={{ fontFamily: "inherit", resize: "vertical" }}
            />
          </Field>

          {error && (
            <div style={{ color: "var(--danger-text)", fontSize: 12 }}>{error}</div>
          )}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
            <button className="btn" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
            <button
              className="btn btn-primary"
              onClick={submit}
              disabled={busy || !title.trim()}
            >
              {busy ? "Saving…" : editing ? "Save changes" : "Add role"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="label-eyebrow" style={{ marginBottom: 4 }}>{label}</div>
      {children}
    </div>
  );
}

function Section({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 11, color: "var(--text)", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600, marginTop: 6, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
      {children}
    </div>
  );
}
