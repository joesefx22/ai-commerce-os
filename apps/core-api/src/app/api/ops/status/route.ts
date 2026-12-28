import { NextRequest, NextResponse } from "next/server";
import {
  formatModelsRadarTelegram,
  formatSystemStatusTelegram,
  runFullSystemStatus,
  runModelsRadar,
} from "@/lib/ops/system-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorized(req: NextRequest): boolean {
  const secret = (process.env.MONITORING_WEBHOOK_SECRET || process.env.CRON_SECRET || "").trim();
  if (!secret) return true;
  const headerSecret = (req.headers.get("x-monitoring-secret") || "").trim();
  const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  return headerSecret === secret || auth === secret;
}

async function sendAdminTelegram(text: string): Promise<void> {
  const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = (process.env.ADMIN_CHAT_ID || process.env.TELEGRAM_ADMIN_CHAT_ID || process.env.TELEGRAM_CHAT_ID || "").trim();
  if (!token || !chatId) return;
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
    signal: AbortSignal.timeout(10000),
  });
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const notifyMode = req.nextUrl.searchParams.get("notify") || "alerts"; // alerts | always | none
  const [system, models] = await Promise.all([runFullSystemStatus(), runModelsRadar()]);
  const allAlerts = [...system.alerts, ...models.alerts];

  if (notifyMode === "always" || (notifyMode === "alerts" && allAlerts.length > 0)) {
    const combined = `${formatSystemStatusTelegram(system)}\n\n${formatModelsRadarTelegram(models)}`;
    await sendAdminTelegram(combined);
  }

  return NextResponse.json({
    ok: allAlerts.length === 0,
    alertsCount: allAlerts.length,
    system,
    models,
  });
}