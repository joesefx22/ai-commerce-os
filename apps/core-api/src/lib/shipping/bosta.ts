import { getSupabaseAdmin } from "@/lib/db/supabase";

export interface ShippingOrderInfo {
  orderId: number;
  customerName: string;
  customerPhone: string;
  shippingAddress: {
    governorateName?: string;
    governorateCode?: string;
    city?: string | null;
    addressLine1?: string;
    addressLine2?: string | null;
    notes?: string | null;
  } | null;
}

export interface ShipmentOutcome {
  provider: "bosta" | "manual";
  trackingNumber: string;
  note: string;
}

export async function createPrepaidShipment(info: ShippingOrderInfo): Promise<ShipmentOutcome> {
  const db = getSupabaseAdmin();
  const bostaKey = process.env.BOSTA_API_KEY?.trim();
  const addr = info.shippingAddress || {};

  // لو مفتاح Bosta غير مضاف بعد، نجهز شحنة يدوية وننبهك
  if (!bostaKey) {
    const manualTracking = `ACE-PREPAID-${info.orderId}`;
    if (db) {
      await db.from("shipments").insert({
        order_id: info.orderId,
        provider: "manual",
        tracking_number: manualTracking,
        status: "pending",
        cod_expected_minor: 0,
        cod_settled_minor: 0,
      });
    }
    return {
      provider: "manual",
      trackingNumber: manualTracking,
      note: "تم تجهيز الشحنة بوضع Manual (أضف BOSTA_API_KEY في Vercel لإصدار بوالص Bosta تلقائياً).",
    };
  }

  // استدعاء Bosta API الرسمي بقيمة تحصيل COD = 0 (مدفوع مسبقاً بـ InstaPay)
  const nameParts = info.customerName.trim().split(/\s+/);
  const firstName = nameParts[0] || "Customer";
  const lastName = nameParts.slice(1).join(" ") || "AceGear";

  const payload = {
    type: 10, // Package Delivery
    specs: {
      packageDetails: {
        itemsCount: 1,
        description: `Ace Gear Store Order #${info.orderId}`,
      },
    },
    cod: 0,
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
    notes: addr.notes || "Prepaid via InstaPay - Do not collect cash",
  };

  const res = await fetch("https://app.bosta.co/api/v2/deliveries", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: bostaKey,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 250);
    throw new Error(`Bosta API HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const trackingNumber = String(data?.trackingNumber || data?.data?.trackingNumber || `BOSTA-${info.orderId}`);
  const bostaId = String(data?._id || data?.data?._id || "");

  if (db) {
    await db.from("shipments").insert({
      order_id: info.orderId,
      provider: "bosta",
      tracking_number: trackingNumber,
      provider_reference: bostaId || null,
      status: "pending",
      cod_expected_minor: 0,
      cod_settled_minor: 0,
    });
  }

  return {
    provider: "bosta",
    trackingNumber,
    note: `تم إصدار بوليصة Bosta أوتوماتيك برقم تتبع: ${trackingNumber} (تحصيل: 0 ج.م).`,
  };
}
