export default function InboxLoading() {
  return (
    <div className="fade-in">
      <div style={{ marginBottom: 20 }}>
        <div className="skeleton" style={{ height: 24, width: 96, marginBottom: 8 }} />
        <div className="skeleton" style={{ height: 12, width: 320 }} />
      </div>

      {/* Filter bar skeleton */}
      <div
        className="card"
        style={{
          display: "flex",
          gap: 8,
          padding: 12,
          marginBottom: 16,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="skeleton" style={{ height: 30, width: 110, borderRadius: 8 }} />
        ))}
        <div style={{ marginLeft: "auto" }}>
          <div className="skeleton" style={{ height: 30, width: 260, borderRadius: 8 }} />
        </div>
      </div>

      {/* Table skeleton */}
      <div className="card" style={{ overflow: "hidden" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "32px 1.6fr 1fr 1fr 0.9fr 0.7fr 0.8fr 110px",
            gap: 12,
            padding: "12px 14px",
            background: "var(--surface-2)",
            borderBottom: "1px solid var(--border)",
          }}
        >
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 10, opacity: 0.5 }} />
          ))}
        </div>
        {Array.from({ length: 12 }).map((_, i) => (
          <div
            key={i}
            style={{
              display: "grid",
              gridTemplateColumns: "32px 1.6fr 1fr 1fr 0.9fr 0.7fr 0.8fr 110px",
              gap: 12,
              padding: "14px",
              borderTop: "1px solid var(--border)",
              alignItems: "center",
            }}
          >
            <div className="skeleton" style={{ height: 14, width: 14, borderRadius: 4 }} />
            <div>
              <div className="skeleton" style={{ height: 13, width: "60%", marginBottom: 6 }} />
              <div className="skeleton" style={{ height: 10, width: "75%", opacity: 0.6 }} />
            </div>
            <div className="skeleton" style={{ height: 12, width: "70%" }} />
            <div className="skeleton" style={{ height: 12, width: "55%" }} />
            <div className="skeleton" style={{ height: 18, width: 80, borderRadius: 999 }} />
            <div className="skeleton" style={{ height: 18, width: 56, borderRadius: 999 }} />
            <div className="skeleton" style={{ height: 12, width: "60%", opacity: 0.6 }} />
            <div className="skeleton" style={{ height: 24, width: 90, borderRadius: 6 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
