import { getBrandConfig } from "../brands/registry";
import { getSupabaseAdmin } from "../db/supabase";
import { deleteFromCloudinary } from "../media/cloudinary";
import { sendAdminTelegramMessage } from "../telegram";

const GRAPH_VERSION = "v21.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export interface SocialMediaItem {
  url: string;
  public_id: string;
  resource_type: "image" | "video";
}

export interface SocialPostRecord {
  id: string;
  client_id: string;
  post_type: "reel" | "image" | "carousel" | "story";
  platforms: string[];
  content_pillar: string;
  title?: string | null;
  caption: string;
  hashtags: string[];
  media_items: SocialMediaItem[];
  product_sku?: string | null;
  utm_url?: string | null;
  status: string;
  scheduled_at?: string | null;
  telegram_chat_id?: string | null;
}

export interface PublishResult {
  mode: "live" | "dry_run";
  fbPostId?: string;
  igMediaId?: string;
  cleanedCloudinary: boolean;
  warnings: string[];
}

export function getMetaCredentials() {
  return {
    appId: (process.env.META_APP_ID || "").trim(),
    appSecret: (process.env.META_APP_SECRET || "").trim(),
    pageId: (process.env.META_PAGE_ID || "").trim(),
    igAccountId: (process.env.META_IG_ACCOUNT_ID || "").trim(),
    pageAccessToken: (process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || "").trim(),
    adLibraryToken: (
      process.env.META_AD_LIBRARY_TOKEN ||
      process.env.META_PAGE_ACCESS_TOKEN ||
      process.env.META_ACCESS_TOKEN ||
      ""
    ).trim(),
  };
}

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Atomically transitions a post into status = "publishing" only if its current status
 * is in `allowedStatuses`, preventing double-publishing across double-clicks or overlapping crons.
 */
export async function claimPostForPublishing(
  postId: string,
  allowedStatuses: string[]
): Promise<{ post: SocialPostRecord | null; error?: string }> {
  const db = getSupabaseAdmin();
  if (!db) return { post: null, error: "Supabase not configured" };

  const { data, error } = await db
    .from("social_posts")
    .update({ status: "publishing", updated_at: new Date().toISOString() })
    .eq("id", postId)
    .in("status", allowedStatuses)
    .select("*")
    .maybeSingle();

  if (error) return { post: null, error: error.message };
  return { post: (data as SocialPostRecord | null) ?? null };
}

function buildFullCaption(post: SocialPostRecord): string {
  const parts = [post.caption.trim()];
  if (post.utm_url) parts.push(`🔗 اطلب من هنا: ${post.utm_url}`);
  if (post.hashtags && post.hashtags.length > 0) {
    parts.push(post.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" "));
  }
  return parts.join("\n\n");
}

async function publishToFacebook(
  post: SocialPostRecord,
  fullCaption: string,
  pageId: string,
  token: string
): Promise<string> {
  const first = post.media_items[0];
  if (!first) {
    const res = await fetch(`${GRAPH_BASE}/${pageId}/feed`, {
      method: "POST",
      body: new URLSearchParams({ message: fullCaption, access_token: token }),
      signal: AbortSignal.timeout(25000),
    });
    const data = (await res.json()) as { id?: string; error?: { message?: string } };
    if (!res.ok || !data.id) throw new Error(`FB feed failed: ${data.error?.message || res.status}`);
    return data.id;
  }

  if (first.resource_type === "video" || post.post_type === "reel") {
    const res = await fetch(`${GRAPH_BASE}/${pageId}/videos`, {
      method: "POST",
      body: new URLSearchParams({
        file_url: first.url,
        description: fullCaption,
        access_token: token,
      }),
      signal: AbortSignal.timeout(35000),
    });
    const data = (await res.json()) as { id?: string; error?: { message?: string } };
    if (!res.ok || !data.id) throw new Error(`FB video failed: ${data.error?.message || res.status}`);
    return data.id;
  }

  if (post.media_items.length > 1) {
    const attachedIds: Array<{ media_fbid: string }> = [];
    for (const item of post.media_items) {
      const up = await fetch(`${GRAPH_BASE}/${pageId}/photos`, {
        method: "POST",
        body: new URLSearchParams({
          url: item.url,
          published: "false",
          access_token: token,
        }),
        signal: AbortSignal.timeout(25000),
      });
      const d = (await up.json()) as { id?: string; error?: { message?: string } };
      if (!up.ok || !d.id) throw new Error(`FB carousel photo failed: ${d.error?.message || up.status}`);
      attachedIds.push({ media_fbid: d.id });
    }
    const params = new URLSearchParams({ message: fullCaption, access_token: token });
    attachedIds.forEach((obj, i) => params.append(`attached_media[${i}]`, JSON.stringify(obj)));
    const feedRes = await fetch(`${GRAPH_BASE}/${pageId}/feed`, {
      method: "POST",
      body: params,
      signal: AbortSignal.timeout(25000),
    });
    const feedData = (await feedRes.json()) as { id?: string; error?: { message?: string } };
    if (!feedRes.ok || !feedData.id) {
      throw new Error(`FB carousel publish failed: ${feedData.error?.message || feedRes.status}`);
    }
    return feedData.id;
  }

  const res = await fetch(`${GRAPH_BASE}/${pageId}/photos`, {
    method: "POST",
    body: new URLSearchParams({
      url: first.url,
      caption: fullCaption,
      access_token: token,
    }),
    signal: AbortSignal.timeout(25000),
  });
  const data = (await res.json()) as { id?: string; post_id?: string; error?: { message?: string } };
  if (!res.ok || (!data.id && !data.post_id)) throw new Error(`FB photo failed: ${data.error?.message || res.status}`);
  return data.post_id || data.id || "";
}

