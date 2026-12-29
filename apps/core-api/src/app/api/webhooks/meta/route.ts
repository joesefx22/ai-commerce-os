import { after, NextRequest, NextResponse } from "next/server";
import { handleIncomingMetaComment } from "@/lib/social/meta-publisher";
import { runCustomerServiceAgent } from "@/lib/ai/cs-agent";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { sendMetaReply, verifyMetaSignature, type ChannelType } from "@/lib/meta";
import { approvalKeyboard, sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface NormalizedIncoming {
  channel: ChannelType;
  senderId: string;
  customerName?: string;
  text: string;
}

interface NormalizedComment {
  platform: "facebook" | "instagram";
  commentId: string;
  postId?: string;
  authorId?: string;
  authorName?: string;
  commentText: string;
}

function extractIncomingComments(body: Record<string, unknown>): NormalizedComment[] {
  const out: NormalizedComment[] = [];
  const obj = String(body.object || "");
  if (obj !== "page" && obj !== "instagram") return out;

  const entries = (Array.isArray(body.entry) ? body.entry : []) as Array<Record<string, unknown>>;
  for (const entry of entries) {
    const entryId = String(entry.id || "").trim();
    const changes = (Array.isArray(entry.changes) ? entry.changes : []) as Array<Record<string, unknown>>;

    for (const ch of changes) {
      const field = String(ch.field || "");
      const val = (ch.value || {}) as Record<string, unknown>;

      if (obj === "page" && field === "feed" && String(val.item || "") === "comment") {
        const verb = String(val.verb || "add");
        if (verb !== "add") continue;

        const commentId = String(val.comment_id || "").trim();
        const commentText = String(val.message || "").trim();
        const from = (val.from || {}) as Record<string, unknown>;
        const authorId = String(from.id || "").trim();
        const authorName = String(from.name || "").trim() || undefined;
        const postId = String(val.post_id || "").trim() || undefined;

        if (!commentId || !commentText) continue;
        if (authorId && entryId && authorId === entryId) continue;

        out.push({
          platform: "facebook",
          commentId,
          postId,
          authorId: authorId || undefined,
          authorName,
          commentText,
        });
      }

      if (obj === "instagram" && field === "comments") {
        const commentId = String(val.id || "").trim();
        const commentText = String(val.text || "").trim();
        const from = (val.from || {}) as Record<string, unknown>;
        const media = (val.media || {}) as Record<string, unknown>;
        const authorId = String(from.id || "").trim();
        const authorName = String(from.username || "").trim() || undefined;
        const postId = String(media.id || "").trim() || undefined;

        if (!commentId || !commentText) continue;
        if (authorId && entryId && authorId === entryId) continue;

        out.push({
          platform: "instagram",
          commentId,
          postId,
          authorId: authorId || undefined,
          authorName,
          commentText,
        });
      }
    }
  }

  return out;
}

function extractIncomingMessages(body: Record<string, unknown>): NormalizedIncoming[] {
  const out: NormalizedIncoming[] = [];
  const obj = String(body.object || "");
  const entries = (Array.isArray(body.entry) ? body.entry : []) as Array<Record<string, unknown>>;

  // 1) WhatsApp Cloud API
  if (obj === "whatsapp_business_account") {
    for (const entry of entries) {
      const changes = (Array.isArray(entry.changes) ? entry.changes : []) as Array<Record<string, unknown>>;
      for (const ch of changes) {
        const val = (ch.value || {}) as Record<string, unknown>;
        const contacts = (Array.isArray(val.contacts) ? val.contacts : []) as Array<Record<string, unknown>>;
        const nameMap = new Map<string, string>();
        for (const c of contacts) {
          const waId = String(c.wa_id || "");
          const profileName = String((c.profile as Record<string, unknown> | undefined)?.name || "");
          if (waId && profileName) nameMap.set(waId, profileName);
        }

        const msgs = (Array.isArray(val.messages) ? val.messages : []) as Array<Record<string, unknown>>;
        for (const m of msgs) {
          if (m.type === "text") {
            const from = String(m.from || "");
            const text = String((m.text as Record<string, unknown> | undefined)?.body || "").trim();
            if (from && text) {
              out.push({ channel: "whatsapp", senderId: from, customerName: nameMap.get(from), text });
            }
          }
        }
      }
    }
    return out;
  }

  // 2) Facebook Messenger & Instagram DM
  if (obj === "page" || obj === "instagram") {
    const channel: ChannelType = obj === "instagram" ? "instagram" : "messenger";
    for (const entry of entries) {
      const messaging = (Array.isArray(entry.messaging) ? entry.messaging : []) as Array<Record<string, unknown>>;
      for (const ev of messaging) {
        const msg = ev.message as Record<string, unknown> | undefined;
        if (!msg || msg.is_echo) continue;
        const senderId = String((ev.sender as Record<string, unknown> | undefined)?.id || "");
        const text = String(msg.text || "").trim();
        if (senderId && text) {
          out.push({ channel, senderId, text });
        }
      }
    }
  }

  return out;
}

// Meta Webhook Verification Challenge (GET)
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token");
  const challenge = req.nextUrl.searchParams.get("hub.challenge");
  const expected = process.env.META_VERIFY_TOKEN || process.env.MONITORING_WEBHOOK_SECRET;

  if (mode === "subscribe" && token && expected && token === expected) {
    return new NextResponse(challenge || "OK", { status: 200 });
  }
  return NextResponse.json({ error: "Verification failed" }, { status: 403 });
}

