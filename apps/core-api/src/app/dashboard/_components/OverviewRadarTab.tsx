"use client";

import type { DashboardOverviewPayload } from "@/lib/ops/dashboard-data";
import { formatEgp, statusTone } from "./formatters";

interface OverviewRadarTabProps {
  data: DashboardOverviewPayload;
  healthLoading: boolean;
  onRunHealthCheck: () => void;
}

export default function OverviewRadarTab({
  data,
  healthLoading,
  onRunHealthCheck,
}: OverviewRadarTabProps) {
  const { ops, brandStatus, socialPosts, socialComments, commentIntentBreakdown, health, brand } =
    data;

  const pendingSocialCount = socialPosts.filter(
    (p) => p.status === "pending_approval" || p.status === "draft"
  ).length;
  const scheduledSocialCount = socialPosts.filter((p) => p.status === "scheduled").length;
  const publishedSocialCount = socialPosts.filter((p) => p.status === "published").length;
  const complaintsCount = commentIntentBreakdown.complaint || 0;
  const objectionsCount = commentIntentBreakdown.objection || 0;

  return (
    <div className="stack">
      {/* ── Brand-Scoped KPIs ─────────────────────────────────── */}
      {ops ? (
        <section aria-label="مؤشرات الأداء">
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">صافي إيرادات آخر 30 يوم</div>
              <div className="kpi-value tabular">
                {ops.kpis ? formatEgp(ops.kpis.netRevenue30dMinor) : "—"}
              </div>
              <div className="kpi-note tabular">
                المصروفات: {ops.kpis ? formatEgp(ops.kpis.expenses30dMinor) : "—"}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">طلبات آخر 30 يوم</div>
              <div className="kpi-value tabular">{ops.kpis ? ops.kpis.orders30d : "—"}</div>
              <div className="kpi-note tabular">
                بانتظار التأكيد: {ops.kpis ? ops.kpis.pendingOrders : 0} | InstaPay معلق:{" "}
                {ops.kpis ? ops.kpis.pendingInstapayOrders : 0}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">تنبيهات المخزون والنواقص</div>
              <div className="kpi-value tabular">
                {ops.lowStockCount + ops.outOfStockCount}
              </div>
              <div className="kpi-note tabular">
                نواقص حرجة: {ops.lowStockCount} | نفد تماماً: {ops.outOfStockCount} | إجمالي:{" "}
                {ops.inventory.length}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">قيمة المخزون (سعر البيع)</div>
              <div className="kpi-value tabular">
                {ops.kpis ? formatEgp(ops.kpis.inventoryRetailMinor) : "—"}
              </div>
              <div className="kpi-note tabular">
                التكلفة: {ops.kpis ? formatEgp(ops.kpis.inventoryCostMinor) : "—"}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">إيصالات InstaPay وموافقات معلقة</div>
              <div className="kpi-value tabular">
                {(ops.kpis?.pendingInstapayProofs ?? 0) + ops.pendingApprovals.length}
              </div>
              <div className="kpi-note tabular">
                إيصالات: {ops.kpis?.pendingInstapayProofs ?? ops.instapayProofs.length} | موافقات
                7oksha: {ops.pendingApprovals.length}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">طلبات C2B والمرتجعات</div>
              <div className="kpi-value tabular">
                {(ops.kpis?.pendingSellRequests ?? 0) + (ops.kpis?.pendingReturns ?? 0)}
              </div>
              <div className="kpi-note tabular">
                بيع مستعمل: {ops.kpis?.pendingSellRequests ?? 0} | مرتجعات:{" "}
                {ops.kpis?.pendingReturns ?? 0}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">استوديو السوشيال ({brand.brandName})</div>
              <div className="kpi-value tabular">{socialPosts.length}</div>
              <div className="kpi-note tabular">
                موافقة: {pendingSocialCount} | مجدول: {scheduledSocialCount} | منشور:{" "}
                {publishedSocialCount}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">رادار الكومنتات والاعتراضات</div>
              <div className="kpi-value tabular">{socialComments.length}</div>
              <div className="kpi-note tabular">
                شكاوى: {complaintsCount} | اعتراضات: {objectionsCount}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section aria-label="مؤشرات براند معزول" className="stack">
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">إجمالي منشورات {brand.brandName}</div>
              <div className="kpi-value tabular">{socialPosts.length}</div>
              <div className="kpi-note tabular">منشور بالفعل: {publishedSocialCount}</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">بانتظار الموافقة والجدولة</div>
              <div className="kpi-value tabular">
                {pendingSocialCount + scheduledSocialCount}
              </div>
              <div className="kpi-note tabular">
                موافقة: {pendingSocialCount} | مجدول: {scheduledSocialCount}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">إجمالي كومنتات {brand.brandName}</div>
              <div className="kpi-value tabular">{socialComments.length}</div>
              <div className="kpi-note tabular">
                استفسارات سعر: {commentIntentBreakdown.price_inquiry || 0}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">الشكاوى والاعتراضات</div>
              <div className="kpi-value tabular">{complaintsCount + objectionsCount}</div>
              <div className="kpi-note tabular">
                شكاوى عاجلة: {complaintsCount} | اعتراضات: {objectionsCount}
              </div>
            </div>
          </div>

          {brandStatus ? (
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">
                    {brand.emoji} وضع العزل والهوية — {brand.brandName} ({brand.brandNameAr})
                  </h2>
                  <p className="card-subtitle">
                    عزل تام لبيانات البراند (مصدر brand_profile — بدون أي تداخل مع عمليات براندات
                    أخرى)
                  </p>
                </div>
                <div className="item-controls">
                  <span className={`pill ${brandStatus.metaConnected ? "pill-ok" : "pill-warn"}`}>
                    <span className="pill-dot" />
                    {brandStatus.metaConnected ? "Meta متصل" : "Meta في وضع الجاهزية (Dry-Run)"}
                  </span>
                  {brandStatus.storeUrl ? (
                    <a
                      href={brandStatus.storeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm"
                    >
                      زيارة الموقع ↗
                    </a>
                  ) : null}
                </div>
              </div>

              <p style={{ margin: "0 0 1rem", fontSize: "0.9rem", color: "#CBD5E1" }}>
                {brandStatus.summaryAr}
              </p>

              <div className="grid-2">
                <div className="item-row">
                  <strong style={{ fontSize: "0.86rem", color: "var(--accent)" }}>
                    محاور المجموعة والعطور
                  </strong>
                  <ul style={{ margin: 0, paddingInlineStart: "1.1rem", color: "#CBD5E1", fontSize: "0.84rem" }}>
                    {brandStatus.pillars.map((pillar) => (
                      <li key={pillar} style={{ marginBottom: "0.35rem" }}>
                        {pillar}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="item-row">
                  <strong style={{ fontSize: "0.86rem", color: "var(--accent)" }}>
                    شرائح الجمهور واعتراضاتهم
                  </strong>
                  <ul style={{ margin: 0, paddingInlineStart: "1.1rem", color: "#CBD5E1", fontSize: "0.84rem" }}>
                    {brandStatus.audienceNotes.map((note) => (
                      <li key={note} style={{ marginBottom: "0.35rem" }}>
                        {note}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* ── On-Demand Infrastructure & AI Models Radar ────────── */}
      <section className="card" aria-label="رادار السيرفرات والموديلات">
        <div className="card-header">
          <div>
            <h2 className="card-title">🛰️ رادار البنية التحتية وموديلات الذكاء الاصطناعي</h2>
            <p className="card-subtitle">
              فحص فوري عند الطلب (On-Demand) بدون Polling تلقائي لحماية الباقة المجانية في Vercel و
              Supabase
            </p>
          </div>

          <button
            type="button"
            className="btn btn-accent"
            onClick={onRunHealthCheck}
            disabled={healthLoading}
          >
            {healthLoading ? "جارٍ فحص السيرفرات والموديلات..." : "فحص السيرفرات والموديلات الآن"}
          </button>
        </div>

        {!health ? (
          <div className="empty-state">
            <p style={{ margin: "0 0 0.75rem" }}>
              لم يتم تشغيل الفحص الحي في هذه الجلسة بعد لتوفير استهلاك APIs المجانية.
            </p>
            <p style={{ margin: 0, fontSize: "0.8rem", color: "#64748B" }}>
              اضغط &ldquo;فحص السيرفرات والموديلات الآن&rdquo; لعرض حدود Vercel (X/100) و Supabase
              (MB/500) و Cloudinary (Credits/25) و GitHub Actions وسرعة المواقع و 6 مزوّدين للذكاء
              الاصطناعي.
            </p>
          </div>
        ) : (
          <div className="stack">
            <div
              className={`toast-banner ${
                health.system.hasAlerts || health.models.alerts.length > 0
                  ? "toast-warn"
                  : "toast-ok"
              }`}
              style={{ marginBottom: 0 }}
            >
              <div>
                <strong>
                  {health.system.hasAlerts || health.models.alerts.length > 0
                    ? `⚠️ يوجد ${health.system.alerts.length + health.models.alerts.length} تنبيه يحتاج مراجعة`
                    : "✅ كل السيرفرات والموارد والموديلات المفعّلة تعمل باستقرار"}
                </strong>
                <div style={{ fontSize: "0.78rem", opacity: 0.9, marginTop: "0.2rem" }}>
                  {health.system.opsSummary}
                </div>
              </div>
              <span className="pill pill-accent tabular">
                AI: {health.models.healthyCount} / {health.models.configuredCount} شغال
              </span>
            </div>

            {health.system.alerts.length > 0 || health.models.alerts.length > 0 ? (
              <div className="item-list">
                {[...health.system.alerts, ...health.models.alerts].map((alert, idx) => (
                  <div key={`${alert}-${idx}`} className="item-row highlight-warn">
                    <span style={{ fontSize: "0.84rem" }}>{alert}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Free-tier resource meters */}
            <div>
              <h3 style={{ margin: "0 0 0.7rem", fontSize: "0.92rem", color: "#CBD5E1" }}>
                الموارد وحدود الباقة المجانية
              </h3>
              <div className="grid-2">
                {health.system.resources.map((res) => {
                  const pct = res.percentUsed ?? 0;
                  const barTone = !res.ok || pct >= 85 ? "danger" : res.alert || pct >= 65 ? "warn" : "ok";
                  return (
                    <div key={res.name} className="item-row">
                      <div className="item-row-top">
                        <strong>{res.name}</strong>
                        <span
                          className={`pill ${
                            !res.ok ? "pill-danger" : res.alert ? "pill-warn" : "pill-ok"
                          } tabular`}
                        >
                          <span className="pill-dot" />
                          {res.usedLabel}
                        </span>
                      </div>
                      {res.percentUsed !== null ? (
                        <div className="progress-track" aria-label={`استهلاك ${res.name}`}>
                          <div
                            className={`progress-fill ${barTone}`}
                            style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                          />
                        </div>
                      ) : null}
                      <span style={{ fontSize: "0.78rem", color: "#94A3B8" }}>{res.details}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Monitored Sites */}
            <div>
              <h3 style={{ margin: "0 0 0.7rem", fontSize: "0.92rem", color: "#CBD5E1" }}>
                حالة المواقع وسرعة الاستجابة
              </h3>
              <div className="grid-2">
                {health.system.sites.map((site) => (
                  <div
                    key={site.url}
                    className={`item-row ${!site.ok ? "highlight-danger" : ""}`}
                  >
                    <div className="item-row-top">
                      <div>
                        <strong>{site.name}</strong>
                        <div className="ltr-inline" style={{ fontSize: "0.76rem", color: "#64748B", display: "block" }}>
                          {site.url}
                        </div>
                      </div>
                      <span
                        className={`pill ${
                          !site.ok ? "pill-danger" : site.latencyMs > 2500 ? "pill-warn" : "pill-ok"
                        } tabular`}
                      >
                        HTTP {site.status || "ERR"} • {site.latencyMs}ms
                      </span>
                    </div>
                    {site.error ? (
                      <span style={{ fontSize: "0.78rem", color: "#FCA5A5" }}>{site.error}</span>
                    ) : null}
                    {site.warnings.length > 0 ? (
                      <span style={{ fontSize: "0.78rem", color: "#FCD34D" }}>
                        {site.warnings.join(" • ")}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {/* 6 AI Providers */}
            <div>
              <h3 style={{ margin: "0 0 0.7rem", fontSize: "0.92rem", color: "#CBD5E1" }}>
                مزوّدو الذكاء الاصطناعي (6 مزوّدين — Zero-Token Ping)
              </h3>
              <div className="grid-3">
                {health.models.providers.map((provider) => {
                  const tone = !provider.configured
                    ? "warn"
                    : provider.ok
                      ? "ok"
                      : statusTone("failed");
                  return (
                    <div key={provider.provider} className="item-row">
                      <div className="item-row-top">
                        <strong style={{ fontSize: "0.86rem" }}>{provider.provider}</strong>
                        <span className={`pill pill-${tone} tabular`}>
                          <span className="pill-dot" />
                          {!provider.configured
                            ? "غير مفعّل"
                            : provider.ok
                              ? `${provider.latencyMs}ms`
                              : "متعطل"}
                        </span>
                      </div>
                      <span style={{ fontSize: "0.78rem", color: "#94A3B8" }}>
                        {provider.note}
                        {provider.modelsCount ? ` • ${provider.modelsCount} موديل` : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
