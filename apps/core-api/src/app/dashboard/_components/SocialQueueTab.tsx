"use client";

import { useMemo, useState } from "react";
import type { DashboardBrandSummary, DashboardSocialPost } from "@/lib/ops/dashboard-data";
import {
  formatCairoDateTime,
  PILLAR_LABELS,
  POST_TYPE_LABELS,
  statusLabelAr,
  statusTone,
} from "./formatters";

interface SocialQueueTabProps {
  brand: DashboardBrandSummary;
  posts: DashboardSocialPost[];
  metaConnected: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (kind: "ok" | "error" | "warn", text: string) => void;
}

type StatusFilter = "all" | "pending" | "scheduled" | "published" | "closed";

export default function SocialQueueTab({
  brand,
  posts,
  metaConnected,
  onRefresh,
  onNotify,
}: SocialQueueTabProps) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const filteredPosts = useMemo(() => {
    return posts.filter((post) => {
      if (filter === "all") return true;
      if (filter === "pending") return post.status === "pending_approval" || post.status === "draft";
      if (filter === "scheduled") return post.status === "scheduled" || post.status === "publishing";
      if (filter === "published") return post.status === "published";
      return post.status === "cancelled" || post.status === "failed";
    });
  }, [posts, filter]);

  async function runPostAction(
    postId: string,
    action: "schedule" | "publish" | "cancel"
  ): Promise<void> {
    const key = `${postId}:${action}`;
    setBusyKey(key);
    try {
      const res = await fetch(`/api/dashboard/social/${encodeURIComponent(postId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        mode?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        onNotify("error", json.error || "تعذّر تنفيذ الإجراء على المنشور.");
        return;
      }
      onNotify(
        json.mode === "dry_run" ? "warn" : "ok",
        json.message || "تم تنفيذ الإجراء بنجاح."
      );
      await onRefresh();
    } catch {
      onNotify("error", "تعذّر الاتصال بالسيرفر أثناء تنفيذ الإجراء.");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section className="stack" aria-label="استوديو السوشيال">
      <div className="card">
        <div className="card-header" style={{ marginBottom: "0.75rem" }}>
          <div>
            <h2 className="card-title">
              🎨 استوديو السوشيال — {brand.emoji} {brand.brandName} ({posts.length})
            </h2>
            <p className="card-subtitle">
              طابور منشورات معزول بالكامل لـ <code className="ltr-inline">{brand.id}</code> مع جدولة
              بتوقيت القاهرة (DST-safe) وتنظيف تلقائي لمساحة Cloudinary
            </p>
          </div>
          <span className={`pill ${metaConnected ? "pill-ok" : "pill-warn"}`}>
            <span className="pill-dot" />
            {metaConnected ? "Meta النشر الحي مفعّل" : "Meta في وضع Dry-Run الآمن"}
          </span>
        </div>

        <div className="filter-pills">
          {(
            [
              ["all", `الكل (${posts.length})`],
              [
                "pending",
                `بانتظار الموافقة (${posts.filter((p) => p.status === "pending_approval" || p.status === "draft").length})`,
              ],
              [
                "scheduled",
                `مجدول (${posts.filter((p) => p.status === "scheduled" || p.status === "publishing").length})`,
              ],
              ["published", `منشور (${posts.filter((p) => p.status === "published").length})`],
              [
                "closed",
                `ملغي / فشل (${posts.filter((p) => p.status === "cancelled" || p.status === "failed").length})`,
              ],
            ] as Array<[StatusFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`filter-pill ${filter === key ? "active" : ""}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filteredPosts.length === 0 ? (
        <div className="empty-state">
          لا توجد منشورات في هذا القسم لبراند {brand.brandName} حالياً. أنشئ منشوراً عبر تليجرام
          بأوامر <code className="ltr-inline">/carousel</code> أو{" "}
          <code className="ltr-inline">/card</code> أو <code className="ltr-inline">/post</code>.
        </div>
      ) : (
        <div className="social-grid">
          {filteredPosts.map((post) => {
            const firstMedia = post.mediaItems[0];
            const isVideo = firstMedia?.resource_type === "video" || post.postType === "reel";
            const isExpanded = Boolean(expandedIds[post.id]);
            const canMutate = post.status !== "published" && post.status !== "cancelled";
            const isPublishing = post.status === "publishing";

            return (
              <article key={post.id} className="social-card">
                <div className="social-media-box">
                  {firstMedia && !isVideo ? (
                    <img src={firstMedia.url} alt={post.title} loading="lazy" />
                  ) : isVideo ? (
                    <div style={{ textAlign: "center", padding: "1rem" }}>
                      <div style={{ fontSize: "2.2rem", marginBottom: "0.35rem" }}>🎬</div>
                      <div style={{ fontSize: "0.84rem", color: "#CBD5E1" }}>فيديو / ريل</div>
                      {firstMedia?.url ? (
                        <a
                          href={firstMedia.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-sm"
                          style={{ marginTop: "0.6rem" }}
                        >
                          معاينة الفيديو ↗
                        </a>
                      ) : null}
                    </div>
                  ) : (
                    <div style={{ color: "#64748B", fontSize: "0.86rem" }}>منشور نصي فقط</div>
                  )}

                  <div className="social-media-overlay">
                    <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                      <span className="pill pill-accent">
                        {POST_TYPE_LABELS[post.postType] || post.postType}
                        {post.mediaItems.length > 1 ? ` (${post.mediaItems.length})` : ""}
                      </span>
                      <span className="pill">
                        {PILLAR_LABELS[post.contentPillar] || post.contentPillar}
                      </span>
                    </div>

                    <span className={`pill pill-${statusTone(post.status)}`}>
                      <span className="pill-dot" />
                      {statusLabelAr(post.status)}
                    </span>
                  </div>
                </div>

                <div className="social-body">
                  <div>
                    <h3 style={{ margin: "0 0 0.25rem", fontSize: "0.95rem", fontWeight: 800 }}>
                      {post.title}
                    </h3>
                    <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
                      أُنشئ: {formatCairoDateTime(post.createdAt)}
                      {post.scheduledAt ? ` • مجدول: ${formatCairoDateTime(post.scheduledAt)}` : ""}
                      {post.cloudinaryCleaned ? " • 🧹 تم تنظيف Cloudinary" : ""}
                    </div>
                  </div>

                  <p className={`social-caption ${isExpanded ? "expanded" : ""}`}>{post.caption}</p>

                  {post.caption.length > 150 ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ alignSelf: "flex-start", padding: "0.2rem 0.55rem" }}
                      onClick={() =>
                        setExpandedIds((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                      }
                    >
                      {isExpanded ? "إخفاء التفاصيل" : "قراءة الكابشن كامل"}
                    </button>
                  ) : null}

                  {post.hashtags.length > 0 ? (
                    <div style={{ fontSize: "0.74rem", color: "var(--accent)", opacity: 0.9 }}>
                      {post.hashtags.slice(0, 6).join(" ")}
                    </div>
                  ) : null}

                  {post.errorLog ? (
                    <div style={{ fontSize: "0.76rem", color: "#FCA5A5" }}>
                      ⚠️ خطأ: {post.errorLog.slice(0, 140)}
                    </div>
                  ) : null}

                  <div className="social-footer">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => runPostAction(post.id, "schedule")}
                      disabled={!canMutate || isPublishing || busyKey !== null}
                    >
                      {busyKey === `${post.id}:schedule` ? "جارٍ..." : "⏰ جدولة 8م"}
                    </button>

                    <button
                      type="button"
                      className="btn btn-accent btn-sm"
                      onClick={() => runPostAction(post.id, "publish")}
                      disabled={!canMutate || isPublishing || busyKey !== null}
                    >
                      {busyKey === `${post.id}:publish` ? "جارٍ النشر..." : "🚀 نشر الآن"}
                    </button>

                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => runPostAction(post.id, "cancel")}
                      disabled={!canMutate || busyKey !== null}
                    >
                      {busyKey === `${post.id}:cancel` ? "جارٍ..." : "🗑️ إلغاء ومسح الميديا"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
