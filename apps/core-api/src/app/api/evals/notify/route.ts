import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedMonitoringRequest } from "@/lib/security/auth";
import { getAdminChatId, sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  if (!isAuthorizedMonitoringRequest(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { text?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const text = String(body.text || "").trim();
  const adminChatId = getAdminChatId();
  if (text && adminChatId) {
    await sendTelegramMessage(adminChatId, text);
  }

  return NextResponse.json({ ok: true });
}
