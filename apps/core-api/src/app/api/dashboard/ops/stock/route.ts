import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { revalidateAceGearStore } from "@/lib/integrations/store-revalidate";
import { isMissingRpcError } from "@/lib/ops/dashboard-data";
import { requireDashboardSession } from "@/lib/security/dashboard-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireDashboardSession();
  if (!auth.ok) return auth.response;

  let body: {
    productId?: unknown;
    variantId?: unknown;
    delta?: unknown;
    reason?: unknown;
    idempotencyKey?: unknown;
    productSlug?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة الطلب غير صالحة." }, { status: 400 });
  }

  const productId = Number(body.productId);
  const variantId =
    body.variantId === null || body.variantId === undefined || body.variantId === ""
      ? null
      : Number(body.variantId);
  const delta = Number(body.delta);

  if (!Number.isInteger(productId) || productId <= 0) {
    return NextResponse.json({ ok: false, error: "productId غير صالح." }, { status: 400 });
  }
  if (variantId !== null && (!Number.isInteger(variantId) || variantId <= 0)) {
    return NextResponse.json({ ok: false, error: "variantId غير صالح." }, { status: 400 });
  }
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 500) {
    return NextResponse.json(
      { ok: false, error: "قيمة التعديل (delta) يجب أن تكون رقماً صحيحاً غير صفري (بين -500 و 500)." },
      { status: 400 }
    );
  }

  const reason =
    typeof body.reason === "string" && body.reason.trim()
      ? body.reason.trim().slice(0, 200)
      : delta > 0
        ? "توريد سريع من لوحة العمليات"
        : "تسوية مخزون من لوحة العمليات";

  const idempotencyKey =
    typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 120)
      : `dash_stock_${productId}_${variantId ?? "base"}_${delta}_${randomUUID()}`;

  const db = getSupabaseAdmin();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Supabase غير متصل." }, { status: 500 });
  }

  const { data, error } = await db.rpc("ops_adjust_stock_atomic", {
    p_product_id: productId,
    p_variant_id: variantId,
    p_delta: delta,
    p_reason: reason,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    if (isMissingRpcError(error, "ops_adjust_stock_atomic")) {
      return NextResponse.json(
        {
          ok: false,
          rpcMissing: true,
          error:
            "دالة تعديل المخزون الذرية (ops_adjust_stock_atomic) غير مفعّلة بعد — شغّل ملف studio/sql/005_ops_dashboard_rpcs.sql في Supabase SQL Editor.",
        },
        { status: 503 }
      );
    }
    const isDomainErr = error.code === "22023" || error.code === "23514" || error.code === "P0002";
    if (!isDomainErr) {
      console.error("ops_adjust_stock_atomic failed:", error.code, error.message);
      return NextResponse.json(
        { ok: false, error: "تعذّر تعديل المخزون بسبب خطأ داخلي في قاعدة البيانات." },
        { status: 500 }
      );
    }
    return NextResponse.json(
      { ok: false, error: `تعذّر تعديل المخزون: ${error.message}` },
      { status: 400 }
    );
  }

  const rpcPayload = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const slugCandidate =
    (typeof rpcPayload.slug === "string" && rpcPayload.slug.trim()) ||
    (typeof body.productSlug === "string" && body.productSlug.trim()) ||
    "";

  let revalidation: { ok: boolean; skipped?: boolean; error?: string } = {
    ok: false,
    skipped: true,
  };
  try {
    revalidation = await revalidateAceGearStore({
      event: "dashboard_stock_adjusted",
      productSlugs: slugCandidate ? [slugCandidate] : [],
    });
  } catch (revalErr) {
    console.warn(
      "Dashboard stock storefront revalidation failed:",
      revalErr instanceof Error ? revalErr.message : String(revalErr)
    );
  }

  return NextResponse.json({
    ok: true,
    result: rpcPayload,
    revalidation,
    message: `تم تعديل المخزون بنجاح (${delta > 0 ? `+${delta}` : delta}) — المتاح الآن: ${
      rpcPayload.available ?? "—"
    }.`,
  });
}
