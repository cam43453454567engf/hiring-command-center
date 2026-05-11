export default function PipelineLoading() {
  return (
    <div className="fade-in">
      <div style={{ marginBottom: 20 }}>
        <div className="skeleton" style={{ height: 24, width: 110, marginBottom: 8 }} />
        <div className="skeleton" style={{ height: 12, width: 220 }} />
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="skeleton" style={{ height: 30, width: 96, borderRadius: 8 }} />
        ))}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(240px, 1fr))",
          gap: 12,
        }}
      >
        {Array.from({ length: 4 }).map((_, col) => (
          <div
            key={col}
            className="card"
            style={{ padding: 12, minHeight: 480 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
              <div className="skeleton" style={{ height: 12, width: 80 }} />
              <div className="skeleton" style={{ height: 18, width: 24, borderRadius: 999 }} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {Array.from({ length: 4 - (col % 2) }).map((_, i) => (
                <div
                  key={i}
                  className="card-2"
                  style={{ padding: 12, borderRadius: 10 }}
                >
                  <div className="skeleton" style={{ height: 13, width: "70%", marginBottom: 6 }} />
                  <div className="skeleton" style={{ height: 11, width: "50%", opacity: 0.6, marginBottom: 8 }} />
                  <div style={{ display: "flex", gap: 6 }}>
                    <div className="skeleton" style={{ height: 16, width: 36, borderRadius: 999 }} />
                    <div className="skeleton" style={{ height: 16, width: 48, borderRadius: 999 }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
