import { createHmac, timingSafeEqual } from "node:crypto";

export type ChannelType = "whatsapp" | "messenger" | "instagram" | "sim";

export function verifyMetaSignature(rawBody: string, header: string | null): boolean {
  const appSecret = process.env.META_APP_SECRET?.trim();
  if (!appSecret) {
    // Fail closed in production so unsigned requests cannot spoof Meta webhooks.
    return process.env.NODE_ENV !== "production";
  }
  if (!header) return false;

  const expected = "sha256=" + createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(header.trim(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function sendMetaReply(
  channel: ChannelType,
  recipientId: string,
  text: string
): Promise<{ sent: boolean; note: string }> {
  const clean = text.replace(/\*\*/g, "").replace(/`/g, "").trim().slice(0, 3800);

  if (channel === "sim") {
    return { sent: true, note: "محاكاة محلية — تم عرض الرد المعتمد في تليجرام." };
  }

  if (channel === "whatsapp") {
    const token = process.env.META_ACCESS_TOKEN?.trim();
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!token || !phoneId) {
      return { sent: false, note: "مفاتيح WhatsApp (META_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID) غير مضافة بعد." };
    }

    const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: recipientId,
        type: "text",
        text: { body: clean },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return { sent: false, note: `WhatsApp HTTP ${res.status}: ${(await res.text()).slice(0, 180)}` };
    }
    return { sent: true, note: "تم الإرسال للعميل على واتساب بنجاح." };
  }

  // Messenger & Instagram DM via Page Access Token
  const pageToken = (process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || "").trim();
  if (!pageToken) {
    return { sent: false, note: "مفتاح META_PAGE_ACCESS_TOKEN غير مضاف بعد." };
  }

  const res = await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageToken)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: { id: recipientId },
      messaging_type: "RESPONSE",
      message: { text: clean },
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    return { sent: false, note: `Meta ${channel} HTTP ${res.status}: ${(await res.text()).slice(0, 180)}` };
  }
  return { sent: true, note: `تم الإرسال للعميل على ${channel} بنجاح.` };
}
