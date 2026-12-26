import { NextRequest, NextResponse } from "next/server";
import { routeAI, transcribeVoice } from "@/lib/ai/router";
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
• /check — فحص حي لمواقعك الآن (السرعة والحالة)
• /sites — عرض قائمة المواقع تحت المراقبة
• /status — فحص حالة المفاتيح
• /test_gemini — اختبار مباشر لمفتاح Gemini
• /test_alert — محاكاة عطل موقع
• أو ابعت أي أمر نصي أو فويس نوت بالمصري.`
    );
    return NextResponse.json({ ok: true });
  }

  if (userText === "/sites") {
    const list = MONITORED_SITES.map(
      (s, i) => `${i + 1}) ${s.name}\n   ${s.url}\n   (${s.stackHint})`
    ).join("\n\n");
    await sendTelegramMessage(chatId, `🌐 المواقع المربوطة بالمراقبة:\n\n${list}`);
    return NextResponse.json({ ok: true });
  }

  if (userText === "/check") {
    const results = await checkAllSites();
    const lines = results.map((r) => {
      const icon = !r.ok ? "🚨" : r.slow ? "⚠️" : "✅";
      const state = !r.ok
        ? `عطل (${r.error})`
        : r.slow
          ? `بطيء (${r.latencyMs}ms)`
          : `شغال تمام (${r.status} | ${r.latencyMs}ms)`;
      return `${icon} ${r.site.name}\n   الحالة: ${state}\n   الرابط: ${r.site.url}`;
    });

    await sendTelegramMessage(chatId, `🔎 نتيجة الفحص الحي الآن:\n\n${lines.join("\n\n")}`);

    const broken = results.filter((r) => !r.ok || r.slow);
    if (broken.length > 0) {
      const diag = await routeAI(
        "tier3",
        "أنت مهندس SRE. شخّص سبب المشكلة في المواقع التالية بالعربي باختصار بدون رموز ماركداون.",
        JSON.stringify(broken, null, 2)
      );
      await sendTelegramMessage(
        chatId,
        `🛠️ تشخيص العطل (${diag.provider}):\n\n${diag.text}`,
        approvalKeyboard(`fix_${Date.now()}`)
      );
    }
    return NextResponse.json({ ok: true });
  }

  if (userText === "/test_gemini") {
    const key = process.env.GEMINI_API_KEY || "";
    const endpoints = key.startsWith("AQ.")
      ? [
          `https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent?key=${key}`,
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`,
        ]
      : [
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`,
        ];

    const report: string[] = [];
    for (const url of endpoints) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "رد بكلمة: شغال" }] }] }),
      });
      const host = new URL(url).hostname;
      if (res.ok) {
        const d = await res.json();
        const txt = d.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "OK";
        report.push(`✅ ${host}: ${txt}`);
      } else {
        const errTxt = (await res.text()).slice(0, 300);
        report.push(`❌ ${host} (HTTP ${res.status}): ${errTxt}`);
      }
    }
    await sendTelegramMessage(chatId, `🔬 فحص مفتاح Gemini:\n\n${report.join("\n\n")}`);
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
      "أنت مهندس SRE. شخّص هذا العطل باختصار شديد بالعربي واذكر السبب وأول خطوة إصلاح. بدون رموز ماركداون.",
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
