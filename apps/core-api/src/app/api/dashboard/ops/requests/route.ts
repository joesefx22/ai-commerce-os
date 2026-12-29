import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { revalidateAceGearStore } from "@/lib/integrations/store-revalidate";
import { isMissingRpcError } from "@/lib/ops/dashboard-data";
import { requireDashboardSession } from "@/lib/security/dashboard-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_REQUEST_STATUSES: Record<"sell_requests" | "return_requests", Set<string>> = {
  sell_requests: new Set([
    "submitted",
    "under_review",
    "offer_sent",
    "accepted",
    "item_received",
    "inspected",
    "ownership_transferred",
    "payout_pending",
    "completed",
    "rejected",
    "cancelled",
  ]),
  return_requests: new Set([
    "requested",
    "pending",
    "under_review",
    "approved",
    "item_received",
    "inspected",
    "refunded",
    "completed",
    "rejected",
    "cancelled",
  ]),
};

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireDashboardSession();
  if (!auth.ok) return auth.response;

  let body: {
    table?: unknown;
    id?: unknown;
    status?: unknown;
    notes?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة الطلب غير صالحة." }, { status: 400 });
  }

  const table = String(body.table || "").trim();
  if (table !== "sell_requests" && table !== "return_requests") {
    return NextResponse.json(
      { ok: false, error: "الجدول غير مسموح. المسموح فقط: sell_requests أو return_requests." },
      { status: 400 }
    );
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ ok: false, error: "معرّف الطلب غير صالح." }, { status: 400 });
  }

  const status = String(body.status || "").trim().toLowerCase();
  if (!status) {
    return NextResponse.json({ ok: false, error: "الحالة الجديدة مطلوبة." }, { status: 400 });
  }
  if (!ALLOWED_REQUEST_STATUSES[table].has(status)) {
    return NextResponse.json(
      { ok: false, error: `الحالة "${status}" غير مسموحة لجدول ${table}.` },
      { status: 400 }
    );
  }

  const notes =
    typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 500) : null;

  const db = getSupabaseAdmin();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Supabase غير متصل." }, { status: 500 });
  }

  const { data, error: rpcErr } = await db.rpc("ops_update_request_status", {
    p_table: table,
    p_id: id,
    p_status: status,
    p_notes: notes,
  });

  if (rpcErr) {
    if (isMissingRpcError(rpcErr, "ops_update_request_status")) {
      return NextResponse.json(
        {
          ok: false,
          rpcMissing: true,
          error:
            "دالة تحديث طلبات البيع والمرتجعات (ops_update_request_status) غير مفعّلة بعد — شغّل ملف studio/sql/005_ops_dashboard_rpcs.sql في Supabase SQL Editor.",
        },
        { status: 503 }
      );
    }
    const isDomainErr =
      rpcErr.code === "22023" || rpcErr.code === "23514" || rpcErr.code === "P0002";
    if (!isDomainErr) {
      console.error(`ops_update_request_status failed (${table}#${id}):`, rpcErr.code, rpcErr.message);
      return NextResponse.json(
        { ok: false, error: `تعذّر تحديث الطلب #${id} بسبب خطأ في قاعدة البيانات.` },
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
    revalidation = await revalidateAceGearStore({
      event: table === "return_requests" ? "dashboard_return_updated" : "dashboard_sell_request_updated",
    });
  } catch (revalErr) {
    console.warn(
      "Dashboard request storefront revalidation failed:",
      revalErr instanceof Error ? revalErr.message : String(revalErr)
    );
  }

  return NextResponse.json({
    ok: true,
    result: data,
    revalidation,
    message: `تم تحديث حالة ${table === "sell_requests" ? "طلب البيع" : "طلب الاسترجاع"} #${id} إلى (${status}).`,
  });
}
