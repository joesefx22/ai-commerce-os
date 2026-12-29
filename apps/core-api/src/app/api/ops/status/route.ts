import { NextRequest, NextResponse } from "next/server";
import {
  formatModelsRadarTelegram,
  formatSystemStatusTelegram,
  runFullSystemStatus,
  runModelsRadar,
} from "@/lib/ops/system-monitor";
import { isAuthorizedMonitoringRequest } from "@/lib/security/auth";
import { sendAdminTelegramMessage } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!isAuthorizedMonitoringRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const notifyMode = req.nextUrl.searchParams.get("notify") || "alerts"; // alerts | always | none
  const [system, models] = await Promise.all([runFullSystemStatus(), runModelsRadar()]);
  const allAlerts = [...system.alerts, ...models.alerts];

  if (notifyMode === "always" || (notifyMode === "alerts" && allAlerts.length > 0)) {
    const combined = `${formatSystemStatusTelegram(system)}\n\n${formatModelsRadarTelegram(models)}`;
    await sendAdminTelegramMessage(combined);
  }

  return NextResponse.json({
    ok: allAlerts.length === 0,
    alertsCount: allAlerts.length,
    system,
    models,
  });
}
