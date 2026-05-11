export default function RolesLoading() {
  return (
    <div className="fade-in">
      <div style={{ marginBottom: 20 }}>
        <div className="skeleton" style={{ height: 24, width: 80, marginBottom: 8 }} />
        <div className="skeleton" style={{ height: 12, width: 380 }} />
      </div>

      <div style={{ display: "grid", gap: 10 }}>
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="card"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 16,
              padding: 18,
            }}
          >
            <div className="skeleton" style={{ height: 24, width: 28 }} />
            <div style={{ flex: 1 }}>
              <div className="skeleton" style={{ height: 14, width: "40%", marginBottom: 6 }} />
              <div className="skeleton" style={{ height: 11, width: "60%", opacity: 0.6 }} />
            </div>
            <div style={{ display: "flex", gap: 24 }}>
              {Array.from({ length: 3 }).map((_, j) => (
                <div key={j} style={{ textAlign: "center", minWidth: 70 }}>
                  <div className="skeleton" style={{ height: 18, width: 32, marginBottom: 4, marginInline: "auto" }} />
                  <div className="skeleton" style={{ height: 9, width: 56, opacity: 0.6, marginInline: "auto" }} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
