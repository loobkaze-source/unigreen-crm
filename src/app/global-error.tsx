"use client";

// Root-level fallback: replaces the entire document when the root layout
// itself throws, so it must render its own <html>/<body>.
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="th">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0 }}>
        {/* The stylesheet went with the layout that failed, so the one rule
            an inline style cannot hold is written here: the visible height
            where the browser knows it (dvh), the old 100vh where it does not. */}
        <style>{".global-error{min-height:100vh;min-height:100dvh}"}</style>
        <div
          className="global-error"
          style={{
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            textAlign: "center",
            padding: 24,
          }}
        >
          <h2 style={{ fontSize: 18, fontWeight: 600 }}>
            เกิดข้อผิดพลาดที่ไม่คาดคิด
          </h2>
          <p style={{ color: "#666", fontSize: 14 }}>
            ลองใหม่อีกครั้ง หรือรีเฟรชหน้านี้
          </p>
          <button
            onClick={() => reset()}
            style={{
              // Tall enough for a thumb: this may be read on a phone.
              minHeight: 44,
              padding: "8px 20px",
              borderRadius: 8,
              border: "1px solid #ddd",
              background: "#111",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            ลองใหม่
          </button>
        </div>
      </body>
    </html>
  );
}
