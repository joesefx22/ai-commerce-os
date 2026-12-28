import { NextRequest, NextResponse } from "next/server";
import { listGeminiModels, routeAI } from "@/lib/ai/router";
import { sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function listGroqModels(): Promise<string[]> {
  const key = process.env.GROQ_API_KEY;
  if (!key) return [];
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data.data) ? data.data : [];
    return list.map((m: { id?: string }) => String(m.id || "")).filter(Boolean).sort();
  } catch {
    return [];
  }
}

async function handle(req: NextRequest) {
  const expectedSecret = process.env.MONITORING_WEBHOOK_SECRET;
  const headerSecret = req.headers.get("x-monitoring-secret");
  const querySecret = req.nextUrl.searchParams.get("secret");

  if (expectedSecret && headerSecret !== expectedSecret && querySecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [geminiModels, groqModels] = await Promise.all([
    listGeminiModels(),
    listGroqModels(),
  ]);

  const currentStack = "Tier1: openai/gpt-oss-120b (Groq) | Tier2: gemini-3.5-flash | Tier3: gemini-pro-latest | Voice: whisper-large-v3-turbo";

  const summary = await routeAI(
    "tier2",
    "أنت مهندس ذكاء اصطناعي تراجع قائمة الموديلات المتاحة مجاناً لصاحب نظام AI Commerce OS. قارن القائمة المتاحة الآن بالتشكيلة الحالية واذكر باختصار شديد (3 أسطر بالعربي بدون رموز ماركداون) هل يوجد موديل أحدث يستحق الترقية أم التشكيلة الحالية ممتازة.",
    `التشكيلة الحالية:\n${currentStack}\n\nموديلات Gemini المتاحة:\n${geminiModels.slice(0, 20).join(", ")}\n\nموديلات Groq المتاحة:\n${groqModels.slice(0, 20).join(", ")}`
  );

  const adminChatId = process.env.ADMIN_CHAT_ID;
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