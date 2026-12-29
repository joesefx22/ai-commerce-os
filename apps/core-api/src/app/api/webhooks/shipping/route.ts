import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { isAuthorizedMonitoringRequest } from "@/lib/security/auth";
import { getAdminChatId, sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function mapToShipmentStatus(rawState: string): string | null {
  const s = rawState.toLowerCase();
  if (/(delivered|signed|45|تم التسليم)/.test(s)) return "delivered";
  if (/(return|rto|46|60|مرتجع)/.test(s)) return "returned";
  if (/(cancel|terminated|48|ملغي)/.test(s)) return "cancelled";
  if (/(out.?for.?delivery|41|خرج للتسليم)/.test(s)) return "out_for_delivery";
  if (/(transit|hub|24|30|في الطريق)/.test(s)) return "in_transit";
  if (/(picked|20|21|تم الاستلام)/.test(s)) return "picked_up";
  return null;
}

export async function POST(req: NextRequest) {
  if (
    !isAuthorizedMonitoringRequest(req, {
      allowQuerySecret: true,
      extraEnvKeys: ["SHIPPING_WEBHOOK_SECRET"],
    })
  ) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const providerParam = (req.nextUrl.searchParams.get("provider") || "bosta").toLowerCase();
  const provider = providerParam === "jt" ? "jt" : "bosta";

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  // استخراج رقم التتبع والحالة سواء من صيغة Bosta أو صيغة J&T
  const trackingNumber = String(
    body.trackingNumber ||
      body.billCode ||
      (body.data as Record<string, unknown> | undefined)?.billCode ||
      ""
  ).trim();

  const rawState = String(
    body.state ||
      body.status ||
      body.scanType ||
      (body.data as Record<string, unknown> | undefined)?.scanType ||
      ""
  ).trim();

  if (!trackingNumber || !rawState) {
    return NextResponse.json({ ok: false, error: "Missing trackingNumber or status" }, { status: 400 });
  }

  const mappedStatus = mapToShipmentStatus(rawState);
  const db = getSupabaseAdmin();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Supabase not configured" }, { status: 500 });
  }

  const { data: shipment } = await db
    .from("shipments")
    .select("id, order_id, status")
    .eq("tracking_number", trackingNumber)
    .maybeSingle();

  if (!shipment) {
    return NextResponse.json({ ok: true, ignored: true, reason: "Unknown tracking number" });
  }

  if (mappedStatus && mappedStatus !== shipment.status) {
    const { error: shipUpdateErr } = await db
      .from("shipments")
      .update({ status: mappedStatus, updated_at: new Date().toISOString() })
      .eq("id", shipment.id);
    if (shipUpdateErr) {
      console.error("Shipping webhook failed updating shipment:", shipUpdateErr.message);
    }

    const orderFulfillment =
      mappedStatus === "delivered"
        ? "delivered"
        : mappedStatus === "returned"
          ? "returned"
          : mappedStatus === "picked_up" || mappedStatus === "in_transit" || mappedStatus === "out_for_delivery"
            ? "shipped"
            : null;

    if (orderFulfillment) {
      const { error: orderUpdateErr } = await db
        .from("orders")
        .update({ fulfillment_status: orderFulfillment, updated_at: new Date().toISOString() })
        .eq("id", shipment.order_id);
      if (orderUpdateErr) {
        console.error("Shipping webhook failed updating order:", orderUpdateErr.message);
      }
    }

    const adminChatId = getAdminChatId();
    if (adminChatId) {
      const icon = mappedStatus === "delivered" ? "✅" : mappedStatus === "returned" ? "↩️" : "🚚";
      await sendTelegramMessage(
        adminChatId,
        `${icon} تحديث شحنة (${provider.toUpperCase()})\n• الطلب: #${shipment.order_id}\n• رقم التتبع: ${trackingNumber}\n• الحالة الجديدة: ${mappedStatus}`
      );
    }
  }

  return NextResponse.json({ ok: true, provider, trackingNumber, mappedStatus });
}
