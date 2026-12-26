import { NextRequest, NextResponse } from "next/server";
import { checkAllSites } from "@/lib/sites";
import { routeAI } from "@/lib/ai/router";
import { approvalKeyboard, sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

async function handleCheck(req: NextRequest) {
  const expectedSecret = process.env.MONITORING_WEBHOOK_SECRET;
  const headerSecret = req.headers.get("x-monitoring-secret");
  const querySecret = req.nextUrl.searchParams.get("secret");

  if (expectedSecret && headerSecret !== expectedSecret && querySecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = await checkAllSites();
  const issues = results.filter((r) => !r.ok || r.slow);
  const adminChatId = process.env.ADMIN_CHAT_ID;

  if (issues.length > 0 && adminChatId) {
    const summaryPayload = JSON.stringify(
      issues.map((i) => ({
        site: i.site.name,
        url: i.site.url,
        stack: i.site.stackHint,
        status: i.status,
        latencyMs: i.latencyMs,
        error: i.error || "Slow response (>4s)",
      })),
      null,
      2
    );

    const diag = await routeAI(
      "tier3",
      "أنت مهندس SRE خبير. شخّص مشكلة الموقع التالي بالعربي باختصار (السبب المحتمل + أول خطوة للإصلاح). لا تستخدم رموز ماركداون مثل النجوم ** أو العلامات `.",
      summaryPayload
    );

    await sendTelegramMessage(
      adminChatId,
      `🚨 إنذار مراقبة تلقائي (${diag.provider}):\n\n${diag.text}`, approvalKeyboard(`site_${Date.now()}`)
    );
  }

  return NextResponse.json({
    ok: issues.length === 0,
    checkedAt: new Date().toISOString(),
    results: results.map((r) => ({
      name: r.site.name,
      url: r.site.url,
      ok: r.ok,
      status: r.status,
      latencyMs: r.latencyMs,
      slow: r.slow,
      error: r.error,
    })),
  });
}

export async function GET(req: NextRequest) {
  return handleCheck(req);
}

export async function POST(req: NextRequest) {
  return handleCheck(req);
}
