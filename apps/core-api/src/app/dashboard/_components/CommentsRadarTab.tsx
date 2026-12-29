"use client";

import { useMemo, useState } from "react";
import type { DashboardBrandSummary, DashboardSocialComment } from "@/lib/ops/dashboard-data";
import {
  formatCairoDateTime,
  INTENT_META,
  statusLabelAr,
  statusTone,
} from "./formatters";

interface CommentsRadarTabProps {
  brand: DashboardBrandSummary;
  comments: DashboardSocialComment[];
  intentBreakdown: Record<string, number>;
}

const ORDERED_INTENTS = [
  "complaint",
  "objection",
  "price_inquiry",
  "product_question",
  "praise",
  "spam",
  "other",
];

export default function CommentsRadarTab({
  brand,
  comments,
  intentBreakdown,
}: CommentsRadarTabProps) {
  const [selectedIntent, setSelectedIntent] = useState<string>("all");

  const totalComments = Math.max(1, comments.length);
  const filteredComments = useMemo(() => {
    if (selectedIntent === "all") return comments;
    return comments.filter((c) => c.intent === selectedIntent);
  }, [comments, selectedIntent]);

  const escalatedCount = comments.filter(
    (c) => c.status === "escalated" || c.intent === "complaint"
  ).length;

  return (
    <section className="stack" aria-label="رادار الكومنتات والاعتراضات">
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              💬 رادار الكومنتات والاعتراضات — {brand.emoji} {brand.brandName} ({comments.length})
            </h2>
            <p className="card-subtitle">
              تحليل النوايا والشكاوى المصعّدة معزول بالكامل لـ{" "}
              <code className="ltr-inline">{brand.id}</code>
            </p>
          </div>
          {escalatedCount > 0 ? (
            <span className="pill pill-danger tabular">
              <span className="pill-dot" />
              {escalatedCount} شكوى مصعّدة تحتاج متابعة
            </span>
          ) : (
            <span className="pill pill-ok">لا توجد شكاوى مصعّدة</span>
          )}
        </div>

        <div className="grid-3" style={{ marginBottom: "1rem" }}>
          {ORDERED_INTENTS.map((intentKey) => {
            const count = intentBreakdown[intentKey] || 0;
            const pct = comments.length > 0 ? Math.round((count / totalComments) * 100) : 0;
            const meta = INTENT_META[intentKey] || { label: intentKey, tone: "warn" as const };
            const isActive = selectedIntent === intentKey;

            return (
              <button
                key={intentKey}
                type="button"
                className="item-row"
                onClick={() =>
                  setSelectedIntent((prev) => (prev === intentKey ? "all" : intentKey))
                }
                style={{
                  textAlign: "right",
                  cursor: "pointer",
                  borderColor: isActive ? "rgba(var(--accent-rgb), 0.65)" : undefined,
                  background: isActive ? "rgba(var(--accent-rgb), 0.1)" : undefined,
                }}
              >
                <div className="item-row-top">
                  <strong style={{ fontSize: "0.85rem" }}>{meta.label}</strong>
                  <span className={`pill pill-${meta.tone} tabular`}>
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className={`progress-fill ${meta.tone === "accent" ? "" : meta.tone}`}
                    style={{ width: `${Math.max(count > 0 ? 6 : 0, pct)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        <div className="filter-pills">
          <button
            type="button"
            className={`filter-pill ${selectedIntent === "all" ? "active" : ""}`}
            onClick={() => setSelectedIntent("all")}
          >
            عرض الكل ({comments.length})
          </button>
          {ORDERED_INTENTS.filter((k) => (intentBreakdown[k] || 0) > 0).map((key) => (
            <button
              key={key}
              type="button"
              className={`filter-pill ${selectedIntent === key ? "active" : ""}`}
              onClick={() => setSelectedIntent(key)}
            >
              {INTENT_META[key]?.label || key} ({intentBreakdown[key]})
            </button>
          ))}
        </div>
      </div>

      {filteredComments.length === 0 ? (
        <div className="empty-state">
          لا توجد تعليقات مسجلة لبراند {brand.brandName} ضمن هذا التصنيف بعد. يمكنك محاكاة تعليق عبر
          أمر تليجرام <code className="ltr-inline">/sim_comment</code>.
        </div>
      ) : (
        <div className="item-list">
          {filteredComments.map((comment) => {
            const isComplaint = comment.intent === "complaint" || comment.status === "escalated";
            const isObjection = comment.intent === "objection";
            const isSim = comment.metaCommentId.startsWith("sim_");
            const intentInfo = INTENT_META[comment.intent] || {
              label: comment.intent,
              tone: "warn" as const,
            };

            return (
              <article
                key={comment.id}
                className={`item-row ${
                  isComplaint ? "highlight-danger" : isObjection ? "highlight-warn" : ""
                }`}
              >
                <div className="item-row-top">
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <strong>{comment.authorName}</strong>
                    <span className="pill">
                      {comment.platform === "instagram" ? "📸 Instagram" : "📘 Facebook"}
                    </span>
                    <span className={`pill pill-${intentInfo.tone}`}>{intentInfo.label}</span>
                    {isSim ? <span className="pill">محاكاة sim_</span> : null}
                  </div>

                  <div className="item-controls">
                    {comment.dmSent ? <span className="pill pill-ok">📩 تم إرسال DM</span> : null}
                    <span className={`pill pill-${statusTone(comment.status)}`}>
                      {statusLabelAr(comment.status)}
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "#64748B" }}>
                      {formatCairoDateTime(comment.createdAt)}
                    </span>
                  </div>
                </div>

                <p style={{ margin: 0, fontSize: "0.9rem", color: "#F1F5F9" }}>
                  &ldquo;{comment.commentText}&rdquo;
                </p>

                {comment.publicReply ? (
                  <div
                    style={{
                      padding: "0.55rem 0.75rem",
                      borderRadius: 10,
                      background: "rgba(var(--accent-rgb), 0.08)",
                      border: "1px solid rgba(var(--accent-rgb), 0.22)",
                      fontSize: "0.82rem",
                      color: "#CBD5E1",
                    }}
                  >
                    <strong>الرد العام التلقائي:</strong> {comment.publicReply}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
