"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

interface LoginFormProps {
  configured: boolean;
}

export default function LoginForm({ configured }: LoginFormProps) {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!passcode.trim()) {
      setError("يرجى إدخال رمز الدخول أولاً.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/dashboard/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "تعذّر تسجيل الدخول. تأكد من الرمز وحاول مرة أخرى.");
        setSubmitting(false);
        return;
      }

      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("تعذّر الاتصال بالسيرفر. تحقق من الشبكة وحاول مرة أخرى.");
      setSubmitting(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-emblem" aria-hidden="true">
          ⚡
        </div>
        <h1 style={{ margin: "0 0 0.35rem", fontSize: "1.4rem", textAlign: "center", fontWeight: 800 }}>
          غرفة عمليات AI Commerce OS
        </h1>
        <p style={{ margin: "0 0 1.4rem", fontSize: "0.86rem", color: "#94A3B8", textAlign: "center" }}>
          بوابة محمية بتوقيع HMAC-SHA256 — أدخل رمز الإدارة لفتح اللوحة
        </p>

        {!configured ? (
          <div className="toast-banner toast-warn" style={{ marginBottom: "1rem" }}>
            <span>
              ⚠️ لم يتم ضبط <code className="ltr-inline">MONITORING_WEBHOOK_SECRET</code> أو{" "}
              <code className="ltr-inline">DASHBOARD_SECRET</code> على السيرفر بعد.
            </span>
          </div>
        ) : null}

        {error ? (
          <div className="toast-banner toast-error" role="alert" style={{ marginBottom: "1rem" }}>
            <span>{error}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="stack" style={{ gap: "0.95rem" }}>
          <div>
            <label
              htmlFor="dash-passcode"
              style={{ display: "block", fontSize: "0.84rem", fontWeight: 700, marginBottom: "0.45rem" }}
            >
              رمز الدخول الإداري
            </label>
            <div className="login-input-wrap">
              <input
                id="dash-passcode"
                type={showPasscode ? "text" : "password"}
                className="field"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="أدخل الرمز السري..."
                autoComplete="current-password"
                autoFocus
                disabled={submitting || !configured}
              />
              <button
                type="button"
                className="login-toggle"
                onClick={() => setShowPasscode((prev) => !prev)}
                aria-label={showPasscode ? "إخفاء الرمز" : "إظهار الرمز"}
              >
                {showPasscode ? "إخفاء" : "إظهار"}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-accent"
            style={{ width: "100%", padding: "0.72rem 1rem", fontSize: "0.95rem" }}
            disabled={submitting || !configured}
          >
            {submitting ? "جارٍ التحقق وفتح الجلسة..." : "دخول لغرفة العمليات"}
          </button>
        </form>

        <div
          style={{
            marginTop: "1.35rem",
            paddingTop: "1rem",
            borderTop: "1px solid rgba(148, 163, 184, 0.14)",
            display: "flex",
            justifyContent: "space-between",
            fontSize: "0.76rem",
            color: "#64748B",
          }}
        >
          <span>جلسة مشفّرة 7 أيام (HttpOnly)</span>
          <span>Ace Gear • A&M Elixir</span>
        </div>
      </div>
    </div>
  );
}
