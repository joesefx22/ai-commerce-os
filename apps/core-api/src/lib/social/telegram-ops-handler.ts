import { uploadToCloudinary } from "../media/cloudinary";
import {
  formatModelsRadarTelegram,
  formatSystemStatusTelegram,
  runFullSystemStatus,
  runModelsRadar,
} from "../ops/system-monitor";
import { buildBrandedCarouselUrls, buildBrandedSocialCardUrl } from "./card-generator";
import { generateContentIdeasFromRealData } from "./content-ideas";
import {
  cleanupPostCloudinaryMedia,
  handleIncomingMetaComment,
  publishSocialPost,
  type SocialMediaItem,
  type SocialPostRecord,
} from "./meta-publisher";
import { generateSmartCarousel, generateSmartSocialPost, type ContentPillar } from "./social-brain";
import {
  buildAdBudgetPlan,
  checkMetaConnectionReport,
  fetchMetaInsightsReport,
  searchMetaAdLibraryReport,
} from "./meta-intelligence";

export interface TelegramUpdateLike {
  message?: {
    message_id?: number;
    chat?: { id?: number | string };
    text?: string;
    caption?: string;
    photo?: Array<{ file_id: string; width?: number; height?: number }>;
    video?: { file_id: string; mime_type?: string; file_name?: string };
    document?: { file_id: string; mime_type?: string; file_name?: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: { message_id?: number; chat?: { id?: number | string } };
  };
}

function getTgEnv() {
  return {
    token: (process.env.TELEGRAM_BOT_TOKEN || "").trim(),
    adminChatId: (
      process.env.ADMIN_CHAT_ID ||
      process.env.TELEGRAM_ADMIN_CHAT_ID ||
      process.env.TELEGRAM_CHAT_ID ||
      ""
    ).trim(),
  };
}

function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return { url, key };
}

export function shouldHandleOpsOrSocialUpdate(update: TelegramUpdateLike, explicitAdminId?: string): boolean {
  const adminId = (explicitAdminId || getTgEnv().adminChatId).trim();

  if (update.callback_query) {
    const chatId = String(update.callback_query.message?.chat?.id || "");
    if (adminId && chatId !== adminId) return false;
    return String(update.callback_query.data || "").startsWith("social:");
  }

  const msg = update.message;
  const chatId = String(msg?.chat?.id || "");
  if (!msg || !chatId) return false;
  if (adminId && chatId !== adminId) return false;

  const text = (msg.text || msg.caption || "").trim().replace(/^(\/[a-z_]+)@\w+/i, "$1");
  if (/^\/(status|models|post|card|carousel|make_reel|social_queue|meta_check|insights|ads_spy|ad_budget|sim_comment|ideas)(\s|$)/i.test(text)) return true;
  if (Boolean(msg.photo?.length || msg.video)) return true;

  return false;
}

