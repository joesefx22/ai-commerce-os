import { NextRequest, NextResponse } from "next/server";
import { routeAI } from "@/lib/ai/router";
import { approvalKeyboard, sendTelegramMessage } from "@/lib/telegram";

export async function POST(req: NextRequest) {
  const expectedSecret = process.env.MONITORING_WEBHOOK_SECRET;
  const headerSecret = req.headers.get("x-monitoring-secret");
  const querySecret = req.nextUrl.searchParams.get("secret");

  if (expectedSecret && headerSecret !== expectedSecret && querySecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await req.text();
  const trimmedPayload = rawBody.slice(0, 4000);

  const systemPrompt = `أنت مهندس استقرار مواقع (SRE) خبير في Next.js و Supabase و Vercel.
حلل تنبيه العطل التالي وقدم تشخيصاً سريعاً ومختصراً باللغة العربية يتضمن:
1) الموقع أو الخدمة المتأثرة
2) نوع العطل وخطورته
3) الأسباب المحتملة (مرتبة من الأقرب للأبعد)
4) أول ملف أو خطوة يبدأ بها المطور للإصلاح.`;

  try {
    const diagnosis = await routeAI("tier3", systemPrompt, trimmedPayload);
    const adminChatId = process.env.ADMIN_CHAT_ID;
    const taskId = `inc_${Date.now()}`;

    if (adminChatId) {
      await sendTelegramMessage(
        adminChatId,
        `🚨 تنبيه عطل موقع (تشخيص عبر ${diagnosis.provider}):\n\n${diagnosis.text}`,
        approvalKeyboard(taskId)
      );
    }

    return NextResponse.json({ ok: true, provider: diagnosis.provider });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