// Incoming Customer Messages (POST)
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const sig = req.headers.get("x-hub-signature-256");

  if (!verifyMetaSignature(rawBody, sig)) {
    return NextResponse.json({ error: "Invalid Meta signature" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const incoming = extractIncomingMessages(body);
  const comments = extractIncomingComments(body);

  if (comments.length > 0) {
    after(async () => {
      for (const c of comments) {
        try {
          await handleIncomingMetaComment({
            clientId: "ace-gear",
            platform: c.platform,
            commentId: c.commentId,
            postId: c.postId,
            authorId: c.authorId,
            authorName: c.authorName,
            commentText: c.commentText,
          });
        } catch (err) {
          console.error("Meta comment handler failed:", err);
        }
      }
    });
  }

  if (incoming.length === 0) {
    return NextResponse.json({ ok: true, processed: 0, commentsQueued: comments.length });
  }

  const db = getSupabaseAdmin();
  const csMode = (process.env.CS_AGENT_MODE || "approval").toLowerCase();
  const adminChatId = process.env.ADMIN_CHAT_ID;

  for (const item of incoming) {
    // إذا كانت المحادثة محوّلة لإنسان، لا يتدخل البوت
    if (db) {
      const { data: sess } = await db
        .from("ops_chat_sessions")
        .select("human_takeover")
        .eq("channel", item.channel)
        .eq("sender_id", item.senderId)
        .maybeSingle();

      if (sess?.human_takeover) {
        if (adminChatId) {
          await sendTelegramMessage(
            adminChatId,
            `💬 رسالة جديدة من عميل في وضع الرد اليدوي (${item.channel} | ${item.senderId}):\n"${item.text}"`
          );
        }
        continue;
      }
    }

    const result = await runCustomerServiceAgent({
      channel: item.channel,
      senderId: item.senderId,
      customerName: item.customerName,
      messageText: item.text,
    });

    if (csMode === "auto") {
      await sendMetaReply(item.channel, item.senderId, result.reply);
      if (db) {
        await db.from("ops_chat_messages").insert({
          channel: item.channel,
          sender_id: item.senderId,
          role: "assistant",
          content: result.reply,
        });
      }
    } else {
      // وضع المراجعة (الأول 5 أيام): يُرسل الرد المقترح على 7oksha للموافقة قبل الإرسال
      const taskId = `cs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (db) {
        await db.from("ops_pending_approvals").insert({
          id: taskId,
          task_type: "send_customer_reply",
          status: "pending",
          payload: {
            channel: item.channel,
            sender_id: item.senderId,
            customer_name: item.customerName || item.senderId,
            customer_text: item.text,
            proposed_reply: result.reply,
          },
        });
      }

      if (adminChatId) {
        const toolsInfo = result.toolsUsed.length > 0 ? result.toolsUsed.join(", ") : "بدون أدوات";
        await sendTelegramMessage(
          adminChatId,
          `💬 رسالة عميل (${item.channel.toUpperCase()} — ${item.customerName || item.senderId}):\n"${item.text}"\n\n🤖 الرد المقترح (${result.provider} | أدوات: ${toolsInfo}):\n${result.reply}`,
          approvalKeyboard(taskId)
        );
      }
    }
  }

  return NextResponse.json({ ok: true, processed: incoming.length, commentsQueued: comments.length, mode: csMode });
}