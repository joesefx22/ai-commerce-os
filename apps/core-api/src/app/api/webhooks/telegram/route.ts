import { NextRequest, NextResponse } from "next/server";
import { callGemini, listGeminiModels, routeAI, transcribeVoice } from "@/lib/ai/router";
import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";
import { checkAllSites, MONITORED_SITES } from "@/lib/sites";
import {
  answerCallbackQuery,
  approvalKeyboard,
  downloadTelegramFile,
  sendTelegramMessage,
} from "@/lib/telegram";

interface AceInventoryRow {
  title_ar: string;
  sku: string;
  label: string;
  price_minor: number;
  on_hand: number;
  reserved: number;
  quarantined: number;
  available: number;
  is_low_stock: boolean;
}

interface AceOrderRow {
  id: number;
  customer_name: string;
  customer_phone: string;
  order_status: string;
  fulfillment_status: string;
  payment_method: string;
  payment_status: string;
  discount_minor: number;
  total_minor: number;
  expected_amount_minor: number;
}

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

  let userText: string = String(message.text || message.caption || "").trim();

  if (message.voice?.file_id) {
    try {
      const audio = await downloadTelegramFile(message.voice.file_id);
      userText = (await transcribeVoice(audio)).trim();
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

  // توحيد الأوامر لو فيها @اسم_البوت
  const cmd = userText.replace(/^(\/[a-z_]+)@\w+/i, "$1");

  if (cmd === "/start") {
    await sendTelegramMessage(
      chatId,
      `أهلاً بك في غرفة عمليات Ace Gear Store 🚀 (الإصدار 2.0 — متصل بالداتابيز)

أوامر المتجر الحقيقية (Supabase Live):
• /db — فحص الاتصال بقاعدة بيانات Ace Gear
• /stock — جرد المنتجات والمقاسات الحقيقية
• /orders — أحدث الطلبات ومبالغ InstaPay الفريدة
• /report — التقرير المالي والتشغيلي الكامل
• /expense 250 ads إعلان فيسبوك — تسجيل مصروف جديد

أوامر المواقع والنماذج:
• /check — فحص حي لسرعة وحالة مواقعك
• /sites — قائمة المواقع المراقبة
• /test_gemini — فحص موديلات Gemini
• /status — حالة النظام والمفاتيح`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/db") {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ مفاتيح SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY مش موجودة في Vercel لسه.");
      return NextResponse.json({ ok: true });
    }
    const [dashRes, invRes] = await Promise.all([
      db.from("v_ops_dashboard").select("*").single(),
      db.from("v_ops_inventory").select("sku", { count: "exact", head: true }),
    ]);
    if (dashRes.error) {
      await sendTelegramMessage(chatId, `❌ خطأ اتصال بقاعدة بيانات Ace Gear:\n${dashRes.error.message}`);
    } else {
      await sendTelegramMessage(
        chatId,
        `✅ متصل مباشرة بقاعدة بيانات Ace Gear Store الحقيقية!\n• وحدات/مقاسات الكتالوج المنشورة: ${invRes.count ?? 0}\n• طلبات بانتظار التأكيد: ${dashRes.data.pending_orders}\n• طلبات InstaPay معلقة: ${dashRes.data.pending_instapay_orders}`
      );
    }
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/stock") {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ قاعدة بيانات Ace Gear غير مربوطة في Vercel.");
      return NextResponse.json({ ok: true });
    }
    const { data, error } = await db.from("v_ops_inventory").select("*").limit(25);
    if (error) {
      await sendTelegramMessage(chatId, `❌ خطأ في قراءة المخزون: ${error.message}`);
      return NextResponse.json({ ok: true });
    }
    const rows = (data || []) as AceInventoryRow[];
    if (rows.length === 0) {
      await sendTelegramMessage(chatId, "📦 لا توجد منتجات منشورة في Ace Gear حالياً.");
      return NextResponse.json({ ok: true });
    }
    const lines = rows.map((r) => {
      const icon = r.available === 0 ? "🔴 نفد" : r.is_low_stock ? "⚠️ قليل" : "✅ متاح";
      return `${icon} | ${r.title_ar} (${r.label})\n   متاح: ${r.available} | محجوز: ${r.reserved} | فحص: ${r.quarantined} | السعر: ${formatEgpFromMinor(r.price_minor)} ج.م`;
    });
    await sendTelegramMessage(chatId, `📦 جرد مخزون Ace Gear الحقيقي:\n\n${lines.join("\n\n")}`);
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/orders") {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ قاعدة بيانات Ace Gear غير مربوطة في Vercel.");
      return NextResponse.json({ ok: true });
    }
    const { data, error } = await db.from("v_ops_recent_orders").select("*").limit(8);
    if (error) {
      await sendTelegramMessage(chatId, `❌ خطأ في قراءة الطلبات: ${error.message}`);
      return NextResponse.json({ ok: true });
    }
    const rows = (data || []) as AceOrderRow[];
    if (rows.length === 0) {
      await sendTelegramMessage(chatId, "🧾 لا توجد طلبات مسجلة في Ace Gear حتى الآن (0 طلبات).");
      return NextResponse.json({ ok: true });
    }
    const lines = rows.map((o) => {
      const disc = o.discount_minor > 0 ? ` (خصم كسور: -${formatEgpFromMinor(o.discount_minor)})` : "";
      return `#${o.id} | ${o.customer_name} (${o.customer_phone})\n   المطلوب: ${formatEgpFromMinor(o.expected_amount_minor)} ج.م${disc}\n   الدفع: ${o.payment_method} (${o.payment_status}) | الحالة: ${o.order_status}`;
    });
    await sendTelegramMessage(chatId, `🧾 أحدث طلبات Ace Gear Store:\n\n${lines.join("\n\n")}`);
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/report") {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ قاعدة بيانات Ace Gear غير مربوطة في Vercel.");
      return NextResponse.json({ ok: true });
    }
    const { data: d, error } = await db.from("v_ops_dashboard").select("*").single();
    if (error) {
      await sendTelegramMessage(chatId, `❌ خطأ في التقرير: ${error.message}`);
      return NextResponse.json({ ok: true });
    }
    const potentialProfit = Math.max(0, Number(d.inventory_retail_minor) - Number(d.inventory_cost_minor));
    const report = `💰 التقرير المالي والتشغيلي — Ace Gear Store

🚨 مهام عاجلة:
• طلبات بانتظار التأكيد: ${d.pending_orders}
• طلبات InstaPay معلقة: ${d.pending_instapay_orders} (إيصالات للمراجعة: ${d.pending_instapay_proofs})
• طلبات بيع مستعمل (C2B): ${d.pending_sell_requests}
• طلبات استرجاع: ${d.pending_returns}
• طلبات بها استثناءات: ${d.exception_orders}

📊 آخر 30 يوم:
• عدد الطلبات: ${d.orders_30d}
• صافي الإيرادات المحصّلة: ${formatEgpFromMinor(d.net_revenue_30d_minor)} ج.م
• المصروفات المسجلة: ${formatEgpFromMinor(d.expenses_30d_minor)} ج.م

📦 تقييم المخزون الحالي:
• قيمة التكلفة: ${formatEgpFromMinor(d.inventory_cost_minor)} ج.م
• قيمة البيع: ${formatEgpFromMinor(d.inventory_retail_minor)} ج.م
• الربح المتوقع من المخزون: ${formatEgpFromMinor(potentialProfit)} ج.م
• منتجات قليلة: ${d.low_stock_count} | نافدة: ${d.out_of_stock_count}`;

    await sendTelegramMessage(chatId, report);
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/expense ")) {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ قاعدة بيانات Ace Gear غير مربوطة في Vercel.");
      return NextResponse.json({ ok: true });
    }
    const parts = cmd.trim().split(/\s+/);
    const amountEgp = Number(parts[1]);
    const category = (parts[2] || "other").toLowerCase();
    const description = parts.slice(3).join(" ") || "مصروف عبر تليجرام";
    const allowed = ["ads", "packaging", "shipping_loss", "operations", "other"];

    if (!Number.isFinite(amountEgp) || amountEgp <= 0 || !allowed.includes(category)) {
      await sendTelegramMessage(
        chatId,
        "صيغة الأمر الصحيحة:\n/expense المبلغ التصنيف الوصف\nمثال: /expense 350 ads حملة ريلز بادل\nالتصنيفات: ads | packaging | shipping_loss | operations | other"
      );
      return NextResponse.json({ ok: true });
    }

    const amountMinor = Math.round(amountEgp * 100);
    const { error } = await db
      .from("ops_expenses")
      .insert({ category, amount_minor: amountMinor, description });

    if (error) {
      await sendTelegramMessage(chatId, `❌ فشل تسجيل المصروف: ${error.message}`);
    } else {
      await sendTelegramMessage(
        chatId,
        `✅ تم تسجيل مصروف ${amountEgp.toFixed(2)} ج.م تحت (${category}): ${description}`
      );
    }
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/sites") {
    const list = MONITORED_SITES.map(
      (s, i) => `${i + 1}) ${s.name}\n   ${s.url}\n   (${s.stackHint})`
    ).join("\n\n");
    await sendTelegramMessage(chatId, `🌐 المواقع تحت المراقبة:\n\n${list}`);
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/check") {
    const results = await checkAllSites();
    const cards = results.map((r) => {
      const icon = !r.ok ? "🚨" : r.warnings.length > 0 ? "⚠️" : "✅";
      const warnText = r.warnings.length > 0 ? `\n   ملاحظات: ${r.warnings.join(" | ")}` : "";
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
      await sendTelegramMessage(chatId, `🛠️ تحليل مهندس الأداء (${diag.provider}):\n\n${diag.text}`);
    }
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/test_gemini") {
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

  if (cmd === "/status") {
    const gemini = process.env.GEMINI_API_KEY ? "✅ موجود" : "❌ ناقص";
    const groq = process.env.GROQ_API_KEY ? "✅ موجود" : "❌ ناقص";
    const db = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? "✅ متصل بـ Ace Gear" : "❌ ناقص";
    await sendTelegramMessage(
      chatId,
      `📊 حالة غرفة العمليات (V2.0):\n• المواقع المراقبة: ${MONITORED_SITES.length} مواقع\n• Ace Gear DB: ${db}\n• Gemini API: ${gemini}\n• Groq API + Whisper: ${groq}\n• Admin Lock: ✅ مقفول على حسابك فقط`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/test_alert") {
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

  // حماية: ممنوع أي أمر يبدأ بـ / يروح لـ AI ويهلوس
  if (cmd.startsWith("/")) {
    await sendTelegramMessage(chatId, `❌ الأمر (${cmd}) غير معروف. ابعت /start عشان تشوف الأوامر الحقيقية.`);
    return NextResponse.json({ ok: true });
  }

  try {
    const ai = await routeAI(
      "tier2",
      "أنت المايسترو التنفيذي لنظام AI Commerce OS الخاص بمتجر Ace Gear Store. ممنوع تماماً تأليف أو تخمين أي أرقام مبيعات أو عملاء أو مخزون من خيالك. لو المستخدم سأل عن بيانات حقيقية وجّهه يستخدم الأوامر (/stock أو /orders أو /report). رد بلهجة مصرية مهذبة ومختصرة بدون رموز ماركداون.",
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
