import { NextRequest, NextResponse } from "next/server";
import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";
import { revalidateAceGearStore } from "@/lib/integrations/store-revalidate";
import { isMissingRpcError } from "@/lib/ops/dashboard-data";
import { requireDashboardSession } from "@/lib/security/dashboard-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_ORDER_STATUSES = new Set([
  "pending_confirmation",
  "confirmed",
  "processing",
  "delivered",
  "completed",
  "cancelled",
  "exception",
]);

const ALLOWED_FULFILLMENT_STATUSES = new Set([
  "unfulfilled",
  "preparing",
  "shipped",
  "delivered",
  "returned",
  "cancelled",
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireDashboardSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const orderId = Number(id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return NextResponse.json({ ok: false, error: "رقم الطلب غير صالح." }, { status: 400 });
  }

  let body: {
    action?: unknown;
    referenceId?: unknown;
    amountMinor?: unknown;
    orderStatus?: unknown;
    fulfillmentStatus?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة الطلب غير صالحة." }, { status: 400 });
  }

  const action = String(body.action || "").trim();
  const db = getSupabaseAdmin();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Supabase غير متصل." }, { status: 500 });
  }

  if (action === "confirm_instapay") {
    let amountMinor =
      body.amountMinor !== undefined && body.amountMinor !== null && body.amountMinor !== ""
        ? Number(body.amountMinor)
        : NaN;

    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      const { data: orderRow, error: lookupErr } = await db
        .from("v_ops_recent_orders")
        .select("expected_amount_minor, total_minor")
        .eq("id", orderId)
        .maybeSingle();

      if (lookupErr) {
        console.error(`Order lookup failed for #${orderId}:`, lookupErr.message);
        return NextResponse.json(
          { ok: false, error: "تعذّر قراءة بيانات الطلب حالياً." },
          { status: 500 }
        );
      }
      if (!orderRow) {
        return NextResponse.json({ ok: false, error: "الطلب غير موجود." }, { status: 404 });
      }
      const o = orderRow as { expected_amount_minor?: unknown; total_minor?: unknown };
      amountMinor = Number(o.expected_amount_minor ?? o.total_minor ?? 0);
    }

    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      return NextResponse.json(
        { ok: false, error: "تعذّر تحديد المبلغ الصحيح بالقرش لهذا الطلب." },
        { status: 400 }
      );
    }

    const referenceId =
      typeof body.referenceId === "string" && body.referenceId.trim()
        ? body.referenceId.trim().slice(0, 100)
        : `DASH-${orderId}-${Date.now()}`;

    const { data: confirmed, error: rpcErr } = await db.rpc("confirm_instapay_order_atomic", {
      p_order_id: orderId,
      p_reference_id: referenceId,
      p_amount_minor: amountMinor,
    });

    if (rpcErr) {
      return NextResponse.json(
        { ok: false, error: `فشل تأكيد InstaPay للطلب #${orderId}: ${rpcErr.message}` },
        { status: 400 }
      );
    }

    // Best-effort: mark any matching pending approval resolved
    try {
      const { data: pendingRows } = await db
        .from("ops_pending_approvals")
        .select("id, payload")
        .eq("status", "pending")
        .eq("task_type", "confirm_instapay")
        .limit(20);

      for (const row of (pendingRows || []) as Array<{
        id: string;
        payload?: { order_id?: unknown };
      }>) {
        if (Number(row.payload?.order_id) === orderId) {
          const { error: apprErr } = await db
            .from("ops_pending_approvals")
            .update({ status: "approved", resolved_at: new Date().toISOString() })
            .eq("id", row.id);
          if (apprErr) console.error("Failed resolving pending approval:", apprErr.message);
        }
      }
    } catch (syncErr) {
      console.warn("Pending approval sync skipped:", syncErr);
    }

    let revalidation: { ok: boolean; skipped?: boolean; error?: string } = {
      ok: false,
      skipped: true,
    };
    try {
      revalidation = await revalidateAceGearStore({ event: "dashboard_instapay_confirmed" });
    } catch (revalErr) {
      console.warn(
        "Dashboard InstaPay storefront revalidation failed:",
        revalErr instanceof Error ? revalErr.message : String(revalErr)
      );
    }

    return NextResponse.json({
      ok: true,
      action: "confirm_instapay",
      orderId,
      referenceId,
      amountMinor,
      confirmed,
      revalidation,
      message: `تم تأكيد تحويل InstaPay للطلب #${orderId} بمبلغ ${formatEgpFromMinor(amountMinor)} ج.م.`,
    });
  }

  if (action === "update_status") {
    const orderStatus =
      typeof body.orderStatus === "string" && body.orderStatus.trim()
        ? body.orderStatus.trim().toLowerCase()
        : null;
    const fulfillmentStatus =
      typeof body.fulfillmentStatus === "string" && body.fulfillmentStatus.trim()
        ? body.fulfillmentStatus.trim().toLowerCase()
        : null;

    if (!orderStatus && !fulfillmentStatus) {
      return NextResponse.json(
        { ok: false, error: "يرجى تحديد حالة الطلب أو حالة التنفيذ." },
        { status: 400 }
      );
    }

    if (orderStatus && !ALLOWED_ORDER_STATUSES.has(orderStatus)) {
      return NextResponse.json(
        { ok: false, error: `حالة الطلب "${orderStatus}" غير مدعومة.` },
        { status: 400 }
      );
    }

    if (fulfillmentStatus && !ALLOWED_FULFILLMENT_STATUSES.has(fulfillmentStatus)) {
      return NextResponse.json(
        { ok: false, error: `حالة التنفيذ "${fulfillmentStatus}" غير مدعومة.` },
        { status: 400 }
      );
    }

    const { data, error: rpcErr } = await db.rpc("ops_update_order_ops_status", {
      p_order_id: orderId,
      p_order_status: orderStatus,
      p_fulfillment_status: fulfillmentStatus,
    });

    if (rpcErr) {
      if (isMissingRpcError(rpcErr, "ops_update_order_ops_status")) {
        return NextResponse.json(
          {
            ok: false,
            rpcMissing: true,
            error:
              "دالة تحديث حالة الطلب (ops_update_order_ops_status) غير مفعّلة بعد — شغّل ملف studio/sql/005_ops_dashboard_rpcs.sql في Supabase SQL Editor.",
          },
          { status: 503 }
        );
      }
      const isDomainErr =
        rpcErr.code === "22023" || rpcErr.code === "23514" || rpcErr.code === "P0002";
      if (!isDomainErr) {
        console.error(`ops_update_order_ops_status failed (#${orderId}):`, rpcErr.code, rpcErr.message);
        return NextResponse.json(
          { ok: false, error: `تعذّر تحديث حالة الطلب #${orderId} بسبب خطأ في قاعدة البيانات.` },
          { status: 500 }
        );
      }
      return NextResponse.json(
        { ok: false, error: rpcErr.message },
        { status: 400 }
      );
    }

    let revalidation: { ok: boolean; skipped?: boolean; error?: string } = {
      ok: false,
      skipped: true,
    };
    try {
      revalidation = await revalidateAceGearStore({ event: "dashboard_order_status_updated" });
    } catch (revalErr) {
      console.warn(
        "Dashboard order status storefront revalidation failed:",
        revalErr instanceof Error ? revalErr.message : String(revalErr)
      );
    }

    return NextResponse.json({
      ok: true,
      action: "update_status",
      orderId,
      result: data,
      revalidation,
      message: `تم تحديث حالة الطلب #${orderId} بنجاح.`,
    });
  }

  return NextResponse.json(
    { ok: false, error: "إجراء غير مدعوم. القيم المسموحة: confirm_instapay | update_status." },
    { status: 400 }
  );
}