async function waitIgContainerReady(creationId: string, token: string): Promise<void> {
  let lastStatus = "UNKNOWN";
  const maxAttempts = 10;

  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(
      `${GRAPH_BASE}/${creationId}?fields=status_code&access_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(12000) }
    );
    if (res.ok) {
      const d = (await res.json()) as { status_code?: string };
      lastStatus = d.status_code || "EMPTY";
      if (lastStatus === "FINISHED" || lastStatus === "PUBLISHED") return;
      if (lastStatus === "ERROR" || lastStatus === "EXPIRED") {
        throw new Error(`Instagram media container failed with status: ${lastStatus}`);
      }
    } else {
      lastStatus = `HTTP_${res.status}`;
    }

    if (i < maxAttempts - 1) {
      await sleep(2500);
    }
  }

  throw new Error(
    `Instagram media container (${creationId}) was not ready after ${maxAttempts} polls (last status: ${lastStatus})`
  );
}

async function publishToInstagram(
  post: SocialPostRecord,
  fullCaption: string,
  igId: string,
  token: string
): Promise<string> {
  if (post.media_items.length === 0) {
    throw new Error("Instagram requires at least 1 image or video");
  }

  let creationId = "";

  if (post.media_items.length > 1) {
    const childIds: string[] = [];
    for (const item of post.media_items.slice(0, 10)) {
      const p = new URLSearchParams({
        is_carousel_item: "true",
        access_token: token,
      });
      if (item.resource_type === "video") {
        p.set("media_type", "VIDEO");
        p.set("video_url", item.url);
      } else {
        p.set("image_url", item.url);
      }
      const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
        method: "POST",
        body: p,
        signal: AbortSignal.timeout(25000),
      });
      const cData = (await cRes.json()) as { id?: string; error?: { message?: string } };
      if (!cRes.ok || !cData.id) throw new Error(`IG child failed: ${cData.error?.message || cRes.status}`);
      childIds.push(cData.id);
    }
    const parentRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
      method: "POST",
      body: new URLSearchParams({
        media_type: "CAROUSEL",
        children: childIds.join(","),
        caption: fullCaption,
        access_token: token,
      }),
      signal: AbortSignal.timeout(25000),
    });
    const parentData = (await parentRes.json()) as { id?: string; error?: { message?: string } };
    if (!parentRes.ok || !parentData.id) {
      throw new Error(`IG carousel failed: ${parentData.error?.message || parentRes.status}`);
    }
    creationId = parentData.id;
  } else {
    const first = post.media_items[0];
    const params = new URLSearchParams({ caption: fullCaption, access_token: token });
    if (first.resource_type === "video" || post.post_type === "reel") {
      params.set("media_type", post.post_type === "story" ? "STORIES" : "REELS");
      params.set("video_url", first.url);
    } else {
      if (post.post_type === "story") params.set("media_type", "STORIES");
      params.set("image_url", first.url);
    }
    const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
      method: "POST",
      body: params,
      signal: AbortSignal.timeout(30000),
    });
    const cData = (await cRes.json()) as { id?: string; error?: { message?: string } };
    if (!cRes.ok || !cData.id) throw new Error(`IG container failed: ${cData.error?.message || cRes.status}`);
    creationId = cData.id;
  }

  await waitIgContainerReady(creationId, token);

  const pubRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
    method: "POST",
    body: new URLSearchParams({ creation_id: creationId, access_token: token }),
    signal: AbortSignal.timeout(25000),
  });
  const pubData = (await pubRes.json()) as { id?: string; error?: { message?: string } };
  if (!pubRes.ok || !pubData.id) throw new Error(`IG publish failed: ${pubData.error?.message || pubRes.status}`);
  return pubData.id;
}

export async function cleanupPostCloudinaryMedia(mediaItems: SocialMediaItem[]): Promise<boolean> {
  if (!mediaItems || mediaItems.length === 0) return true;
  let allCleaned = true;
  for (const m of mediaItems) {
    if (!m.public_id || m.public_id.startsWith("studio-system/")) continue;
    const ok = await deleteFromCloudinary(
      m.public_id,
      m.resource_type === "video" ? "video" : "image"
    ).catch(() => false);
    if (!ok) allCleaned = false;
  }
  return allCleaned;
}

export async function publishSocialPost(post: SocialPostRecord): Promise<PublishResult> {
  const { pageId, igAccountId, pageAccessToken } = getMetaCredentials();
  const fullCaption = buildFullCaption(post);
  const warnings: string[] = [];

  if (!pageAccessToken || (!pageId && !igAccountId)) {
    return {
      mode: "dry_run",
      cleanedCloudinary: false,
      warnings: [
        "مفاتيح Meta (META_PAGE_ACCESS_TOKEN / META_PAGE_ID / META_IG_ACCOUNT_ID) غير مضافة بعد — البوست جاهز ومتخزن.",
      ],
    };
  }

  let fbPostId: string | undefined;
  let igMediaId: string | undefined;

  if (post.platforms.includes("facebook") && pageId) {
    fbPostId = await publishToFacebook(post, fullCaption, pageId, pageAccessToken);
  }
  if (post.platforms.includes("instagram") && igAccountId && post.media_items.length > 0) {
    igMediaId = await publishToInstagram(post, fullCaption, igAccountId, pageAccessToken);
  }

  const cleanedCloudinary = await cleanupPostCloudinaryMedia(post.media_items);

  return {
    mode: "live",
    fbPostId,
    igMediaId,
    cleanedCloudinary,
    warnings,
  };
}

const SPAM_PATTERNS = [
  /https?:\/\//i,
  /تواصل واتس|كسب فلوس|ربح يومي|قروض|forex|crypto|الربح من الانترنت/i,
];

export function classifyCommentIntent(text: string): {
  intent: "price_inquiry" | "product_question" | "objection" | "complaint" | "praise" | "spam" | "other";
  isSpam: boolean;
} {
  const t = text.trim();
  if (SPAM_PATTERNS.some((rx) => rx.test(t))) return { intent: "spam", isSpam: true };
  if (/بكام|السعر|تفاصيل|سعره|تكلفة|price|how much|details|خصم|ترشيح/i.test(t)) {
    return { intent: "price_inquiry", isSpam: false };
  }
  if (/غالي|مضمون|اصلي|أصلي|مستعمل|تقليد|ضمان|شرخ|مضروب|مش ثابت|بيطير|كحول/i.test(t)) {
    return { intent: "objection", isSpam: false };
  }
  if (/مشكلة|اتأخر|تأخير|مكسور|عيب|رجع|استرجاع|سيء|نصب/i.test(t)) {
    return { intent: "complaint", isSpam: false };
  }
  if (
    /مقاس|وزن|كربون|شحن|توصيل|متاح|موجود|فين|عنوان|ثبات|فوحان|تركيز|نوتات|ريحة|تغليف|هدية|رجالي|حريمي|مل|ملي/i.test(
      t
    )
  ) {
    return { intent: "product_question", isSpam: false };
  }
  if (/عاش|جامد|ممتاز|تحفة|ما شاء الله|🔥|👏|❤️/i.test(t)) return { intent: "praise", isSpam: false };
  return { intent: "other", isSpam: false };
}

export async function handleIncomingMetaComment(input: {
  clientId?: string;
  platform: "facebook" | "instagram";
  commentId: string;
  postId?: string;
  authorId?: string;
  authorName?: string;
  commentText: string;
}): Promise<{
  action: "hidden" | "replied" | "logged" | "escalated" | "rate_limited" | "duplicate";
  intent: string;
}> {
  const db = getSupabaseAdmin();
  const metaCreds = getMetaCredentials();
  // PERMANENT GUARD: sim_ comments MUST NEVER call Meta Graph API even after live tokens are configured.
  const pageAccessToken = input.commentId.startsWith("sim_") ? "" : metaCreds.pageAccessToken;
  const pageId = metaCreds.pageId;
  const brand = getBrandConfig(input.clientId);
  const clientId = brand.id;

  // تجاهل تعليقات الصفحة نفسها عشان ميعملش Loop لا نهائي
  if (input.authorId && pageId && input.authorId === pageId) {
    return { action: "logged", intent: "other" };
  }

  // Idempotency check BEFORE posting any public reply, DM, hide, or escalation
  if (db) {
    const { data: existingComment, error: lookupErr } = await db
      .from("social_comments")
      .select("id, intent")
      .eq("meta_comment_id", input.commentId)
      .maybeSingle();

    if (lookupErr) {
      console.error("social_comments idempotency lookup failed:", lookupErr.message);
    } else if (existingComment) {
      return { action: "duplicate", intent: String(existingComment.intent || "other") };
    }
  }

  const { intent, isSpam } = classifyCommentIntent(input.commentText);

  // درع Anti-Ban: سقف 25 رد تلقائي في الساعة
  let recentReplies = 0;
  if (db) {
    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const { count } = await db
      .from("social_comments")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("status", "replied")
      .gte("created_at", oneHourAgo);
    recentReplies = count ?? 0;
  }

  let status: "pending" | "replied" | "escalated" | "hidden" | "ignored" = "pending";
  let publicReply: string | null = null;
  let dmSent = false;
  let isHidden = false;

  if (isSpam) {
    // Always record spam as status = "hidden" (even in dry-run / sim mode)
    status = "hidden";
    if (pageAccessToken) {
      const hideEndpoint =
        input.platform === "instagram"
          ? `${GRAPH_BASE}/${input.commentId}?hide=true`
          : `${GRAPH_BASE}/${input.commentId}`;
      const hideBody =
        input.platform === "instagram"
          ? new URLSearchParams({ access_token: pageAccessToken })
          : new URLSearchParams({ is_hidden: "true", access_token: pageAccessToken });
      const hideRes = await fetch(hideEndpoint, {
        method: "POST",
        body: hideBody,
        signal: AbortSignal.timeout(15000),
      }).catch(() => null);
      isHidden = Boolean(hideRes?.ok);
    }
  } else if (intent === "complaint") {
    status = "escalated";
    await sendAdminTelegramMessage(
      `🚨 تنبيه شكوى في كومنت (${brand.brandName} | ${input.platform})\n👤 ${input.authorName || "عميل"}:\n"${input.commentText}"\n⚠️ محتاج تدخل بشري سريع.`
    );
  } else if (
    (intent === "price_inquiry" || intent === "product_question" || intent === "objection") &&
    pageAccessToken &&
    recentReplies < 25
  ) {
    // تأخير بشري بسيط (2-5 ثواني) عشان السلوك يبان طبيعي لخوارزمية ميتا
    await sleep(2000 + Math.floor(Math.random() * 3000));

    const pool =
      intent === "objection"
        ? brand.commentAutomation.objectionReplies
        : brand.commentAutomation.priceReplies;
    publicReply = pool[Math.floor(Math.random() * pool.length)];

    const replyPath =
      input.platform === "instagram"
        ? `${GRAPH_BASE}/${input.commentId}/replies`
        : `${GRAPH_BASE}/${input.commentId}/comments`;

    const repRes = await fetch(replyPath, {
      method: "POST",
      body: new URLSearchParams({ message: publicReply, access_token: pageAccessToken }),
      signal: AbortSignal.timeout(15000),
    }).catch(() => null);

    if (repRes?.ok) {
      status = "replied";
      // إرسال Private Reply (DM) مرتبط بالكومنت (مدعوم رسمياً لـ Facebook وInstagram عبر messages API)
      const dmText = brand.commentAutomation.privateDmTemplate;

      if (input.platform === "facebook") {
        const dmRes = await fetch(`${GRAPH_BASE}/${input.commentId}/private_replies`, {
          method: "POST",
          body: new URLSearchParams({ message: dmText, access_token: pageAccessToken }),
          signal: AbortSignal.timeout(15000),
        }).catch(() => null);
        dmSent = Boolean(dmRes?.ok);
      } else if (input.platform === "instagram" && pageId) {
        const dmRes = await fetch(`${GRAPH_BASE}/${pageId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipient: { comment_id: input.commentId },
            message: { text: dmText },
            access_token: pageAccessToken,
          }),
          signal: AbortSignal.timeout(15000),
        }).catch(() => null);
        dmSent = Boolean(dmRes?.ok);
      }
    }
  }

  if (db) {
    const { error: upsertErr } = await db.from("social_comments").upsert(
      {
        client_id: clientId,
        platform: input.platform,
        meta_comment_id: input.commentId,
        meta_post_id: input.postId || null,
        author_id: input.authorId || null,
        author_name: input.authorName || null,
        comment_text: input.commentText,
        intent,
        public_reply: publicReply,
        dm_sent: dmSent,
        is_hidden: isHidden,
        status,
      },
      { onConflict: "meta_comment_id", ignoreDuplicates: true }
    );
    if (upsertErr) {
      console.error("Failed upserting social_comments:", upsertErr.message);
    }
  }

  if (intent === "complaint") return { action: "escalated", intent };
  if (status === "hidden") return { action: "hidden", intent };
  if (
    recentReplies >= 25 &&
    (intent === "price_inquiry" || intent === "product_question" || intent === "objection")
  ) {
    return { action: "rate_limited", intent };
  }
  return {
    action: status === "replied" ? "replied" : "logged",
    intent,
  };
}
