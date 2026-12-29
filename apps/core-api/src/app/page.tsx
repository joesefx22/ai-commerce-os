import Link from "next/link";

export default function Home() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "2rem",
        background:
          "radial-gradient(ellipse 70% 45% at 50% 0%, rgba(0, 184, 255, 0.14), transparent 70%), #05080F",
        color: "#F8FAFC",
      }}
    >
      <div
        style={{
          maxWidth: 520,
          width: "100%",
          padding: "2rem",
          borderRadius: 20,
          background: "rgba(11, 17, 29, 0.85)",
          border: "1px solid rgba(148, 163, 184, 0.16)",
          textAlign: "center",
        }}
      >
        <h1 style={{ margin: "0 0 0.75rem", fontSize: "1.6rem" }}>AI Commerce OS — Core API</h1>
        <p style={{ margin: "0 0 1.5rem", color: "#94A3B8", lineHeight: 1.7 }}>
          النظام يعمل بنجاح وجاهز لاستقبال الـ Webhooks وإدارة العمليات.
        </p>
        <Link
          href="/dashboard"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0.75rem 1.5rem",
            borderRadius: 12,
            background: "linear-gradient(135deg, #00B8FF, #0284C7)",
            color: "#04101B",
            fontWeight: 700,
            textDecoration: "none",
          }}
        >
          فتح غرفة العمليات (/dashboard)
        </Link>
      </div>
    </main>
  );
}
