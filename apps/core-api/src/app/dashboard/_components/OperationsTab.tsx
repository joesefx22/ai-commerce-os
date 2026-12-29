"use client";

import { useMemo, useState } from "react";
import type {
  DashboardAceOpsData,
  DashboardInventoryRow,
  DashboardOrderRow,
  DashboardRequestRow,
} from "@/lib/ops/dashboard-data";
import {
  formatCairoDateTime,
  formatEgp,
  FULFILLMENT_STATUS_OPTIONS,
  ORDER_STATUS_OPTIONS,
  RETURN_REQUEST_STATUS_OPTIONS,
  SELL_REQUEST_STATUS_OPTIONS,
  statusLabelAr,
  statusTone,
} from "./formatters";

interface OperationsTabProps {
  ops: DashboardAceOpsData;
  onRefresh: () => Promise<void>;
  onNotify: (kind: "ok" | "error" | "warn", text: string) => void;
}

export default function OperationsTab({ ops, onRefresh, onNotify }: OperationsTabProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Order inline drafts
  const [orderStatusDrafts, setOrderStatusDrafts] = useState<Record<number, string>>({});
  const [fulfillmentDrafts, setFulfillmentDrafts] = useState<Record<number, string>>({});
  const [instapayRefs, setInstapayRefs] = useState<Record<number, string>>({});

  // Inventory filter & search
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out">("all");
  const [stockSearch, setStockSearch] = useState("");

  // Request status & notes drafts
  const [requestStatusDrafts, setRequestStatusDrafts] = useState<Record<string, string>>({});
  const [requestNoteDrafts, setRequestNoteDrafts] = useState<Record<string, string>>({});

  const filteredInventory = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return ops.inventory.filter((item) => {
      if (stockFilter === "low" && !(item.isLowStock && item.available > 0)) return false;
      if (stockFilter === "out" && item.available > 0) return false;
      if (!q) return true;
      return `${item.titleAr} ${item.sku} ${item.label}`.toLowerCase().includes(q);
    });
  }, [ops.inventory, stockFilter, stockSearch]);

  async function handleOrderStatusSave(order: DashboardOrderRow): Promise<void> {
    const key = `order-status-${order.id}`;
    const orderStatus = orderStatusDrafts[order.id] ?? order.orderStatus;
    const fulfillmentStatus = fulfillmentDrafts[order.id] ?? order.fulfillmentStatus;
    const orderChanged = orderStatus !== order.orderStatus;
    const fulfillmentChanged = fulfillmentStatus !== order.fulfillmentStatus;

    if (!orderChanged && !fulfillmentChanged) {
      onNotify("warn", `لم يتم تغيير حالة الطلب #${order.id} بعد.`);
      return;
    }

    setBusyKey(key);
    try {
      const res = await fetch(`/api/dashboard/ops/orders/${order.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_status",
          orderStatus: orderChanged ? orderStatus : undefined,
          fulfillmentStatus: fulfillmentChanged ? fulfillmentStatus : undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        onNotify("error", json.error || `فشل تحديث حالة الطلب #${order.id}`);
        return;
      }
      setOrderStatusDrafts((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      setFulfillmentDrafts((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      onNotify("ok", json.message || `تم تحديث الطلب #${order.id} بنجاح.`);
      await onRefresh();
    } catch {
      onNotify("error", "تعذّر الاتصال بالسيرفر أثناء تحديث الطلب.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmInstapay(
    orderId: number,
    amountMinor?: number | null,
    explicitRef?: string | null
  ): Promise<void> {
    const key = `instapay-${orderId}`;
    const referenceId = (explicitRef ?? instapayRefs[orderId] ?? "").trim() || undefined;

    setBusyKey(key);
    try {
      const res = await fetch(`/api/dashboard/ops/orders/${orderId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm_instapay",
          referenceId,
          amountMinor: amountMinor ?? undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        onNotify("error", json.error || `تعذّر تأكيد InstaPay للطلب #${orderId}`);
        return;
      }
      onNotify("ok", json.message || `تم تأكيد تحويل InstaPay للطلب #${orderId}.`);
      await onRefresh();
    } catch {
      onNotify("error", "تعذّر الاتصال بالسيرفر أثناء تأكيد InstaPay.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleStockAdjust(item: DashboardInventoryRow, delta: 1 | -1): Promise<void> {
    const itemKey = `stock-${item.productId}-${item.variantId ?? "base"}-${delta}`;
    const idemKey = `dash_ui_${item.productId}_${item.variantId ?? "base"}_${delta}_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    setBusyKey(itemKey);
    try {
      const res = await fetch("/api/dashboard/ops/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: item.productId,
          variantId: item.variantId,
          delta,
          productSlug: item.slug || undefined,
          idempotencyKey: idemKey,
          reason: delta > 0 ? "توريد سريع (+1) من غرفة العمليات" : "تسوية مخزون (-1) من غرفة العمليات",
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        onNotify("error", json.error || "تعذّر تعديل المخزون.");
        return;
      }
      onNotify("ok", json.message || `تم تعديل مخزون ${item.titleAr} بنجاح.`);
      await onRefresh();
    } catch {
      onNotify("error", "تعذّر الاتصال بالسيرفر أثناء تعديل المخزون.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRequestUpdate(reqItem: DashboardRequestRow): Promise<void> {
    const draftKey = `${reqItem.table}:${reqItem.id}`;
    const nextStatus = requestStatusDrafts[draftKey] ?? reqItem.status;
    const nextNotes = requestNoteDrafts[draftKey] ?? "";

    setBusyKey(draftKey);
    try {
      const res = await fetch("/api/dashboard/ops/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          table: reqItem.table,
          id: reqItem.id,
          status: nextStatus,
          notes: nextNotes.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        onNotify("error", json.error || "تعذّر تحديث حالة الطلب.");
        return;
      }
      setRequestStatusDrafts((prev) => {
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });
      setRequestNoteDrafts((prev) => {
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });
      onNotify("ok", json.message || `تم تحديث الطلب #${reqItem.id}.`);
      await onRefresh();
    } catch {
      onNotify("error", "تعذّر الاتصال بالسيرفر أثناء التحديث.");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="stack">
      {ops.warnings.length > 0 ? (
        <div className="toast-banner toast-warn" style={{ marginBottom: 0 }}>
          <div>
            <strong>ملاحظات مزامنة قاعدة البيانات:</strong>
            <div style={{ fontSize: "0.78rem", marginTop: "0.25rem" }}>
              {ops.warnings.join(" • ")}
            </div>
          </div>
        </div>
      ) : null}

      {/* ── 1) Recent Orders & InstaPay Confirmation ───────────── */}
      <section className="card" aria-label="أحدث الطلبات">
        <div className="card-header">
          <div>
            <h2 className="card-title">🧾 أحدث طلبات Ace Gear Store ({ops.recentOrders.length})</h2>
            <p className="card-subtitle">
              التحكم السريع في حالة الطلب والتنفيذ وتأكيد تحويلات InstaPay بالقرش الدقيق (BIGINT
              minor) مع تحديث كاش المتجر تلقائياً
            </p>
          </div>
        </div>

        {ops.recentOrders.length === 0 ? (
          <div className="empty-state">لا توجد طلبات مسجلة حتى الآن.</div>
        ) : (
          <div className="item-list">
            {ops.recentOrders.map((order) => {
              const selectedOrderStatus = orderStatusDrafts[order.id] ?? order.orderStatus;
              const selectedFulfillment = fulfillmentDrafts[order.id] ?? order.fulfillmentStatus;
              const needsInstapay =
                order.paymentMethod === "instapay" && order.paymentStatus !== "paid";
              const isSaving = busyKey === `order-status-${order.id}`;
              const isConfirming = busyKey === `instapay-${order.id}`;

              return (
                <div
                  key={order.id}
                  className={`item-row ${needsInstapay ? "highlight-warn" : ""}`}
                >
                  <div className="item-row-top">
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                        <strong className="tabular">طلب #{order.id}</strong>
                        <span>{order.customerName}</span>
                        <span className="ltr-inline" style={{ fontSize: "0.8rem", color: "#94A3B8" }}>
                          {order.customerPhone}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#94A3B8", marginTop: "0.25rem" }}>
                        المبلغ المطلوب:{" "}
                        <strong className="tabular" style={{ color: "#F8FAFC" }}>
                          {formatEgp(order.expectedAmountMinor)}
                        </strong>
                        {order.discountMinor > 0 ? (
                          <span className="tabular" style={{ color: "#38BDF8", marginInlineStart: "0.45rem" }}>
                            (خصم كسور InstaPay: -{formatEgp(order.discountMinor)})
                          </span>
                        ) : null}
                        {order.createdAt ? (
                          <span style={{ marginInlineStart: "0.6rem", color: "#64748B" }}>
                            • {formatCairoDateTime(order.createdAt)}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="item-controls">
                      <span className={`pill pill-${statusTone(order.paymentStatus)}`}>
                        {order.paymentMethod.toUpperCase()} • {statusLabelAr(order.paymentStatus)}
                      </span>
                      <span className={`pill pill-${statusTone(order.orderStatus)}`}>
                        {statusLabelAr(order.orderStatus)}
                      </span>
                      <span className={`pill pill-${statusTone(order.fulfillmentStatus)}`}>
                        {statusLabelAr(order.fulfillmentStatus)}
                      </span>
                    </div>
                  </div>

                  <div className="item-controls" style={{ justifyContent: "space-between" }}>
                    <div className="item-controls">
                      <select
                        aria-label={`حالة الطلب #${order.id}`}
                        className="field"
                        value={selectedOrderStatus}
                        onChange={(e) =>
                          setOrderStatusDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                      >
                        {ORDER_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            الحالة: {opt.label}
                          </option>
                        ))}
                        {!ORDER_STATUS_OPTIONS.some((o) => o.value === selectedOrderStatus) ? (
                          <option value={selectedOrderStatus}>
                            الحالة: {statusLabelAr(selectedOrderStatus)}
                          </option>
                        ) : null}
                      </select>

                      <select
                        aria-label={`حالة الشحن للطلب #${order.id}`}
                        className="field"
                        value={selectedFulfillment}
                        onChange={(e) =>
                          setFulfillmentDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                      >
                        {FULFILLMENT_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            التنفيذ: {opt.label}
                          </option>
                        ))}
                        {!FULFILLMENT_STATUS_OPTIONS.some((o) => o.value === selectedFulfillment) ? (
                          <option value={selectedFulfillment}>
                            التنفيذ: {statusLabelAr(selectedFulfillment)}
                          </option>
                        ) : null}
                      </select>

                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleOrderStatusSave(order)}
                        disabled={isSaving || busyKey !== null}
                      >
                        {isSaving ? "جارٍ الحفظ..." : "حفظ الحالة"}
                      </button>
                    </div>

                    {needsInstapay ? (
                      <div className="item-controls">
                        <input
                          type="text"
                          className="field"
                          style={{ width: 170 }}
                          placeholder="مرجع التحويل (اختياري)"
                          value={instapayRefs[order.id] ?? ""}
                          onChange={(e) =>
                            setInstapayRefs((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-ok btn-sm"
                          onClick={() => handleConfirmInstapay(order.id, order.expectedAmountMinor)}
                          disabled={isConfirming || busyKey !== null}
                        >
                          {isConfirming ? "جارٍ التأكيد..." : "✓ تأكيد InstaPay ذرياً"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ── 2) Pending InstaPay Proofs & Pending 7oksha Approvals ─ */}
      <div className="grid-2">
        <section className="card" aria-label="إيصالات InstaPay المعلقة">
          <div className="card-header">
            <div>
              <h2 className="card-title">💳 إيصالات InstaPay ({ops.instapayProofs.length})</h2>
              <p className="card-subtitle">مراجعة الإيصالات المرفوعة ومطابقة المرجع والمبلغ</p>
            </div>
          </div>

          {ops.instapayProofs.length === 0 ? (
            <div className="empty-state">لا توجد إيصالات InstaPay معلقة حالياً.</div>
          ) : (
            <div className="item-list">
              {ops.instapayProofs.map((proof) => {
                const isPending =
                  proof.status === "pending" ||
                  proof.status === "under_review" ||
                  proof.status === "submitted";
                const isBusy = proof.orderId ? busyKey === `instapay-${proof.orderId}` : false;
                return (
                  <div
                    key={proof.id}
                    className={`item-row ${isPending ? "highlight-warn" : ""}`}
                  >
                    <div className="item-row-top">
                      <div>
                        <strong className="tabular">
                          {proof.orderId ? `طلب #${proof.orderId}` : `إيصال #${proof.id}`}
                        </strong>
                        {proof.customerName ? <span> • {proof.customerName}</span> : null}
                        <div style={{ fontSize: "0.78rem", color: "#94A3B8", marginTop: "0.2rem" }}>
                          {proof.amountMinor !== null ? (
                            <span className="tabular">{formatEgp(proof.amountMinor)} • </span>
                          ) : null}
                          {proof.referenceId ? (
                            <span className="ltr-inline">Ref: {proof.referenceId}</span>
                          ) : (
                            "بدون رقم مرجع"
                          )}
                        </div>
                      </div>
                      <span className={`pill pill-${statusTone(proof.status)}`}>
                        {statusLabelAr(proof.status)}
                      </span>
                    </div>

                    <div className="item-controls">
                      {proof.receiptUrl ? (
                        <a
                          href={proof.receiptUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-sm"
                        >
                          عرض الإيصال ↗
                        </a>
                      ) : null}
                      {proof.orderId && isPending ? (
                        <button
                          type="button"
                          className="btn btn-ok btn-sm"
                          onClick={() =>
                            handleConfirmInstapay(
                              proof.orderId as number,
                              proof.amountMinor,
                              proof.referenceId
                            )
                          }
                          disabled={isBusy || busyKey !== null}
                        >
                          {isBusy ? "جارٍ الاعتماد..." : "اعتماد الطلب ذرياً"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card" aria-label="موافقات تليجرام المعلقة">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                🛡️ موافقات 7oksha المعلقة ({ops.pendingApprovals.length})
              </h2>
              <p className="card-subtitle">مهام الدفع والردود التي تنتظر قراراً تنفيذياً</p>
            </div>
          </div>

          {ops.pendingApprovals.length === 0 ? (
            <div className="empty-state">لا توجد موافقات معلقة — الطابور نظيف بالكامل.</div>
          ) : (
            <div className="item-list">
              {ops.pendingApprovals.map((item) => (
                <div key={item.id} className="item-row highlight-warn">
                  <div className="item-row-top">
                    <div>
                      <strong style={{ fontSize: "0.86rem" }}>{item.summary}</strong>
                      <div style={{ fontSize: "0.76rem", color: "#94A3B8", marginTop: "0.2rem" }}>
                        {item.amountMinor !== null ? (
                          <span className="tabular">{formatEgp(item.amountMinor)} • </span>
                        ) : null}
                        {item.referenceId ? (
                          <span className="ltr-inline">Ref: {item.referenceId} • </span>
                        ) : null}
                        {formatCairoDateTime(item.createdAt)}
                      </div>
                    </div>
                    <span className="pill pill-warn">{item.taskType}</span>
                  </div>

                  {item.taskType === "confirm_instapay" && item.orderId ? (
                    <div className="item-controls">
                      <button
                        type="button"
                        className="btn btn-ok btn-sm"
                        onClick={() =>
                          handleConfirmInstapay(
                            item.orderId as number,
                            item.amountMinor,
                            item.referenceId
                          )
                        }
                        disabled={busyKey !== null}
                      >
                        ✓ اعتماد InstaPay للطلب #{item.orderId}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ── 3) Quad-State Inventory & Atomic +1 / -1 Controls ──── */}
      <section className="card" aria-label="المخزون والتعديل الذري">
        <div className="card-header">
          <div>
            <h2 className="card-title">📦 المخزون رباعي الحالة ({ops.inventory.length})</h2>
            <p className="card-subtitle">
              تعديل ذري على <code className="ltr-inline">on_hand</code> مع قيد تلقائي في{" "}
              <code className="ltr-inline">inventory_movements</code> وتحديث فوري لكاش المتجر
            </p>
          </div>
        </div>

        <div className="filter-bar">
          <div className="filter-pills">
            <button
              type="button"
              className={`filter-pill ${stockFilter === "all" ? "active" : ""}`}
              onClick={() => setStockFilter("all")}
            >
              الكل ({ops.inventory.length})
            </button>
            <button
              type="button"
              className={`filter-pill ${stockFilter === "low" ? "active" : ""}`}
              onClick={() => setStockFilter("low")}
            >
              نواقص حرجة ({ops.lowStockCount})
            </button>
            <button
              type="button"
              className={`filter-pill ${stockFilter === "out" ? "active" : ""}`}
              onClick={() => setStockFilter("out")}
            >
              نفد المخزون ({ops.outOfStockCount})
            </button>
          </div>

          <input
            type="search"
            className="field"
            style={{ minWidth: 230 }}
            placeholder="بحث باسم المنتج أو SKU أو المقاس..."
            value={stockSearch}
            onChange={(e) => setStockSearch(e.target.value)}
          />
        </div>

        {filteredInventory.length === 0 ? (
          <div className="empty-state">لا توجد منتجات مطابقة للتصفية الحالية.</div>
        ) : (
          <div className="item-list">
            {filteredInventory.map((item) => {
              const rowId = `${item.productId}-${item.variantId ?? "base"}`;
              const isOut = item.available <= 0;
              const isLow = item.isLowStock && !isOut;
              const incBusy = busyKey === `stock-${rowId}-1`;
              const decBusy = busyKey === `stock-${rowId}--1`;

              return (
                <div
                  key={rowId}
                  className={`item-row ${
                    isOut ? "highlight-danger" : isLow ? "highlight-warn" : ""
                  }`}
                >
                  <div className="item-row-top">
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                        <strong>{item.titleAr}</strong>
                        <span className="pill">{item.label}</span>
                        <span className="ltr-inline" style={{ fontSize: "0.75rem", color: "#64748B" }}>
                          {item.sku}
                        </span>
                      </div>
                      <div className="stock-quad" style={{ marginTop: "0.45rem" }}>
                        <span
                          className={`pill ${
                            isOut ? "pill-danger" : isLow ? "pill-warn" : "pill-ok"
                          } tabular`}
                        >
                          متاح: {item.available}
                        </span>
                        <span className="stock-chip tabular">
                          فعلي (on_hand): <strong>{item.onHand}</strong>
                        </span>
                        <span className="stock-chip tabular">
                          محجوز: <strong>{item.reserved}</strong>
                        </span>
                        <span className="stock-chip tabular">
                          فحص: <strong>{item.quarantined}</strong>
                        </span>
                        <span className="stock-chip tabular">
                          السعر: <strong>{formatEgp(item.priceMinor)}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="item-controls">
                      <button
                        type="button"
                        className="btn btn-ok btn-icon-sq tabular"
                        title="إضافة +1 للمخزون الفعلي"
                        aria-label={`زيادة مخزون ${item.titleAr} بمقدار 1`}
                        onClick={() => handleStockAdjust(item, 1)}
                        disabled={busyKey !== null}
                      >
                        {incBusy ? "…" : "+1"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-icon-sq tabular"
                        title="خصم -1 من المخزون الفعلي"
                        aria-label={`تقليل مخزون ${item.titleAr} بمقدار 1`}
                        onClick={() => handleStockAdjust(item, -1)}
                        disabled={item.available <= 0 || busyKey !== null}
                      >
                        {decBusy ? "…" : "-1"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ── 4) C2B Sell Requests & Return Requests ────────────── */}
      <div className="grid-2">
        <section className="card" aria-label="طلبات بيع المستعمل C2B">
          <div className="card-header">
            <div>
              <h2 className="card-title">🎾 طلبات بيع المستعمل C2B ({ops.sellRequests.length})</h2>
              <p className="card-subtitle">مراجعة وتحديث حالات عروض بيع المعدات المستعملة</p>
            </div>
          </div>

          {ops.sellRequests.length === 0 ? (
            <div className="empty-state">لا توجد طلبات بيع مستعمل حالياً.</div>
          ) : (
            <div className="item-list">
              {ops.sellRequests.map((item) => {
                const draftKey = `${item.table}:${item.id}`;
                const selectedStatus = requestStatusDrafts[draftKey] ?? item.status;
                const isBusy = busyKey === draftKey;

                return (
                  <div key={draftKey} className="item-row">
                    <div className="item-row-top">
                      <div>
                        <strong className="tabular">
                          #{item.id} • {item.title}
                        </strong>
                        <div style={{ fontSize: "0.78rem", color: "#94A3B8", marginTop: "0.2rem" }}>
                          {item.customerName}
                          {item.customerPhone ? (
                            <span className="ltr-inline" style={{ marginInlineStart: "0.4rem" }}>
                              ({item.customerPhone})
                            </span>
                          ) : null}
                          {item.amountMinor !== null ? (
                            <span className="tabular" style={{ marginInlineStart: "0.45rem", color: "#F8FAFC" }}>
                              • {formatEgp(item.amountMinor)}
                            </span>
                          ) : null}
                        </div>
                        {item.subtitle ? (
                          <div style={{ fontSize: "0.78rem", color: "#64748B", marginTop: "0.18rem" }}>
                            {item.subtitle}
                          </div>
                        ) : null}
                      </div>
                      <span className={`pill pill-${statusTone(item.status)}`}>
                        {statusLabelAr(item.status)}
                      </span>
                    </div>

                    <div className="item-controls">
                      <select
                        aria-label={`حالة طلب البيع #${item.id}`}
                        className="field"
                        value={selectedStatus}
                        onChange={(e) =>
                          setRequestStatusDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                        }
                      >
                        {SELL_REQUEST_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                        {!SELL_REQUEST_STATUS_OPTIONS.some((o) => o.value === selectedStatus) ? (
                          <option value={selectedStatus}>{statusLabelAr(selectedStatus)}</option>
                        ) : null}
                      </select>

                      <input
                        type="text"
                        className="field"
                        style={{ flex: 1, minWidth: 130 }}
                        placeholder="ملاحظة إدارية (اختياري)"
                        value={requestNoteDrafts[draftKey] ?? ""}
                        onChange={(e) =>
                          setRequestNoteDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                        }
                      />

                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleRequestUpdate(item)}
                        disabled={isBusy || busyKey !== null}
                      >
                        {isBusy ? "جارٍ..." : "تحديث"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card" aria-label="طلبات الاسترجاع والفحص">
          <div className="card-header">
            <div>
              <h2 className="card-title">↩️ المرتجعات والفحص ({ops.returnRequests.length})</h2>
              <p className="card-subtitle">إدارة حالات الاسترجاع والـ Quarantine وإعادة التوريد</p>
            </div>
          </div>

          {ops.returnRequests.length === 0 ? (
            <div className="empty-state">لا توجد طلبات استرجاع مسجلة حالياً.</div>
          ) : (
            <div className="item-list">
              {ops.returnRequests.map((item) => {
                const draftKey = `${item.table}:${item.id}`;
                const selectedStatus = requestStatusDrafts[draftKey] ?? item.status;
                const isBusy = busyKey === draftKey;

                return (
                  <div key={draftKey} className="item-row">
                    <div className="item-row-top">
                      <div>
                        <strong className="tabular">
                          #{item.id} {item.orderId ? `(طلب #${item.orderId})` : ""} • {item.title}
                        </strong>
                        <div style={{ fontSize: "0.78rem", color: "#94A3B8", marginTop: "0.2rem" }}>
                          {item.customerName}
                          {item.customerPhone ? (
                            <span className="ltr-inline" style={{ marginInlineStart: "0.4rem" }}>
                              ({item.customerPhone})
                            </span>
                          ) : null}
                        </div>
                        {item.subtitle ? (
                          <div style={{ fontSize: "0.78rem", color: "#64748B", marginTop: "0.18rem" }}>
                            {item.subtitle}
                          </div>
                        ) : null}
                      </div>
                      <span className={`pill pill-${statusTone(item.status)}`}>
                        {statusLabelAr(item.status)}
                      </span>
                    </div>

                    <div className="item-controls">
                      <select
                        aria-label={`حالة طلب الاسترجاع #${item.id}`}
                        className="field"
                        value={selectedStatus}
                        onChange={(e) =>
                          setRequestStatusDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                        }
                      >
                        {RETURN_REQUEST_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                        {!RETURN_REQUEST_STATUS_OPTIONS.some((o) => o.value === selectedStatus) ? (
                          <option value={selectedStatus}>{statusLabelAr(selectedStatus)}</option>
                        ) : null}
                      </select>

                      <input
                        type="text"
                        className="field"
                        style={{ flex: 1, minWidth: 130 }}
                        placeholder="ملاحظة الفحص (اختياري)"
                        value={requestNoteDrafts[draftKey] ?? ""}
                        onChange={(e) =>
                          setRequestNoteDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                        }
                      />

                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleRequestUpdate(item)}
                        disabled={isBusy || busyKey !== null}
                      >
                        {isBusy ? "جارٍ..." : "تحديث"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
