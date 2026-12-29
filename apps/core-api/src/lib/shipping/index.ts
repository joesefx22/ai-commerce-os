import { getSupabaseAdmin } from "@/lib/db/supabase";
import { createBostaShipment } from "./bosta";
import { createJtShipment } from "./jt";
import type { ShipmentOutcome, ShippingOrderInfo, ShippingProviderMode } from "./types";

export type { ShipmentOutcome, ShippingOrderInfo, ShippingProviderMode };

function isGreaterCairo(addr: ShippingOrderInfo["shippingAddress"]): boolean {
  const code = (addr?.governorateCode || "").toUpperCase();
  const name = `${addr?.governorateName || ""} ${addr?.city || ""}`.toLowerCase();
  if (code === "CAI" || code === "GIZ") return true;
  return /(cairo|giza|قاهرة|القاهرة|جيزة|الجيزة|مقطم|المقطم|معادي|المعادي|مدينة نصر|أكتوبر|التجمع|الشيخ زايد)/i.test(name);
}

export function getShippingMode(): ShippingProviderMode {
  const raw = (process.env.SHIPPING_PROVIDER || "auto").trim().toLowerCase();
  if (raw === "bosta" || raw === "jt" || raw === "manual" || raw === "auto") return raw;
  return "auto";
}

async function createManualFallback(info: ShippingOrderInfo, reason: string): Promise<ShipmentOutcome> {
  const cod = Math.max(0, Number(info.codAmountEgp ?? 0));
  const manualTracking = `ACE-PREPAID-${info.orderId}`;
  const db = getSupabaseAdmin();
  let dbWarn = "";
  if (db) {
    const { error } = await db.from("shipments").insert({
      order_id: info.orderId,
      provider: "manual",
      tracking_number: manualTracking,
      status: "pending",
      cod_expected_minor: Math.round(cod * 100),
      cod_settled_minor: 0,
    });
    if (error) {
      console.error("Failed inserting manual shipment:", error.message);
      dbWarn = ` (تنبيه: تعذر حفظ الشحنة في قاعدة البيانات: ${error.message})`;
    }
  }
  return {
    provider: "manual",
    trackingNumber: manualTracking,
    note: `تم تسجيل الشحنة بوضع Manual (${reason}).${dbWarn}`,
  };
}

/**
 * Smart Dual Shipping Router:
 * - auto: القاهرة والجيزة -> Bosta | باقي المحافظات -> J&T Express (مع Fallback تلقائي للبديل المتاح)
 * - bosta: Bosta فقط
 * - jt: J&T Express فقط
 * - manual: تسجيل يدوي لحين إضافة مفاتيح الشحن
 */
export async function createPrepaidShipment(info: ShippingOrderInfo): Promise<ShipmentOutcome> {
  const mode = getShippingMode();
  const hasBosta = Boolean(process.env.BOSTA_API_KEY?.trim());
  const hasJt = Boolean(process.env.JT_API_KEY?.trim());

  if (mode === "manual" || (!hasBosta && !hasJt)) {
    return createManualFallback(
      info,
      "أضف BOSTA_API_KEY و/أو JT_API_KEY في Vercel لتفعيل الإصدار التلقائي"
    );
  }

  // تحديد الترتيب المفضّل للشركات حسب الوضع والمحافظة
  let orderOfProviders: Array<"bosta" | "jt"> = [];
  if (mode === "bosta") {
    orderOfProviders = hasBosta ? ["bosta"] : [];
  } else if (mode === "jt") {
    orderOfProviders = hasJt ? ["jt"] : [];
  } else {
    // وضع auto الذكي
    const preferBosta = isGreaterCairo(info.shippingAddress);
    if (preferBosta) {
      if (hasBosta) orderOfProviders.push("bosta");
      if (hasJt) orderOfProviders.push("jt");
    } else {
      if (hasJt) orderOfProviders.push("jt");
      if (hasBosta) orderOfProviders.push("bosta");
    }
  }

  const errors: string[] = [];
  for (const prov of orderOfProviders) {
    try {
      return prov === "bosta"
        ? await createBostaShipment(info)
        : await createJtShipment(info);
    } catch (err) {
      errors.push(`${prov}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return createManualFallback(info, `تعذر الاتصال بشركة الشحن (${errors.join(" | ")})`);
}