async function tgCall(
  method: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; description?: string; result?: unknown }> {
  const { token } = getTgEnv();
  if (!token) return { ok: false, description: "Missing TELEGRAM_BOT_TOKEN" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: unknown;
    };
    return {
      ok: Boolean(res.ok && data.ok !== false),
      description: data.description || (!res.ok ? `HTTP ${res.status}` : undefined),
      result: data.result,
    };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

async function fetchSlideBufferWithFallback(url: string): Promise<{ buffer: Buffer; finalUrl: string }> {
  const tryFetch = async (u: string) => {
    const res = await fetch(u, { signal: AbortSignal.timeout(18000) });
    if (!res.ok) {
      const cldErr = res.headers.get("x-cld-error") || res.statusText;
      throw new Error(`Cloudinary HTTP ${res.status}: ${cldErr}`);
    }
    return Buffer.from(await res.arrayBuffer());
  };

  try {
    return { buffer: await tryFetch(url), finalUrl: url };
  } catch {
    // Fallback تلقائي لـ Arial لو خط Cairo-Bold رجّع أي خطأ على Cloudinary
    const arialUrl = url.replace(/Cairo-Bold\.ttf/g, "Arial");
    if (arialUrl !== url) {
      return { buffer: await tryFetch(arialUrl), finalUrl: arialUrl };
    }
    throw new Error(`Failed fetching rendered slide: ${url.slice(0, 80)}`);
  }
}

async function sendMediaGroupBuffers(
  chatId: string | number,
  slides: Array<{ buffer: Buffer; caption?: string }>
): Promise<{ ok: boolean; description?: string }> {
  const { token } = getTgEnv();
  if (!token) return { ok: false, description: "Missing TELEGRAM_BOT_TOKEN" };

  const form = new FormData();
  form.append("chat_id", String(chatId));
  const mediaMeta = slides.map((s, idx) => ({
    type: "photo",
    media: `attach://slide${idx}`,
    ...(s.caption ? { caption: s.caption.slice(0, 1000) } : {}),
  }));
  form.append("media", JSON.stringify(mediaMeta));

  slides.forEach((s, idx) => {
    form.append(`slide${idx}`, new Blob([new Uint8Array(s.buffer)], { type: "image/jpeg" }), `slide_${idx + 1}.jpg`);
  });

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMediaGroup`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    return { ok: Boolean(res.ok && data.ok !== false), description: data.description || (!res.ok ? `HTTP ${res.status}` : undefined) };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

async function sendPhotoBuffer(
  chatId: string | number,
  buffer: Buffer,
  caption: string,
  replyMarkup?: Record<string, unknown>
): Promise<{ ok: boolean; description?: string }> {
  const { token } = getTgEnv();
  if (!token) return { ok: false, description: "Missing TELEGRAM_BOT_TOKEN" };

  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("photo", new Blob([new Uint8Array(buffer)], { type: "image/jpeg" }), "card.jpg");
  form.append("caption", caption.slice(0, 1000));
  if (replyMarkup) form.append("reply_markup", JSON.stringify(replyMarkup));

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(25000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    return { ok: Boolean(res.ok && data.ok !== false), description: data.description || (!res.ok ? `HTTP ${res.status}` : undefined) };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

async function sendText(chatId: string | number, text: string, replyMarkup?: Record<string, unknown>) {
  return tgCall("sendMessage", {
    chat_id: chatId,
    text,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function downloadTgMedia(fileId: string): Promise<{ buffer: Buffer; filename: string }> {
  const { token } = getTgEnv();
  const infoRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`);
  const info = (await infoRes.json()) as { ok?: boolean; result?: { file_path?: string } };
  const filePath = info.result?.file_path;
  if (!filePath) throw new Error("Could not resolve Telegram file_path");

  const fileRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`, {
    signal: AbortSignal.timeout(45000),
  });
  if (!fileRes.ok) throw new Error(`Failed downloading Telegram file (${fileRes.status})`);
  const arr = await fileRes.arrayBuffer();
  const filename = filePath.split("/").pop() || "telegram-media.bin";
  return { buffer: Buffer.from(arr), filename };
}

async function saveSocialDraft(draft: {
  clientId?: string;
  postType: "reel" | "image" | "carousel" | "story";
  contentPillar?: ContentPillar;
  title: string;
  caption: string;
  hashtags: string[];
  mediaItems: SocialMediaItem[];
  utmUrl?: string;
  chatId: string | number;
}): Promise<SocialPostRecord> {
  const { url, key } = getSupabaseEnv();
  const res = await fetch(`${url}/rest/v1/social_posts`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      client_id: draft.clientId || "ace-gear",
      post_type: draft.postType,
      content_pillar: draft.contentPillar || "product_spotlight",
      platforms: ["facebook", "instagram"],
      title: draft.title,
      caption: draft.caption,
      hashtags: draft.hashtags,
      media_items: draft.mediaItems,
      utm_url: draft.utmUrl || null,
      status: "pending_approval",
      telegram_chat_id: String(draft.chatId),
    }),
  });
  const rows = (await res.json()) as SocialPostRecord[];
  if (!res.ok || !Array.isArray(rows) || rows.length === 0) {
    throw new Error(`Supabase social_posts insert failed (${res.status}) — تأكد من تنفيذ 001_social_automation.sql`);
  }
  return rows[0];
}

function socialApprovalKeyboard(postId: string) {
  return {
    inline_keyboard: [
      [
        { text: "🚀 نشر الآن (FB + IG)", callback_data: `social:pub:${postId}` },
        { text: "⏰ جدولة النهارده 8م", callback_data: `social:sched:${postId}` },
      ],
      [{ text: "🗑️ إلغاء ومسح الميديا", callback_data: `social:cancel:${postId}` }],
    ],
  };
}

async function triggerGithubStudioRender(archetype = "auto"): Promise<string> {
  const token = (process.env.GITHUB_TOKEN || "").trim();
  const repo = (process.env.GITHUB_REPO || "joesefx22/ai-commerce-os").trim();
  if (!token) {
    return "⚠️ أضف GITHUB_TOKEN في Vercel Environment Variables عشان /make_reel يشغّل GitHub Actions أوتوماتيك.";
  }

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/studio-v3-render.yml/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          project_dir: "studio/benchmarks/golden-01-cinematic",
          voice: "Orus",
          archetype,
          quality: "preview-540p",
        },
      }),
    }
  );

  if (res.status === 204 || res.ok) {
    return `🎬 تم تشغيل استوديو الفيديو V3.5 على GitHub Actions (ستايل: ${archetype} | Preview 540p)!\nأول ما يخلص هيبعتلك إشعار هنا فوراً.`;
  }
  return `❌ تعذّر تشغيل Workflow (${res.status}) — راجع صلاحية Actions:Write في GITHUB_TOKEN.`;
}

async function handleSocialCallback(cb: NonNullable<TelegramUpdateLike["callback_query"]>): Promise<boolean> {
  const data = cb.data || "";
  if (!data.startsWith("social:")) return false;

  const [, action, postId] = data.split(":");
  const chatId = cb.message?.chat?.id;
  const { url, key } = getSupabaseEnv();

  await tgCall("answerCallbackQuery", { callback_query_id: cb.id, text: "جاري التنفيذ..." });

  const fetchRes = await fetch(`${url}/rest/v1/social_posts?id=eq.${encodeURIComponent(postId)}&limit=1`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  const rows = (await fetchRes.json()) as SocialPostRecord[];
  const post = rows[0];
  if (!post || !chatId) {
    if (chatId) await sendText(chatId, "⚠️ البوست ده غير موجود أو اتحذف بالفعل.");
    return true;
  }

  if (action === "cancel") {
    await cleanupPostCloudinaryMedia(post.media_items || []);
    await fetch(`${url}/rest/v1/social_posts?id=eq.${encodeURIComponent(postId)}`, {
      method: "PATCH",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "cancelled", cloudinary_cleaned: true, updated_at: new Date().toISOString() }),
    });
    await sendText(chatId, "🗑️ تم إلغاء البوست ومسح ملفاته من Cloudinary للحفاظ على المساحة.");
    return true;
  }

  if (action === "sched") {
    const now = new Date();
    const target = new Date(now);
    target.setUTCHours(18, 0, 0, 0);
    if (target.getTime() <= now.getTime() + 10 * 60 * 1000) {
      target.setUTCDate(target.getUTCDate() + 1);
    }
    await fetch(`${url}/rest/v1/social_posts?id=eq.${encodeURIComponent(postId)}`, {
      method: "PATCH",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "scheduled",
        scheduled_at: target.toISOString(),
        updated_at: new Date().toISOString(),
      }),
    });
    await sendText(
      chatId,
      `⏰ تمام! البوست اتجدول للنشر التلقائي الساعة 8:00 مساءً بتوقيت القاهرة (${target.toISOString().slice(0, 10)}).\nأول ما ينزل هبعتلك تأكيد وأمسح الملف من Cloudinary.`
    );
    return true;
  }

  if (action === "pub") {
    try {
      const result = await publishSocialPost(post);
      if (result.mode === "dry_run") {
        await sendText(
          chatId,
          `📦 البوست جاهز ومرفوع بنجاح على Cloudinary!\n${result.warnings.join("\n")}\n\n🔗 رابط المعاينة:\n${post.media_items[0]?.url || "نص فقط"}`
        );
      } else {
        await fetch(`${url}/rest/v1/social_posts?id=eq.${encodeURIComponent(postId)}`, {
          method: "PATCH",
          headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "published",
            published_at: new Date().toISOString(),
            meta_fb_post_id: result.fbPostId || null,
            meta_ig_media_id: result.igMediaId || null,
            cloudinary_cleaned: result.cleanedCloudinary,
            updated_at: new Date().toISOString(),
          }),
        });
        await sendText(
          chatId,
          `✅ تم النشر بنجاح!\n📘 Facebook ID: ${result.fbPostId || "-"}\n📸 Instagram ID: ${result.igMediaId || "-"}\n🧹 تنظيف Cloudinary: ${result.cleanedCloudinary ? "تم تصفير المساحة ✅" : "معلّق"}`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await sendText(chatId, `❌ حصل خطأ وقت النشر:\n${msg}`);
    }
    return true;
  }

  return true;
}

export async function handleOpsAndSocialTelegramUpdate(update: TelegramUpdateLike): Promise<boolean> {
  try {
    if (update.callback_query) {
      return await handleSocialCallback(update.callback_query);
    }

    const msg = update.message;
    const chatId = msg?.chat?.id;
    if (!msg || !chatId) return false;

    const text = (msg.text || msg.caption || "").trim().replace(/^(\/[a-z_]+)@\w+/i, "$1");

    if (/^\/status(\s|$)/i.test(text)) {
      const report = await runFullSystemStatus();
      await sendText(chatId, formatSystemStatusTelegram(report));
      return true;
    }

    if (/^\/models(\s|$)/i.test(text)) {
      const report = await runModelsRadar();
      await sendText(chatId, formatModelsRadarTelegram(report));
      return true;
    }

    if (/^\/social_queue(\s|$)/i.test(text)) {
      const { url, key } = getSupabaseEnv();
      const [postsRes, commentsRes] = await Promise.all([
        fetch(`${url}/rest/v1/social_posts?select=id,post_type,title,status,scheduled_at,created_at&order=created_at.desc&limit=6`, {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
        }),
        fetch(`${url}/rest/v1/social_comments?select=intent&order=created_at.desc&limit=50`, {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
        }),
      ]);
      const posts = postsRes.ok ? ((await postsRes.json()) as Array<Record<string, string>>) : [];
      const comments = commentsRes.ok ? ((await commentsRes.json()) as Array<{ intent: string }>) : [];
      const lines = ["📅 طابور السوشيال ميديا (آخر 6 بوستات):", ""];
      if (posts.length === 0) {
        lines.push("لا توجد بوستات بعد. جرّب /carousel أو /card أو ابعت صورة/فيديو هنا.");
      } else {
        for (const p of posts) {
          lines.push(`• [${p.status}] (${p.post_type}) ${p.title || p.id.slice(0, 8)}${p.scheduled_at ? ` ⏰ ${p.scheduled_at.slice(0, 16)}` : ""}`);
        }
      }
      if (comments.length > 0) {
        const counts: Record<string, number> = {};
        for (const c of comments) counts[c.intent] = (counts[c.intent] || 0) + 1;
        lines.push("", `💬 تحليل آخر ${comments.length} كومنت:`, ...Object.entries(counts).map(([k, v]) => `• ${k}: ${v}`));
      }
      await sendText(chatId, lines.join("\n"));
      return true;
    }

    if (/^\/meta_check(\s|$)/i.test(text)) {
      const report = await checkMetaConnectionReport();
      await sendText(chatId, report);
      return true;
    }

    if (/^\/insights(\s|$)/i.test(text)) {
      await sendText(chatId, "📊 جاري سحب إحصائيات Facebook و Instagram...");
      const report = await fetchMetaInsightsReport("ace-gear");
      await sendText(chatId, report);
      return true;
    }

    if (/^\/ads_spy(\s|$)/i.test(text)) {
      const kw = text.replace(/^\/ads_spy\s*/i, "").trim() || "بادل";
      await sendText(chatId, `🕵️ جاري فحص إعلانات المنافسين النشطة في مصر لكلمة "${kw}"...`);
      const report = await searchMetaAdLibraryReport(kw);
      await sendText(chatId, report);
      return true;
    }

    if (/^\/ad_budget(\s|$)/i.test(text)) {
      const parts = text.replace(/^\/ad_budget\s*/i, "").trim().split(/\s+/).map(Number);
      const report = buildAdBudgetPlan(parts[0], parts[1], Number.isFinite(parts[2]) ? parts[2] : 120);
      await sendText(chatId, report);
      return true;
    }

    if (/^\/ideas(\s|$)/i.test(text)) {
      await sendText(chatId, "💡 جاري تحليل المخزون الحقيقي وأسئلة العملاء لتوليد 3 أفكار محتوى...");
      const report = await generateContentIdeasFromRealData("ace-gear");
      await sendText(chatId, report);
      return true;
    }

    if (/^\/sim_comment(\s|$)/i.test(text)) {
      const sample = text.replace(/^\/sim_comment\s*/i, "").trim();
      if (!sample) {
        await sendText(
          chatId,
          "🧪 اختبر محرك كومنتات Meta محلياً (بدون الحاجة لربط ميتا):
/sim_comment بكام مضرب بابولات Technical Viper؟
أو جرّب شكوى أو سبام وشوف التصنيف والتسجيل والتنبيه."
        );
        return true;
      }
      const simId = `sim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const res = await handleIncomingMetaComment({
        clientId: "ace-gear",
        platform: "instagram",
        commentId: simId,
        authorName: "Sim Tester",
        commentText: sample,
      });
      await sendText(
        chatId,
        `🧪 نتيجة اختبار كومنت Meta (Dry Run — بدون إرسال لـ Meta):\n• النص: "${sample}"\n• التصنيف (Intent): ${res.intent}\n• الإجراء: ${res.action}\n• اتسجل في Supabase: social_comments (${simId})\n\n💡 عند ربط Meta لاحقاً هيشتغل الرد العام والـ DM وإخفاء السبام تلقائياً.`
      );
      return true;
    }

    if (/^\/make_reel(\s|$)/i.test(text)) {
      const arg = text.replace(/^\/make_reel\s*/i, "").trim().toLowerCase();
      const archetype = ["cinematic", "dynamic", "luxury"].includes(arg) ? arg : "auto";
      const out = await triggerGithubStudioRender(archetype);
      await sendText(chatId, out);
      return true;
    }

    if (/^\/carousel(\s|$)/i.test(text)) {
      const topic = text.replace(/^\/carousel\s*/i, "").trim();
      if (!topic) {
        await sendText(
          chatId,
          "📚 لإنشاء كاروسيل من 5 سلايدات مصممة بهوية البراند + كابشن ذكي، اكتب:\n/carousel إزاي تختار أول مضرب بادل حسب مستواك"
        );
        return true;
      }

      await sendText(chatId, "⏳ جاري كتابة وتصميم 5 سلايدات كاروسيل بهوية البراند...");
      const plan = await generateSmartCarousel({ topic, slidesCount: 5 });
      const cards = await buildBrandedCarouselUrls({
        clientId: "ace-gear",
        slides: plan.slides.map((s) => ({
          headline: s.headline,
          subline: s.subline,
          badgeText: s.badgeText,
        })),
      });

      const mediaItems: SocialMediaItem[] = cards.map((c) => ({
        url: c.imageUrl,
        public_id: c.publicId,
        resource_type: "image",
      }));

      const draft = await saveSocialDraft({
        postType: "carousel",
        contentPillar: plan.contentPillar,
        title: plan.title,
        caption: plan.caption,
        hashtags: plan.hashtags,
        mediaItems,
        utmUrl: plan.utmUrl,
        chatId,
      });

      const renderedSlides = await Promise.all(
        cards.map(async (c, idx) => {
          const fetched = await fetchSlideBufferWithFallback(c.imageUrl);
          return {
            buffer: fetched.buffer,
            caption: idx === 0 ? `📚 كاروسيل (${cards.length} سلايدات) — ${plan.title}` : undefined,
          };
        })
      );
      const mg = await sendMediaGroupBuffers(chatId, renderedSlides);

      const fallbackNote = mg.ok
        ? ""
        : `\n\n⚠️ تعذّر عرض الألبوم مباشرة (${mg.description || "Telegram fetch error"}).\nروابط السلايدات:\n${cards.map((c) => `${c.slideNumber}) ${c.imageUrl}`).join("\n")}`;

      await sendText(
        chatId,
        `🤖 الكابشن المولّد (${plan.provider} | محور: ${plan.contentPillar}):\n\n${draft.caption}\n\n${draft.hashtags.join(" ")}${fallbackNote}`,
        socialApprovalKeyboard(draft.id)
      );
      return true;
    }

    if (/^\/card(\s|$)/i.test(text)) {
      const raw = text.replace(/^\/card\s*/i, "").trim();
      if (!raw) {
        await sendText(
          chatId,
          "🎨 لإنشاء بوست صورة مصمم بهوية البراند (1080×1350)، ابعته بالشكل ده (تقدر ترفق معاه صورة منتج):\n/card مضرب Babolat Viper 2026 | 11,500 ج.م | أصلي ومفحوص 100%"
        );
        return true;
      }

      await sendText(chatId, "🎨 جاري تصميم الكارت وكتابة الكابشن...");
      const [headline, priceBadge, badgeText] = raw.split("|").map((s) => s.trim());
      let sourcePublicId: string | undefined;
      if (msg.photo && msg.photo.length > 0) {
        const largest = msg.photo[msg.photo.length - 1];
        const dl = await downloadTgMedia(largest.file_id);
        const up = await uploadToCloudinary({
          file: dl.buffer,
          folder: "ace-gear/social-inbox",
          resourceType: "image",
          filename: dl.filename,
        });
        sourcePublicId = up.publicId;
      }

      const [card, smart] = await Promise.all([
        buildBrandedSocialCardUrl({
          clientId: "ace-gear",
          format: "post_4_5",
          sourcePublicId,
          headline: headline || "Ace Gear Store",
          priceBadge: priceBadge || undefined,
          badgeText: badgeText || "أصلي ومفحوص 100%",
        }),
        generateSmartSocialPost({
          rawNote: `${headline} ${priceBadge ? `- السعر ${priceBadge}` : ""} ${badgeText ? `(${badgeText})` : ""}`,
          postType: "image",
        }),
      ]);

      const draft = await saveSocialDraft({
        postType: "image",
        contentPillar: smart.contentPillar,
        title: headline || "Branded Card",
        caption: smart.caption,
        hashtags: smart.hashtags,
        mediaItems: [{ url: card.imageUrl, public_id: card.publicId, resource_type: "image" }],
        utmUrl: smart.utmUrl,
        chatId,
      });

      const fetchedCard = await fetchSlideBufferWithFallback(card.imageUrl);
      const photoRes = await sendPhotoBuffer(
        chatId,
        fetchedCard.buffer,
        `🎨 جاهز للموافقة (${smart.provider})\n\n${draft.caption}\n\n${draft.hashtags.join(" ")}`,
        socialApprovalKeyboard(draft.id)
      );

      if (!photoRes.ok) {
        await sendText(
          chatId,
          `⚠️ تعذّر إرسال الصورة مباشرة (${photoRes.description}).\n🔗 رابط التصميم:\n${card.imageUrl}\n\n${draft.caption}`,
          socialApprovalKeyboard(draft.id)
        );
      }
      return true;
    }

    const hasMedia = Boolean(msg.photo?.length || msg.video);
    const isPostCmd = /^\/post(\s|$)/i.test(text);
    if (isPostCmd || hasMedia) {
      const rawNote = text.replace(/^\/post\s*/i, "").trim();
      if (isPostCmd && !rawNote && !hasMedia) {
        await sendText(
          chatId,
          "📣 ابعت أي صورة أو فيديو مع سطر وصف، أو اكتب:\n/post عرض جديد على مضرب بابولات 2026\nوهرفعه على Cloudinary وأكتبلك كابشن مصري ذكي بمهارة السوشيال وأزرار النشر."
        );
        return true;
      }

      await sendText(chatId, "☁️ جاري رفع الميديا وتجهيز الكابشن...");
      const mediaItems: SocialMediaItem[] = [];
      let postType: "reel" | "image" = "image";

      if (msg.video) {
        postType = "reel";
        const dl = await downloadTgMedia(msg.video.file_id);
        const up = await uploadToCloudinary({
          file: dl.buffer,
          folder: "ace-gear/social-inbox",
          resourceType: "video",
          filename: msg.video.file_name || dl.filename,
        });
        mediaItems.push({ url: up.url, public_id: up.publicId, resource_type: "video" });
      } else if (msg.photo && msg.photo.length > 0) {
        const largest = msg.photo[msg.photo.length - 1];
        const dl = await downloadTgMedia(largest.file_id);
        const up = await uploadToCloudinary({
          file: dl.buffer,
          folder: "ace-gear/social-inbox",
          resourceType: "image",
          filename: dl.filename,
        });
        mediaItems.push({ url: up.url, public_id: up.publicId, resource_type: "image" });
      }

      const smart = await generateSmartSocialPost({ rawNote, postType });
      const draft = await saveSocialDraft({
        postType,
        contentPillar: smart.contentPillar,
        title: rawNote.slice(0, 60) || "Telegram Social Post",
        caption: smart.caption,
        hashtags: smart.hashtags,
        mediaItems,
        utmUrl: smart.utmUrl,
        chatId,
      });

      await sendText(
        chatId,
        `✅ مسودة ${postType === "reel" ? "ريل" : "بوست"} جاهزة (${smart.provider} | محور: ${smart.contentPillar}):\n\n${draft.caption}\n\n${draft.hashtags.join(" ")}${mediaItems[0] ? `\n\n☁️ رابط Cloudinary:\n${mediaItems[0].url}` : ""}`,
        socialApprovalKeyboard(draft.id)
      );
      return true;
    }

    return false;
  } catch (err) {
    const cid = update.message?.chat?.id || update.callback_query?.message?.chat?.id;
    if (cid) {
      await sendText(cid, `⚠️ حصل خطأ في أمر الأتمتة/المراقبة:\n${err instanceof Error ? err.message : String(err)}`);
    }
    return true;
  }
}