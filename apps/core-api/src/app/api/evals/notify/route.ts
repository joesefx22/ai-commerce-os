import { NextRequest, NextResponse } from "next/server";
import { sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const expectedSecret = process.env.MONITORING_WEBHOOK_SECRET;
  const incomingSecret = req.headers.get("x-monitoring-secret");

  if (expectedSecret && incomingSecret !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { text?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const text = String(body.text || "").trim();
  const adminChatId = process.env.ADMIN_CHAT_ID;
  if (text && adminChatId) {
    await sendTelegramMessage(adminChatId, text);
  }

  return NextResponse.json({ ok: true });
}