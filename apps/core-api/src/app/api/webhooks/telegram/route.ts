import { NextRequest, NextResponse } from "next/server";
import { callGemini, listGeminiModels, routeAI, transcribeVoice } from "@/lib/ai/router";
import { checkAllSites, MONITORED_SITES } from "@/lib/sites";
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

  const message = update.message;
  if (!message) return NextResponse.json({ ok: true });

  const chatId = String(message.chat?.id || "");
  if (chatId !== adminId) return NextResponse.json({ ok: true });

  let userText: string = message.text || message.caption || "";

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
      `أهلاً بك في غرفة عمليات AI Commerce OS 🚀

الأوامر الجاهزة:
• /check — تقرير فحص عميق لمواقعك الآن
• /sites — عرض قائمة المواقع المربوطة
• /test_gemini — فحص موديلات Gemini المتاحة لمفتاحك
• /status — حالة النظام والمفاتيح
• /test_alert — محاكاة عطل موقع
• أو ابعت أي أمر نصي أو فويس نوت بالمصري.`
    );
    return NextResponse.json({ ok: true });
  }

  if (userText === "/sites") {
    const list = MONITORED_SITES.map(
      (s, i) => `${i + 1}) ${s.name}\n   ${s.url}\n   (${s.stackHint})`
    ).join("\n\n");
    await sendTelegramMessage(chatId, `🌐 المواقع تحت المراقبة:\n\n${list}`);
    return NextResponse.json({ ok: true });
  }

  if (userText === "/check") {
    const results = await checkAllSites();
    const cards = results.map((r) => {
      const icon = !r.ok ? "🚨" : r.warnings.length > 0 ? "⚠️" : "✅";
      const warnText =
        r.warnings.length > 0 ? `\n   ملاحظات: ${r.warnings.join(" | ")}` : "";
      const errText = r.error ? `\n   الخطأ: ${r.error}` : "";
      return [
        `${icon} ${r.site.name}`,
        `   الحالة: HTTP ${r.status} | السرعة: ${r.latencyMs}ms (${r.speedGrade})`,
        `   الكاش: ${r.vercelCache} | الحجم: ${r.sizeKb} KB`,
        `   العنوان: ${r.title}${warnText}${errText}`,
      ].join("\n");
    });

    await sendTelegramMessage(chatId, `🔎 تقرير الفحص العميق الآن:\n\n${cards.join("\n\n")}`);

    const needAttention = results.filter((r) => !r.ok || r.warnings.length > 0);
    if (needAttention.length > 0) {
      const diag = await routeAI(
        "tier2",
        "أنت مهندس أداء واستقرار مواقع (SRE). اكتب تحليل مختصر جداً (3 نقاط بالكتير) بالعربي عن سبب البطء أو التحذيرات في المواقع التالية وأسرع طريقة لتحسينها بدون رموز ماركداون.",
        JSON.stringify(needAttention, null, 2)
      );
      await sendTelegramMessage(
        chatId,
        `🛠️ تحليل مهندس الأداء (${diag.provider}):\n\n${diag.text}`
      );
    }
    return NextResponse.json({ ok: true });
  }

  if (userText === "/test_gemini") {
    const candidates = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-pro-latest"];
    const report: string[] = [];

    for (const model of candidates) {
      try {
        const reply = await callGemini(model, "رد باختصار شديد.", "اكتب كلمة: شغال");
        report.push(`✅ ${model}: ${reply}`);
      } catch (err) {
        report.push(`❌ ${model}: ${err instanceof Error ? err.message.slice(0, 140) : String(err)}`);
      }
    }

    const available = await listGeminiModels();
    const modelsList =
      available.length > 0
        ? `\n\n📋 الموديلات المفعّلة على مفتاحك (أول 10):\n• ${available.slice(0, 10).join("\n• ")}`
        : "";

    await sendTelegramMessage(chatId, `🔬 فحص موديلات Gemini:\n\n${report.join("\n\n")}${modelsList}`);
    return NextResponse.json({ ok: true });
  }

  if (userText === "/status") {
    const gemini = process.env.GEMINI_API_KEY ? "✅ موجود" : "❌ ناقص";
    const groq = process.env.GROQ_API_KEY ? "✅ موجود" : "❌ ناقص";
    await sendTelegramMessage(
      chatId,
      `📊 حالة غرفة العمليات:\n• المواقع المراقبة: ${MONITORED_SITES.length} مواقع\n• Gemini API: ${gemini}\n• Groq API + Whisper: ${groq}\n• Admin Lock: ✅ مقفول على حسابك فقط`
    );
    return NextResponse.json({ ok: true });
  }

  if (userText === "/test_alert") {
    const fakeError =
      "Site: ace-gear-store-3vk1.vercel.app | Status: 500 Internal Server Error | Route: /api/checkout | Error: Postgres connection pool exhausted after recent deploy.";
    const diag = await routeAI(
      "tier3",
      "أنت مهندس SRE. شخّص هذا العطل باختصار شديد بالعربي واذكر السبب وأول خطوة إصلاح بدون رموز ماركداون.",
      fakeError
    );
    await sendTelegramMessage(
      chatId,
      `🧪 محاكاة عطل (${diag.provider}):\n\n${diag.text}`,
      approvalKeyboard("test_01")
    );
    return NextResponse.json({ ok: true });
  }

  try {
    const ai = await routeAI(
      "tier2",
      "أنت المايسترو التنفيذي لنظام AI Commerce OS. رد على صاحب المشروع بلهجة مصرية مهذبة ومختصرة ومنظمة بدون رموز ماركداون.",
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
