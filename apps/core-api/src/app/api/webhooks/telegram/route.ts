import { after, NextRequest, NextResponse } from "next/server";
import { handleOpsAndSocialTelegramUpdate, shouldHandleOpsOrSocialUpdate } from "@/lib/social/telegram-ops-handler";
import { runCustomerServiceAgent } from "@/lib/ai/cs-agent";
import { analyzeCompetitorUrl, generateCampaignPack } from "@/lib/ai/marketing";
import {
  callGemini,
  getProvidersStatusSummary,
  listGeminiModels,
  routeAI,
  runModelsDiagnostic,
  transcribeVoice,
} from "@/lib/ai/router";
import { buildUsageReport } from "@/lib/ai/usage";
import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";
import { sendMetaReply, type ChannelType } from "@/lib/meta";
import { buildDailyDigestMessage } from "@/lib/reports/daily-digest";
import { createPrepaidShipment } from "@/lib/shipping";
import { checkAllSites, MONITORED_SITES } from "@/lib/sites";
import {
  answerCallbackQuery,
  approvalKeyboard,
  downloadTelegramFile,
  sendTelegramMessage,
} from "@/lib/telegram";

export const maxDuration = 60;

async function sendTypingIndicator(chatId: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  await fetch(`https://api.telegram.org/bot${token}/sendChatAction`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, action: "typing" }),
  }).catch(() => null);
}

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

  if (shouldHandleOpsOrSocialUpdate(update, adminId)) {
    const cid = String(update.message?.chat?.id || update.callback_query?.message?.chat?.id || "");
    if (cid && update.message) await sendTypingIndicator(cid);
    after(async () => {
      await handleOpsAndSocialTelegramUpdate(update);
    });
    return NextResponse.json({ ok: true });
  }

  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = String(cb.message?.chat?.id || "");
    if (chatId !== adminId) return NextResponse.json({ ok: true });

    const [action, taskId] = String(cb.data || "").split(":");
    await answerCallbackQuery(cb.id, "جارٍ التنفيذ...");

    const db = getSupabaseAdmin();
    if (db && taskId) {
      const { data: approval } = await db
        .from("ops_pending_approvals")
        .select("*")
        .eq("id", taskId)
        .eq("status", "pending")
        .maybeSingle();

      if (approval && approval.task_type === "send_customer_reply") {
        const p = approval.payload as {
          channel: ChannelType;
          sender_id: string;
          customer_name: string;
          proposed_reply: string;
        };

        if (action === "approve") {
          const delivery = await sendMetaReply(p.channel, p.sender_id, p.proposed_reply);
          await db.from("ops_chat_messages").insert({
            channel: p.channel,
            sender_id: p.sender_id,
            role: "assistant",
            content: p.proposed_reply,
          });
          await db
            .from("ops_pending_approvals")
            .update({ status: "approved", resolved_at: new Date().toISOString() })
            .eq("id", taskId);

          await sendTelegramMessage(
            chatId,
            `${delivery.sent ? "✅" : "⚠️"} حالة إرسال الرد لـ ${p.customer_name} (${p.channel}):\n${delivery.note}`
          );
          return NextResponse.json({ ok: true });
        }

        if (action === "edit") {
          await sendTelegramMessage(
            chatId,
            `✏️ ابعت الرد المعدّل بالصيغة دي وهيتبعت للعميل فوراً:\n/reply ${taskId} اكتب ردك الجديد هنا`
          );
          return NextResponse.json({ ok: true });
        }

        if (action === "cancel") {
          await db
            .from("ops_pending_approvals")
            .update({ status: "cancelled", resolved_at: new Date().toISOString() })
            .eq("id", taskId);
          await sendTelegramMessage(chatId, `❌ تم إلغاء الرد (${taskId}) ولم يُرسل شيء للعميل.`);
          return NextResponse.json({ ok: true });
        }
      }

      if (approval && approval.task_type === "confirm_instapay") {
        if (action === "approve") {
          const p = approval.payload as {
            order_id: number;
            reference_id: string;
            amount_minor: number;
            customer_name: string;
          };

          const { data: confirmed, error: rpcErr } = await db.rpc("confirm_instapay_order_atomic", {
            p_order_id: p.order_id,
            p_reference_id: p.reference_id,
            p_amount_minor: p.amount_minor,
          });

          if (rpcErr) {
            await sendTelegramMessage(chatId, `❌ فشل تأكيد الطلب #${p.order_id}: ${rpcErr.message}`);
            return NextResponse.json({ ok: true });
          }

          let shipMsg = "";
          try {
            const ship = await createPrepaidShipment({
              orderId: p.order_id,
              customerName: confirmed.customer_name,
              customerPhone: confirmed.customer_phone,
              shippingAddress: confirmed.shipping_address,
            });
            shipMsg = ship.note;
          } catch (e) {
            shipMsg = `⚠️ خطأ شحن: ${e instanceof Error ? e.message : String(e)}`;
          }

          await db
            .from("ops_pending_approvals")
            .update({ status: "approved", resolved_at: new Date().toISOString() })
            .eq("id", taskId);

          await db
            .from("ops_bank_transactions")
            .update({ status: "matched", matched_order_id: p.order_id })
            .eq("reference_id", p.reference_id);

          await sendTelegramMessage(
            chatId,
            `✅ تم اعتماد الطلب #${p.order_id} (${p.customer_name}) بمبلغ ${formatEgpFromMinor(p.amount_minor)} ج.م!\n• الشحن: ${shipMsg}`
          );
          return NextResponse.json({ ok: true });
        }

        if (action === "cancel") {
          await db
            .from("ops_pending_approvals")
            .update({ status: "cancelled", resolved_at: new Date().toISOString() })
            .eq("id", taskId);
          await sendTelegramMessage(chatId, `❌ تم رفض وإلغاء المهمة (${taskId}) ولم يتم شحن الطلب.`);
          return NextResponse.json({ ok: true });
        }
      }
    }

    const replies: Record<string, string> = {
      approve: `✅ تم اعتماد المهمة (${taskId}).`,
      edit: `✏️ اكتب التعديل المطلوب للمهمة (${taskId}) في الرسالة الجاية.`,
      cancel: `❌ تم إلغاء المهمة (${taskId}).`,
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

  const cmd = userText.replace(/^(\/[a-z_]+)@\w+/i, "$1");

  if (cmd === "/start") {
    await sendTelegramMessage(
      chatId,
      `أهلاً بك في غرفة عمليات Ace Gear Store 🚀 (الإصدار 5.3 — Deep Thinking + Usage Telemetry)

أوامر الذكاء والاستهلاك:
• /usage — تفاصيل الحدود ونسبة الاستهلاك وتوزيع الموديلات
• /test_models — فحص سرعة وحالة كل الموديلات
• /sim_customer نص الرسالة — تجربة الوكيل البشري
• /reply | /review_chats | /resume_ai | /reset_sim

أوامر النمو والتسويق:
• /campaign مضرب بابولات — سكريبت ريلز + بوست + برومبتات
• /spy https://competitor.com — تحليل منافس
• /daily_now — التقرير الليلي الشامل الآن

أوامر المتجر والمواقع:
• /stock | /orders | /report | /expense | /set_bank
• /check | /sites | /db | /status | /models

أوامر السوشيال ميديا والاستوديو:
• /carousel موضوع — تصميم كاروسيل 5 سلايدات بالذكاء الاصطناعي
• /card العنوان | السعر | الشارة — بوست صورة بهوية البراند
• /post نص (أو ابعت صورة/فيديو مباشرة) — رفع على Cloudinary وجدولة
• /social_queue — طابور البوستات وتحليل الكومنتات
• /make_reel — تشغيل رندر استوديو الفيديو V3.5`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/usage") {
    const report = await buildUsageReport();
    await sendTelegramMessage(chatId, report);
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/test_models") {
    await sendTypingIndicator(chatId);
    after(async () => {
      const diag = await runModelsDiagnostic();
      await sendTelegramMessage(chatId, diag);
    });
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/review_chats") {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ Supabase غير متصل.");
      return NextResponse.json({ ok: true });
    }
    const { data, error } = await db
      .from("ops_eval_feedback")
      .select("feedback_type, customer_message, bot_reply, human_correction, notes, created_at")
      .order("id", { ascending: false })
      .limit(10);

    if (error) {
      await sendTelegramMessage(chatId, `❌ خطأ قراءة الملاحظات: ${error.message}`);
      return NextResponse.json({ ok: true });
    }
    const rows = (data || []) as Array<{
      feedback_type: string;
      customer_message: string;
      bot_reply: string;
      human_correction: string;
      notes: string;
    }>;
    if (rows.length === 0) {
      await sendTelegramMessage(chatId, "✅ لا توجد تعديلات أو تصعيدات مسجلة حتى الآن لدورة المعلّم والتلميذ.");
      return NextResponse.json({ ok: true });
    }
    const text = rows
      .map((r, i) => {
        const tag = r.feedback_type === "human_edit" ? "✏️ تعديل بشري" : "🙋‍♂️ تصعيد";
        const fix = r.human_correction ? `\n   الرد الصح: ${r.human_correction.slice(0, 160)}` : "";
        return `${i + 1}) ${tag} (${r.notes})\n   العميل: ${r.customer_message.slice(0, 120)}${fix}`;
      })
      .join("\n\n");
    await sendTelegramMessage(
      chatId,
      `📚 ملخص دورة المعلّم والتلميذ (انسخه لـ Antigravity لتحديث الـ Skills):\n\n${text}`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/daily_now") {
    await sendTypingIndicator(chatId);
    after(async () => {
      const digest = await buildDailyDigestMessage();
      await sendTelegramMessage(chatId, digest);
    });
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/campaign ")) {
    const topic = cmd.slice("/campaign ".length).trim();
    if (!topic) {
      await sendTelegramMessage(chatId, "اكتب اسم المنتج أو الفكرة بعد الأمر، مثال:\n/campaign مضرب بادل بابولات Technical Viper");
      return NextResponse.json({ ok: true });
    }
    await sendTypingIndicator(chatId);
    after(async () => {
      try {
        const pack = await generateCampaignPack(topic);
        await sendTelegramMessage(chatId, `🎬 حزمة الحملة التسويقية (${pack.provider}):\n\n${pack.text}`);
      } catch (err) {
        await sendTelegramMessage(
          chatId,
          `❌ تعذر تجهيز الحملة: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    });
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/spy ")) {
    const targetUrl = cmd.slice("/spy ".length).trim();
    await sendTypingIndicator(chatId);
    after(async () => {
      try {
        const analysis = await analyzeCompetitorUrl(targetUrl);
        await sendTelegramMessage(chatId, `🕵️‍♂️ تحليل المنافس (${analysis.provider}):\n\n${analysis.text}`);
      } catch (err) {
        await sendTelegramMessage(
          chatId,
          `❌ تعذر تحليل الرابط: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    });
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/sim_customer ")) {
    const simText = cmd.slice("/sim_customer ".length).trim();
    if (!simText) {
      await sendTelegramMessage(chatId, "اكتب رسالة العميل بعد الأمر، مثال:\n/sim_customer عايز مضرب بادل بابولات بكام؟");
      return NextResponse.json({ ok: true });
    }

    // نرد على تليجرام فوراً بـ 200 OK ونخلي الموديل يفكر براحته في الخلفية بدون Timeout
    await sendTypingIndicator(chatId);
    after(async () => {
      const db = getSupabaseAdmin();
      try {
        const result = await runCustomerServiceAgent({
          channel: "sim",
          senderId: "sim_user_1",
          customerName: "عميل تجريبي",
          messageText: simText,
        });

        const taskId = `cs_${Date.now()}`;
        if (db) {
          await db.from("ops_pending_approvals").insert({
            id: taskId,
            task_type: "send_customer_reply",
            status: "pending",
            payload: {
              channel: "sim",
              sender_id: "sim_user_1",
              customer_name: "عميل تجريبي",
              customer_text: simText,
              proposed_reply: result.reply,
            },
          });
        }

        const toolsInfo = result.toolsUsed.length > 0 ? result.toolsUsed.join(", ") : "بدون أدوات";
        await sendTelegramMessage(
          chatId,
          `🧪 محاكاة عميل:\n"${simText}"\n\n🤖 الرد المقترح (${result.provider} | النية: ${result.intent} | أدوات: ${toolsInfo}):\n${result.reply}`,
          approvalKeyboard(taskId)
        );
      } catch (err) {
        await sendTelegramMessage(
          chatId,
          `❌ خطأ في وكيل خدمة العملاء: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    });
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/reset_sim") {
    const db = getSupabaseAdmin();
    if (db) {
      await db.from("ops_chat_messages").delete().eq("channel", "sim").eq("sender_id", "sim_user_1");
      await db.from("ops_chat_sessions").upsert({
        channel: "sim",
        sender_id: "sim_user_1",
        human_takeover: false,
        updated_at: new Date().toISOString(),
      });
    }
    await sendTelegramMessage(chatId, "🧹 تم تصفير ذاكرة المحادثة التجريبية.");
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/reply ")) {
    const db = getSupabaseAdmin();
    const rest = cmd.slice("/reply ".length).trim();
    const firstSpace = rest.indexOf(" ");
    if (!db || firstSpace === -1) {
      await sendTelegramMessage(chatId, "صيغة الأمر:\n/reply رقم_المهمة النص المعدّل");
      return NextResponse.json({ ok: true });
    }
    const taskId = rest.slice(0, firstSpace).trim();
    const customReply = rest.slice(firstSpace + 1).trim();

    const { data: approval } = await db
      .from("ops_pending_approvals")
      .select("*")
      .eq("id", taskId)
      .eq("status", "pending")
      .maybeSingle();

    if (!approval || approval.task_type !== "send_customer_reply") {
      await sendTelegramMessage(chatId, `❌ المهمة (${taskId}) غير موجودة أو تم تنفيذها بالفعل.`);
      return NextResponse.json({ ok: true });
    }

    const p = approval.payload as {
      channel: ChannelType;
      sender_id: string;
      customer_name: string;
      customer_text?: string;
      proposed_reply?: string;
    };
    const delivery = await sendMetaReply(p.channel, p.sender_id, customReply);
    await db.from("ops_chat_messages").insert({
      channel: p.channel,
      sender_id: p.sender_id,
      role: "assistant",
      content: customReply,
    });
    await db.from("ops_eval_feedback").insert({
      channel: p.channel,
      sender_id: p.sender_id,
      feedback_type: "human_edit",
      customer_message: (p.customer_text || "").slice(0, 1000),
      bot_reply: (p.proposed_reply || "").slice(0, 1500),
      human_correction: customReply.slice(0, 1500),
      notes: "تعديل بشري عبر /reply",
    });
    await db
      .from("ops_pending_approvals")
      .update({ status: "approved", resolved_at: new Date().toISOString() })
      .eq("id", taskId);

    await sendTelegramMessage(
      chatId,
      `${delivery.sent ? "✅" : "⚠️"} تم إرسال ردك المعدّل لـ ${p.customer_name}:\n${delivery.note}`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/resume_ai ")) {
    const db = getSupabaseAdmin();
    const targetSender = cmd.slice("/resume_ai ".length).trim();
    if (!db || !targetSender) {
      await sendTelegramMessage(chatId, "صيغة الأمر: /resume_ai رقم_العميل");
      return NextResponse.json({ ok: true });
    }
    await db
      .from("ops_chat_sessions")
      .update({ human_takeover: false, escalation_reason: "", updated_at: new Date().toISOString() })
      .eq("sender_id", targetSender);

    await sendTelegramMessage(chatId, `✅ تم إعادة تفعيل البوت للمحادثة (${targetSender}).`);
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/set_bank ")) {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ Supabase غير متصل.");
      return NextResponse.json({ ok: true });
    }
    const parts = cmd.trim().split(/\s+/);
    const last4 = parts[1] || "";
    const balEgp = Number(parts[2]);

    if (!/^\d{4}$/.test(last4) || !Number.isFinite(balEgp) || balEgp < 0) {
      await sendTelegramMessage(chatId, "صيغة الأمر:\n/set_bank آخر4أرقام الرصيد_الحالي\nمثال: /set_bank 4821 15000.50");
      return NextResponse.json({ ok: true });
    }

    const balMinor = Math.round(balEgp * 100);
    const { error } = await db.from("ops_bank_account_state").upsert({
      id: 1,
      account_last4: last4,
      last_known_balance_minor: balMinor,
      updated_at: new Date().toISOString(),
    });

    await sendTelegramMessage(
      chatId,
      error
        ? `❌ فشل الحفظ: ${error.message}`
        : `🛡️ تم تفعيل درع الأمان البنكي!\n• آخر 4 أرقام: ****${last4}\n• الرصيد المرجعي: ${formatEgpFromMinor(balMinor)} ج.م`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/db") {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ مفاتيح Supabase غير مضافة.");
      return NextResponse.json({ ok: true });
    }
    const [dashRes, invRes] = await Promise.all([
      db.from("v_ops_dashboard").select("*").single(),
      db.from("v_ops_inventory").select("sku", { count: "exact", head: true }),
    ]);
    await sendTelegramMessage(
      chatId,
      dashRes.error
        ? `❌ خطأ اتصال: ${dashRes.error.message}`
        : `✅ متصل بقاعدة بيانات Ace Gear Store الحقيقية!\n• وحدات الكتالوج: ${invRes.count ?? 0}\n• طلبات بانتظار التأكيد: ${dashRes.data.pending_orders}\n• طلبات InstaPay معلقة: ${dashRes.data.pending_instapay_orders}`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/stock") {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ Supabase غير متصل.");
      return NextResponse.json({ ok: true });
    }
    const { data, error } = await db.from("v_ops_inventory").select("*").limit(25);
    if (error) {
      await sendTelegramMessage(chatId, `❌ خطأ: ${error.message}`);
      return NextResponse.json({ ok: true });
    }
    const rows = (data || []) as AceInventoryRow[];
    if (rows.length === 0) {
      await sendTelegramMessage(chatId, "📦 لا توجد منتجات منشورة حالياً.");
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
      await sendTelegramMessage(chatId, "❌ Supabase غير متصل.");
      return NextResponse.json({ ok: true });
    }
    const { data, error } = await db.from("v_ops_recent_orders").select("*").limit(8);
    if (error) {
      await sendTelegramMessage(chatId, `❌ خطأ: ${error.message}`);
      return NextResponse.json({ ok: true });
    }
    const rows = (data || []) as AceOrderRow[];
    if (rows.length === 0) {
      await sendTelegramMessage(chatId, "🧾 لا توجد طلبات مسجلة حتى الآن (0 طلبات).");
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
      await sendTelegramMessage(chatId, "❌ Supabase غير متصل.");
      return NextResponse.json({ ok: true });
    }
    const { data: d, error } = await db.from("v_ops_dashboard").select("*").single();
    if (error) {
      await sendTelegramMessage(chatId, `❌ خطأ: ${error.message}`);
      return NextResponse.json({ ok: true });
    }
    const potentialProfit = Math.max(0, Number(d.inventory_retail_minor) - Number(d.inventory_cost_minor));
    await sendTelegramMessage(
      chatId,
      `💰 التقرير المالي والتشغيلي — Ace Gear Store

🚨 مهام عاجلة:
• طلبات بانتظار التأكيد: ${d.pending_orders}
• طلبات InstaPay معلقة: ${d.pending_instapay_orders} (إيصالات: ${d.pending_instapay_proofs})
• طلبات بيع مستعمل (C2B): ${d.pending_sell_requests}
• طلبات استرجاع: ${d.pending_returns}

📊 آخر 30 يوم:
• عدد الطلبات: ${d.orders_30d}
• صافي الإيرادات: ${formatEgpFromMinor(d.net_revenue_30d_minor)} ج.م
• المصروفات: ${formatEgpFromMinor(d.expenses_30d_minor)} ج.م

📦 تقييم المخزون:
• التكلفة: ${formatEgpFromMinor(d.inventory_cost_minor)} ج.م | البيع: ${formatEgpFromMinor(d.inventory_retail_minor)} ج.م
• الربح المتوقع: ${formatEgpFromMinor(potentialProfit)} ج.م`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/expense ")) {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ Supabase غير متصل.");
      return NextResponse.json({ ok: true });
    }
    const parts = cmd.trim().split(/\s+/);
    const amountEgp = Number(parts[1]);
    const category = (parts[2] || "other").toLowerCase();
    const description = parts.slice(3).join(" ") || "مصروف عبر تليجرام";
    const allowed = ["ads", "packaging", "shipping_loss", "operations", "other"];

    if (!Number.isFinite(amountEgp) || amountEgp <= 0 || !allowed.includes(category)) {
      await sendTelegramMessage(chatId, "صيغة الأمر: /expense المبلغ التصنيف الوصف\nمثال: /expense 350 ads حملة بادل");
      return NextResponse.json({ ok: true });
    }

    const { error } = await db
      .from("ops_expenses")
      .insert({ category, amount_minor: Math.round(amountEgp * 100), description });

    await sendTelegramMessage(
      chatId,
      error
        ? `❌ فشل تسجيل المصروف: ${error.message}`
        : `✅ تم تسجيل مصروف ${amountEgp.toFixed(2)} ج.م تحت (${category}): ${description}`
    );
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
    await sendTypingIndicator(chatId);
    after(async () => {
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
    });
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/test_gemini") {
    const candidates = ["gemini-3.5-flash-lite", "gemini-pro-latest"];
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
        ? `\n\n📋 الموديلات المفعّلة (أول 10):\n• ${available.slice(0, 10).join("\n• ")}`
        : "";
    await sendTelegramMessage(chatId, `🔬 فحص موديلات Gemini:\n\n${report.join("\n\n")}${modelsList}`);
    return NextResponse.json({ ok: true });
  }

  if (cmd === "/status") {
    const db = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? "✅ متصل" : "❌";
    const bank = process.env.BANK_WEBHOOK_HMAC_SECRET ? "✅ مفعّل" : "❌";
    const shipMode = process.env.SHIPPING_PROVIDER || "auto";
    const ship = `Bosta: ${process.env.BOSTA_API_KEY ? "✅" : "⏳"} | J&T: ${process.env.JT_API_KEY ? "✅" : "⏳"} (${shipMode})`;
    const csMode = process.env.CS_AGENT_MODE || "approval";
    const meta = process.env.META_ACCESS_TOKEN ? "✅ متصل" : "⏳ مؤجّل لحين الإطلاق";

    await sendTelegramMessage(
      chatId,
      `📊 حالة غرفة العمليات (V5.3 — Deep Thinking + Usage):
• Ace Gear DB: ${db}
• أمان InstaPay: ${bank}
• الشحن: ${ship}
• خدمة العملاء: ${meta} | الوضع: ${csMode}
• المزوّدين: ${getProvidersStatusSummary()}`
    );
    return NextResponse.json({ ok: true });
  }

  if (cmd.startsWith("/")) {
    await sendTelegramMessage(chatId, `❌ الأمر (${cmd}) غير معروف. ابعت /start لعرض كل الأوامر.`);
    return NextResponse.json({ ok: true });
  }

  await sendTypingIndicator(chatId);
  after(async () => {
    try {
      const ai = await routeAI(
        "chat_complex",
        "أنت المايسترو التنفيذي لنظام AI Commerce OS الخاص بمتجر Ace Gear Store. ممنوع تأليف أي أرقام مبيعات أو مخزون. وجّه المستخدم للأوامر (/stock، /orders، /report، /usage، /campaign، /spy، /sim_customer). رد بلهجة مصرية مهذبة ومختصرة بدون رموز ماركداون.",
        userText
      );
      await sendTelegramMessage(chatId, `🤖 (${ai.provider}):\n\n${ai.text}`);
    } catch (err) {
      await sendTelegramMessage(
        chatId,
        `⚠️ حصل خطأ أثناء الاتصال بالنماذج: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  });

  return NextResponse.json({ ok: true });
}