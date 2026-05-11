"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";

export type DropdownOption<T extends string = string> = {
  value: T;
  label: string;
};

export default function CustomDropdown<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  width,
}: {
  value: T;
  options: DropdownOption<T>[];
  onChange: (next: T) => void;
  ariaLabel?: string;
  width?: number | string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!ref.current) return;
      if (!ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", onDoc);
      document.addEventListener("keydown", onKey);
    }
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div ref={ref} style={{ position: "relative", width: width ?? "auto" }}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="btn"
        style={{
          width: width ?? "auto",
          justifyContent: "space-between",
          paddingRight: 10,
          minHeight: 34,
        }}
      >
        <span>{current?.label ?? "—"}</span>
        <ChevronDown
          size={14}
          color="var(--text-muted)"
          style={{
            transition: "transform 160ms var(--ease-out)",
            transform: open ? "rotate(180deg)" : "rotate(0)",
          }}
        />
      </button>
      {open && (
        <div
          className="card slide-up"
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            minWidth: 180,
            background: "var(--surface-2)",
            border: "1px solid var(--border-strong)",
            borderRadius: 10,
            padding: 4,
            zIndex: 50,
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.45)",
          }}
        >
          {options.map((o) => {
            const active = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: "100%",
                  padding: "8px 10px",
                  background: active ? "var(--surface-3)" : "transparent",
                  border: 0,
                  borderRadius: 6,
                  color: "var(--text)",
                  fontSize: 13,
                  fontWeight: active ? 500 : 400,
                  cursor: "pointer",
                  textAlign: "left",
                  transition: "background 120ms var(--ease-out)",
                }}
                onMouseEnter={(e) => {
                  if (!active) e.currentTarget.style.background = "rgba(255,255,255,0.04)";
                }}
                onMouseLeave={(e) => {
                  if (!active) e.currentTarget.style.background = "transparent";
                }}
              >
                <span>{o.label}</span>
                {active && <Check size={13} color="var(--accent-2)" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
