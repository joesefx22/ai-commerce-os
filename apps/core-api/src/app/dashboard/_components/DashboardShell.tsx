"use client";

import { useCallback, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import type { DashboardOverviewPayload } from "@/lib/ops/dashboard-data";
import CommentsRadarTab from "./CommentsRadarTab";
import { hexToRgbString } from "./formatters";
import OperationsTab from "./OperationsTab";
import OverviewRadarTab from "./OverviewRadarTab";
import SocialQueueTab from "./SocialQueueTab";

type TabKey = "overview" | "ops" | "social" | "comments";

interface DashboardShellProps {
  initialData: DashboardOverviewPayload;
}

export default function DashboardShell({ initialData }: DashboardShellProps) {
  const router = useRouter();
  const [data, setData] = useState<DashboardOverviewPayload>(initialData);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [refreshing, setRefreshing] = useState(false);
  const [healthLoading, setHealthLoading] = useState(false);
  const [revalidating, setRevalidating] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);

  const isOpsBrand = data.brand.inventorySource === "supabase_ops" && data.ops !== null;

  const showToast = useCallback((kind: "ok" | "error" | "warn", text: string) => {
    setToast({ kind, text });
  }, []);

  const fetchOverview = useCallback(
    async (brandId: string, includeHealth: boolean): Promise<boolean> => {
      if (includeHealth) setHealthLoading(true);
      else setRefreshing(true);

      try {
        const res = await fetch(
          `/api/dashboard/overview?brand=${encodeURIComponent(brandId)}&includeHealth=${
            includeHealth ? "1" : "0"
          }`,
          { cache: "no-store" }
        );
        if (res.status === 401) {
          router.replace("/dashboard/login");
          return false;
        }
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: DashboardOverviewPayload;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.data) {
          showToast("error", json.error || "تعذّر تحديث البيانات من السيرفر.");
          return false;
        }

        const nextData = json.data;
        setData((prev) => ({
          ...nextData,
          // Preserve previously fetched health snapshot on regular refresh when switching/refreshing
          health: includeHealth ? nextData.health : prev.health,
        }));

        if (nextData.brand.inventorySource !== "supabase_ops") {
          setActiveTab((curr) => (curr === "ops" ? "overview" : curr));
        }

        return true;
      } catch {
        showToast("error", "تعذّر الاتصال بالسيرفر. تحقق من الشبكة وحاول مجدداً.");
        return false;
      } finally {
        setRefreshing(false);
        setHealthLoading(false);
      }
    },
    [router, showToast]
  );

  async function handleBrandSwitch(nextBrandId: string): Promise<void> {
    if (nextBrandId === data.brand.id || refreshing) return;
    setToast(null);
    const ok = await fetchOverview(nextBrandId, false);
    if (ok) {
      router.replace(`/dashboard?brand=${encodeURIComponent(nextBrandId)}`, { scroll: false });
      showToast("ok", `تم التبديل إلى بيئة ${nextBrandId} بعزل بيانات كامل.`);
    }
  }

  async function handleManualRefresh(): Promise<void> {
    const ok = await fetchOverview(data.brand.id, false);
    if (ok) showToast("ok", "تم تحديث بيانات لوحة العمليات الآن.");
  }

  async function handleHealthCheck(): Promise<void> {
    setActiveTab("overview");
    const ok = await fetchOverview(data.brand.id, true);
    if (ok) showToast("ok", "اكتمل فحص السيرفرات والموارد وموديلات الذكاء الاصطناعي.");
  }

  async function handleManualRevalidate(): Promise<void> {
    setRevalidating(true);
    try {
      const res = await fetch("/api/dashboard/revalidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "dashboard_manual_revalidate" }),
      });
      if (res.status === 401) {
        router.replace("/dashboard/login");
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        skipped?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        showToast(json.skipped ? "warn" : "error", json.error || "تعذّر تحديث كاش المتجر.");
        return;
      }
      showToast("ok", json.message || "تم تحديث كاش متجر Ace Gear Store بنجاح.");
    } catch {
      showToast("error", "تعذّر الاتصال بخدمة تحديث كاش المتجر.");
    } finally {
      setRevalidating(false);
    }
  }

  async function handleLogout(): Promise<void> {
    setLoggingOut(true);
    try {
      await fetch("/api/dashboard/auth/logout", { method: "POST" });
    } finally {
      router.replace("/dashboard/login");
      router.refresh();
    }
  }

  const accentHex = `#${data.brand.primaryHex.replace(/^#/, "")}`;
  const accentRgb = hexToRgbString(data.brand.primaryHex);
  const bgHex = `#${data.brand.bgHex.replace(/^#/, "")}`;

  const themeVars = {
    "--accent": accentHex,
    "--accent-rgb": accentRgb,
    "--bg-obsidian": bgHex,
  } as CSSProperties;

  const hasHealthAlerts = Boolean(
    data.health && (data.health.system.hasAlerts || data.health.models.alerts.length > 0)
  );
  const systemPillClass = !data.dbConnected
    ? "pill-danger"
    : hasHealthAlerts
      ? "pill-warn"
      : "pill-ok";
  const systemPillText = !data.dbConnected
    ? "قاعدة البيانات غير متصلة"
    : hasHealthAlerts
      ? "توجد تنبيهات نظام"
      : "الأنظمة مستقرة";

  const pendingOpsCount =
    (data.ops?.kpis?.pendingOrders ?? 0) +
    (data.ops?.kpis?.pendingInstapayOrders ?? 0) +
    (data.ops?.pendingApprovals.length ?? 0);

  const pendingSocialCount = data.socialPosts.filter(
    (p) => p.status === "pending_approval" || p.status === "scheduled"
  ).length;

  const escalatedCommentsCount = data.socialComments.filter(
    (c) => c.intent === "complaint" || c.status === "escalated"
  ).length;

  return (
    <div className="dash-ambient" style={themeVars}>
      {/* ── Top Command Bar ────────────────────────────────────── */}
      <header className="dash-topbar">
        <div className="dash-topbar-inner">
          <div className="dash-brand-head">
            <div className="dash-logo-mark" aria-hidden="true">
              {data.brand.emoji}
            </div>
            <div className="dash-brand-title-wrap">
              <h1>
                <span>{data.brand.brandName}</span>
                <span className={`pill ${systemPillClass}`}>
                  <span className="pill-dot" />
                  {systemPillText}
                </span>
              </h1>
              <div className="dash-brand-subtitle">
                AI Commerce OS • {data.brand.brandNameAr}
              </div>
            </div>

            <nav className="dash-brand-switcher" aria-label="تبديل البراند">
              {data.availableBrands.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={`dash-brand-btn ${b.id === data.brand.id ? "active" : ""}`}
                  onClick={() => handleBrandSwitch(b.id)}
                  disabled={refreshing}
                >
                  <span aria-hidden="true">{b.emoji}</span>
                  <span>{b.brandName}</span>
                </button>
              ))}
            </nav>
          </div>

          <div className="dash-actions">
            <button
              type="button"
              className="btn"
              onClick={handleManualRefresh}
              disabled={refreshing}
            >
              {refreshing ? "جارٍ التحديث..." : "↻ تحديث الآن"}
            </button>

            <button
              type="button"
              className="btn"
              onClick={handleHealthCheck}
              disabled={healthLoading}
            >
              {healthLoading ? "جارٍ الفحص..." : "🛰️ فحص السيرفرات والموديلات"}
            </button>

            {isOpsBrand ? (
              <>
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={handleManualRevalidate}
                  disabled={revalidating}
                >
                  {revalidating ? "جارٍ التحديث..." : "⚡ تحديث كاش المتجر"}
                </button>
                {data.brand.adminUrl ? (
                  <a
                    href={data.brand.adminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn"
                  >
                    استوديو الكتالوج (/admin) ↗
                  </a>
                ) : null}
              </>
            ) : null}

            <button
              type="button"
              className="btn btn-danger"
              onClick={handleLogout}
              disabled={loggingOut}
            >
              {loggingOut ? "خروج..." : "خروج"}
            </button>
          </div>
        </div>
      </header>

      {/* ── Main Content Workspace ─────────────────────────────── */}
      <main className="dash-container">
        {toast ? (
          <div className={`toast-banner toast-${toast.kind}`} role="status">
            <span>{toast.text}</span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: "0.18rem 0.5rem" }}
              onClick={() => setToast(null)}
              aria-label="إغلاق التنبيه"
            >
              ✕
            </button>
          </div>
        ) : null}

        {data.warnings.length > 0 ? (
          <div className="toast-banner toast-warn">
            <span>⚠️ {data.warnings.join(" • ")}</span>
          </div>
        ) : null}

        {/* Modular Tabs */}
        <div className="dash-tabs-bar">
          <div className="dash-tabs" role="tablist" aria-label="أقسام غرفة العمليات">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "overview"}
              className={`dash-tab ${activeTab === "overview" ? "active" : ""}`}
              onClick={() => setActiveTab("overview")}
            >
              <span>📊 نظرة عامة والرادار</span>
            </button>

            {isOpsBrand ? (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "ops"}
                className={`dash-tab ${activeTab === "ops" ? "active" : ""}`}
                onClick={() => setActiveTab("ops")}
              >
                <span>⚙️ العمليات والطلبات</span>
                {pendingOpsCount > 0 ? (
                  <span className="dash-tab-badge tabular">{pendingOpsCount}</span>
                ) : null}
              </button>
            ) : null}

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "social"}
              className={`dash-tab ${activeTab === "social" ? "active" : ""}`}
              onClick={() => setActiveTab("social")}
            >
              <span>🎨 استوديو السوشيال</span>
              <span className="dash-tab-badge tabular">
                {pendingSocialCount || data.socialPosts.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "comments"}
              className={`dash-tab ${activeTab === "comments" ? "active" : ""}`}
              onClick={() => setActiveTab("comments")}
            >
              <span>💬 رادار الكومنتات والاعتراضات</span>
              {escalatedCommentsCount > 0 ? (
                <span
                  className="dash-tab-badge tabular"
                  style={{ background: "rgba(239, 68, 68, 0.25)", color: "#FECACA" }}
                >
                  {escalatedCommentsCount}
                </span>
              ) : (
                <span className="dash-tab-badge tabular">{data.socialComments.length}</span>
              )}
            </button>
          </div>

          <div className="dash-meta-stamp">
            <span>آخر تحديث (القاهرة): {data.cairoTimestamp}</span>
          </div>
        </div>

        {/* Active View */}
        {activeTab === "overview" ? (
          <OverviewRadarTab
            data={data}
            healthLoading={healthLoading}
            onRunHealthCheck={handleHealthCheck}
          />
        ) : null}

        {activeTab === "ops" && isOpsBrand && data.ops ? (
          <OperationsTab
            ops={data.ops}
            onRefresh={async () => {
              await fetchOverview(data.brand.id, false);
            }}
            onNotify={showToast}
          />
        ) : null}

        {activeTab === "social" ? (
          <SocialQueueTab
            brand={data.brand}
            posts={data.socialPosts}
            metaConnected={data.metaConnected}
            onRefresh={async () => {
              await fetchOverview(data.brand.id, false);
            }}
            onNotify={showToast}
          />
        ) : null}

        {activeTab === "comments" ? (
          <CommentsRadarTab
            brand={data.brand}
            comments={data.socialComments}
            intentBreakdown={data.commentIntentBreakdown}
          />
        ) : null}
      </main>
    </div>
  );
}
