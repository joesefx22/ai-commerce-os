import { NextRequest, NextResponse } from "next/server";
import { listOpenAICompatModels } from "@/lib/ai/providers";
import { listGeminiModels, routeAI } from "@/lib/ai/router";
import { isAuthorizedMonitoringRequest } from "@/lib/security/auth";
import { getAdminChatId, sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (!isAuthorizedMonitoringRequest(req, { allowQuerySecret: true })) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [geminiModels, groqModels] = await Promise.all([
    listGeminiModels(),
    listOpenAICompatModels("groq"),
  ]);

  const currentStack =
    "Tier1: openai/gpt-oss-120b (Groq) | Tier2: gemini-2.5-flash | Tier3: gemini-pro-latest | Voice: whisper-large-v3";

  const summary = await routeAI(
    "tier2",
    "أنت مهندس ذكاء اصطناعي تراجع قائمة الموديلات المتاحة مجاناً لصاحب نظام AI Commerce OS. قارن القائمة المتاحة الآن بالتشكيلة الحالية واذكر باختصار شديد (3 أسطر بالعربي بدون رموز ماركداون) هل يوجد موديل أحدث يستحق الترقية أم التشكيلة الحالية ممتازة.",
    `التشكيلة الحالية:\n${currentStack}\n\nموديلات Gemini المتاحة:\n${geminiModels.slice(0, 20).join(", ")}\n\nموديلات Groq المتاحة:\n${groqModels.slice(0, 20).join(", ")}`
  );

  const adminChatId = getAdminChatId();
  if (adminChatId) {
    await sendTelegramMessage(
      adminChatId,
      `📡 رادار النماذج الأسبوعي (AI Radar)\n\n• موديلات Gemini المفعّلة: ${geminiModels.length}\n• موديلات Groq المفعّلة: ${groqModels.length}\n\n💡 توصية الرادار (${summary.provider}):\n${summary.text}`
    );
  }

  return NextResponse.json({
    ok: true,
    geminiCount: geminiModels.length,
    groqCount: groqModels.length,
  });
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
