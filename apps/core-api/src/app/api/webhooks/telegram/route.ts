import { NextRequest, NextResponse } from "next/server";
import { routeAI, transcribeVoice } from "@/lib/ai/router";
import {
  answerCallbackQuery,
  approvalKeyboard,
  downloadTelegramFile,
  sendTelegramMessage,
} from "@/lib/telegram";

export async function POST(req: NextRequest) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const incomingSecret = req.headers.get("x-telegram-bot-api-secret-token");
  if (expectedSecret && incomingSecret !== expectedSecret) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const update = await req.json();
  const adminId = String(process.env.ADMIN_CHAT_ID || "");

  // 1) التعامل مع ضغط الأزرار (موافقة / تعديل / إلغاء)
  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = String(cb.message?.chat?.id || "");
    if (chatId !== adminId) return NextResponse.json({ ok: true });

    const [action, taskId] = String(cb.data || "").split(":");
    await answerCallbackQuery(cb.id, "تم تسجيل قرارك");

    const replies: Record<string, string> = {
      approve: `✅ تم اعتماد المهمة (${taskId}) وجارٍ التنفيذ.`,
      edit: `✏️ اكتب التعديل المطلوب للمهمة (${taskId}) في الرسالة الجاية (نص أو فويس نوت).`,
      cancel: `❌ تم إلغاء المهمة (${taskId}) وإيقاف التنفيذ التلقائي.`,
    };
    await sendTelegramMessage(chatId, replies[action] || "تم الاستلام.");
    return NextResponse.json({ ok: true });
  }

  // 2) التعامل مع الرسائل النصية والصوتية
  const message = update.message;
  if (!message) return NextResponse.json({ ok: true });

  const chatId = String(message.chat?.id || "");
  if (chatId !== adminId) {
    return NextResponse.json({ ok: true }); // تجاهل أي شخص غير الأدمن
  }

  let userText: string = message.text || message.caption || "";

  // تحويل الفويس نوت لنص عبر Groq Whisper
  if (message.voice?.file_id) {
    try {
      const audio = await downloadTelegramFile(message.voice.file_id);
      userText = await transcribeVoice(audio);
      await sendTelegramMessage(chatId, `🎙️ فهمت رسالتك الصوتية:\n"${userText}"`);
    } catch (err) {
      await sendTelegramMessage(
        chatId,
        `⚠️ مشكلة في قراءة الصوت: ${err instanceof Error ? err.message : String(err)}`
      );
      return NextResponse.json({ ok: true });
    }
  }

  if (!userText) {
    await sendTelegramMessage(chatId, "ابعتلي أمر نصي أو فويس نوت وأنا هنفّذهولك.");
    return NextResponse.json({ ok: true });
  }

  if (userText === "/start") {
    await sendTelegramMessage(
      chatId,
      `أهلاً بك في غرفة عمليات AI Commerce OS 🚀\n\nالأوامر الجاهزة:\n• /status — فحص اتصال النماذج\n• /test_alert — تجربة وكيل مراقبة الأعطال\n• أو ابعت أي أمر نصي أو فويس نوت بالمصري.`
    );
    return NextResponse.json({ ok: true });
  }

  if (userText === "/status") {
    const gemini = process.env.GEMINI_API_KEY ? "✅ متصل" : "❌ ناقص";
    const groq = process.env.GROQ_API_KEY ? "✅ متصل" : "❌ ناقص";
    await sendTelegramMessage(
      chatId,
      `📊 حالة غرفة العمليات:\n• Gemini API: ${gemini}\n• Groq API + Whisper: ${groq}\n• Admin Lock: ✅ مقفول على حسابك فقط`
    );
    return NextResponse.json({ ok: true });
  }

  if (userText === "/test_alert") {
    const fakeError =
      "Site: store.example.com | Status: 500 Internal Server Error | Route: /api/checkout | Error: Postgres connection pool exhausted after recent deploy.";
    const diag = await routeAI(
      "tier3",
      "أنت مهندس SRE. شخّص هذا العطل باختصار شديد بالعربي واذكر السبب وأول خطوة إصلاح.",
      fakeError
    );
    await sendTelegramMessage(
      chatId,
      `🧪 محاكاة عطل (عبر ${diag.provider}):\n\n${diag.text}`,
      approvalKeyboard("test_01")
    );
    return NextResponse.json({ ok: true });
  }

  // أي أمر عادي يروح لمايسترو العمليات
  try {
    const ai = await routeAI(
      "tier2",
      "أنت المايسترو التنفيذي لنظام AI Commerce OS. رد على صاحب المشروع بلهجة مصرية مهذبة ومختصرة ومنظمة.",
      userText
    );
    await sendTelegramMessage(chatId, `🤖 (${ai.provider}):\n\n${ai.text}`);
  } catch (err) {
    await sendTelegramMessage(
      chatId,
      `⚠️ حصل خطأ أثناء الاتصال بالنماذج: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return NextResponse.json({ ok: true });
}
