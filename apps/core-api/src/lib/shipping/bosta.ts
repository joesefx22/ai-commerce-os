import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { ShipmentOutcome, ShippingOrderInfo } from "./types";

export async function createBostaShipment(info: ShippingOrderInfo): Promise<ShipmentOutcome> {
  const bostaKey = process.env.BOSTA_API_KEY?.trim();
  if (!bostaKey) {
    throw new Error("BOSTA_API_KEY is missing");
  }

  const addr = info.shippingAddress || {};
  const cod = Math.max(0, Number(info.codAmountEgp ?? 0));
  const nameParts = info.customerName.trim().split(/\s+/);
  const firstName = nameParts[0] || "Customer";
  const lastName = nameParts.slice(1).join(" ") || "AceGear";

  const payload = {
    type: 10,
    specs: {
      packageDetails: {
        itemsCount: 1,
        description: `Ace Gear Store Order #${info.orderId}`,
      },
    },
    cod,
    dropOffAddress: {
      city: addr.governorateName || addr.city || "Cairo",
      firstLine: addr.addressLine1 || "Address pending confirmation",
      secondLine: addr.addressLine2 || "",
    },
    receiver: {
      firstName,
      lastName,
      phone: info.customerPhone,
    },
    businessReference: `ACE-${info.orderId}`,
    notes: addr.notes || (cod === 0 ? "Prepaid via InstaPay - Do not collect cash" : "COD Order"),
  };

  const res = await fetch("https://app.bosta.co/api/v2/deliveries", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: bostaKey,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`Bosta API HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
  }

  const data = await res.json();
  const trackingNumber = String(
    data?.trackingNumber || data?.data?.trackingNumber || `BOSTA-${info.orderId}`
  );
  const bostaId = String(data?._id || data?.data?._id || "");

  const db = getSupabaseAdmin();
  let dbWarn = "";
  if (db) {
    const { error } = await db.from("shipments").insert({
      order_id: info.orderId,
      provider: "bosta",
      tracking_number: trackingNumber,
      provider_reference: bostaId || null,
      status: "pending",
      cod_expected_minor: Math.round(cod * 100),
      cod_settled_minor: 0,
    });
    if (error) {
      console.error("Failed inserting Bosta shipment:", error.message);
      dbWarn = ` (تنبيه: تعذر حفظ الشحنة في قاعدة البيانات: ${error.message})`;
    }
  }

  return {
    provider: "bosta",
    trackingNumber,
    note: `تم إصدار بوليصة Bosta أوتوماتيك برقم تتبع: ${trackingNumber} (تحصيل: ${cod} ج.م).${dbWarn}`,
  };
}
