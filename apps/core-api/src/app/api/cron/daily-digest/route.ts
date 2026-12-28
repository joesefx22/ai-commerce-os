import { NextRequest, NextResponse } from "next/server";
import { buildDailyDigestMessage } from "@/lib/reports/daily-digest";
import { sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: NextRequest) {
  const expectedSecret = process.env.MONITORING_WEBHOOK_SECRET;
  const headerSecret = req.headers.get("x-monitoring-secret");
  const querySecret = req.nextUrl.searchParams.get("secret");

  if (expectedSecret && headerSecret !== expectedSecret && querySecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const digest = await buildDailyDigestMessage();
  const adminChatId = process.env.ADMIN_CHAT_ID;
  if (adminChatId) {
    await sendTelegramMessage(adminChatId, digest);
  }

  return NextResponse.json({ ok: true, sentAt: new Date().toISOString() });
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}