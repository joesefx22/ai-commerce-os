import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { ShipmentOutcome, ShippingOrderInfo } from "./types";

function computeJtDigest(bizContent: string, privateKey: string): string {
  return createHash("md5")
    .update(bizContent + privateKey, "utf8")
    .digest("base64");
}

export async function createJtShipment(info: ShippingOrderInfo): Promise<ShipmentOutcome> {
  const apiKey = process.env.JT_API_KEY?.trim();
  const baseUrl = (process.env.JT_BASE_URL || "https://openapi.jtexpress-eg.com/webopenplatformapi/api").replace(/\/+$/, "");
  if (!apiKey) {
    throw new Error("JT_API_KEY is missing");
  }

  const apiAccount = process.env.JT_API_ACCOUNT?.trim() || "";
  const customerCode = process.env.JT_CUSTOMER_CODE?.trim() || "";
  const addr = info.shippingAddress || {};
  const cod = Math.max(0, Number(info.codAmountEgp ?? 0));

  const orderPayload = {
    customerCode: customerCode || undefined,
    txlogisticId: `ACE-${info.orderId}-${Date.now().toString().slice(-4)}`,
    orderType: "2",
    serviceType: "01",
    deliveryType: "04",
    payType: "PP_PM",
    goodsType: "ITN1",
    totalQuantity: 1,
    weight: 0.5,
    itemsValue: cod > 0 ? cod : 100,
    cashOnDelivery: cod,
    priceCurrency: "EGP",
    remark: addr.notes || (cod === 0 ? "Prepaid via InstaPay - Do not collect cash" : "COD Order"),
    sender: {
      name: process.env.JT_SENDER_NAME || "Ace Gear Store",
      mobile: process.env.JT_SENDER_PHONE || "01000000000",
      prov: "Cairo",
      city: "Cairo",
      area: "Mokattam",
      address: process.env.JT_SENDER_ADDRESS || "Cairo, Egypt",
    },
    receiver: {
      name: info.customerName,
      mobile: info.customerPhone,
      prov: addr.governorateName || "Cairo",
      city: addr.city || addr.governorateName || "Cairo",
      area: addr.city || addr.governorateName || "Cairo",
      address: [addr.addressLine1, addr.addressLine2].filter(Boolean).join(" - ") || "Egypt",
    },
    items: [
      {
        itemName: `Ace Gear Order #${info.orderId}`,
        number: 1,
        itemValue: cod > 0 ? cod : 100,
      },
    ],
  };

  let res: Response;
  if (apiAccount) {
    // J&T Express Official Open API (form-urlencoded + MD5 Base64 digest)
    const bizContent = JSON.stringify(orderPayload);
    const digest = computeJtDigest(bizContent, apiKey);
    const body = new URLSearchParams({ bizContent });

    res = await fetch(`${baseUrl}/order/addOrder`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        apiAccount,
        digest,
        timestamp: String(Date.now()),
      },
      body: body.toString(),
      signal: AbortSignal.timeout(15000),
    });
  } else {
    // REST API mode (لو بتستخدم Integration Key مباشر)
    res = await fetch(`${baseUrl}/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "x-api-key": apiKey,
      },
      body: JSON.stringify(orderPayload),
      signal: AbortSignal.timeout(15000),
    });
  }

  if (!res.ok) {
    throw new Error(`J&T API HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
  }

  const data = await res.json();
  if (data?.code && String(data.code) !== "1" && String(data.code) !== "200") {
    throw new Error(`J&T rejected order: ${data.msg || JSON.stringify(data).slice(0, 180)}`);
  }

  const trackingNumber = String(
    data?.data?.billCode ||
      data?.billCode ||
      data?.trackingNumber ||
      `JT-${info.orderId}`
  );
  const providerRef = String(data?.data?.txlogisticId || orderPayload.txlogisticId);

  const db = getSupabaseAdmin();
  let dbWarn = "";
  if (db) {
    const { error } = await db.from("shipments").insert({
      order_id: info.orderId,
      provider: "jt",
      tracking_number: trackingNumber,
      provider_reference: providerRef,
      status: "pending",
      cod_expected_minor: Math.round(cod * 100),
      cod_settled_minor: 0,
    });
    if (error) {
      console.error("Failed inserting J&T shipment:", error.message);
      dbWarn = ` (تنبيه: تعذر حفظ الشحنة في قاعدة البيانات: ${error.message})`;
    }
  }

  return {
    provider: "jt",
    trackingNumber,
    note: `تم إصدار بوليصة J&T Express أوتوماتيك برقم تتبع: ${trackingNumber} (تحصيل: ${cod} ج.م).${dbWarn}`,
  };
}
