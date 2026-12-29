import { NextRequest, NextResponse } from "next/server";
import { buildDailyDigestMessage } from "@/lib/reports/daily-digest";
import { isAuthorizedMonitoringRequest } from "@/lib/security/auth";
import { getAdminChatId, sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (!isAuthorizedMonitoringRequest(req, { allowQuerySecret: true })) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const digest = await buildDailyDigestMessage();
  const adminChatId = getAdminChatId();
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