import { deleteFromCloudinary } from "../media/cloudinary";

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

function getMetaEnv() {
  return {
    pageId: (process.env.META_PAGE_ID || "").trim(),
    igAccountId: (process.env.META_IG_ACCOUNT_ID || "").trim(),
    pageAccessToken: (process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || "").trim(),
  };
}

function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) throw new Error("Missing Supabase env vars");
  return { url, key };
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function buildFullCaption(post: SocialPostRecord): string {
  const parts = [post.caption.trim()];
  if (post.utm_url) parts.push(`🔗 اطلب من هنا: ${post.utm_url}`);
  if (post.hashtags && post.hashtags.length > 0) {
    parts.push(post.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" "));
  }
  return parts.join("\n\n");
}

async function publishToFacebook(post: SocialPostRecord, fullCaption: string, pageId: string, token: string): Promise<string> {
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
      signal: AbortSignal.timeout(45000),
    });
    const data = (await res.json()) as { id?: string; error?: { message?: string } };
    if (!res.ok || !data.id) throw new Error(`FB video failed: ${data.error?.message || res.status}`);
    return data.id;
  }

  // صور متعددة (كاروسيل) على فيسبوك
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
    if (!feedRes.ok || !feedData.id) throw new Error(`FB carousel publish failed: ${feedData.error?.message || feedRes.status}`);
    return feedData.id;
  }

  // صورة واحدة على فيسبوك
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
  for (let i = 0; i < 12; i++) {
    const res = await fetch(`${GRAPH_BASE}/${creationId}?fields=status_code&access_token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const d = (await res.json()) as { status_code?: string };
      if (d.status_code === "FINISHED" || d.status_code === "PUBLISHED") return;
      if (d.status_code === "ERROR") throw new Error("Instagram media container processing error");
    }
    await sleep(3000);
  }
}

async function publishToInstagram(post: SocialPostRecord, fullCaption: string, igId: string, token: string): Promise<string> {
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
      const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, { method: "POST", body: p, signal: AbortSignal.timeout(30000) });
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
      signal: AbortSignal.timeout(30000),
    });
    const parentData = (await parentRes.json()) as { id?: string; error?: { message?: string } };
    if (!parentRes.ok || !parentData.id) throw new Error(`IG carousel failed: ${parentData.error?.message || parentRes.status}`);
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
    const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, { method: "POST", body: params, signal: AbortSignal.timeout(35000) });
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
    // لا تحذف الـ Canvas الثابت المشترك للنظام
    if (!m.public_id || m.public_id.startsWith("studio-system/")) continue;
    const ok = await deleteFromCloudinary(m.public_id, m.resource_type === "video" ? "video" : "image").catch(() => false);
    if (!ok) allCleaned = false;
  }
  return allCleaned;
}

export async function publishSocialPost(post: SocialPostRecord): Promise<PublishResult> {
  const { pageId, igAccountId, pageAccessToken } = getMetaEnv();
  const fullCaption = buildFullCaption(post);
  const warnings: string[] = [];

  // لو مفاتيح Meta لسه متضافتش، يعمل Dry Run آمن بدون كسر النظام
  if (!pageAccessToken || (!pageId && !igAccountId)) {
    return {
      mode: "dry_run",
      cleanedCloudinary: false,
      warnings: ["مفاتيح Meta (META_PAGE_ACCESS_TOKEN / META_PAGE_ID / META_IG_ACCOUNT_ID) غير مضافة بعد — البوست جاهز ومتخزن."],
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

  // تنظيف Cloudinary تلقائياً بعد تأكيد النشر عشان الباقة المجانية تفضل 0%
  const cleanedCloudinary = await cleanupPostCloudinaryMedia(post.media_items);

  return {
    mode: "live",
    fbPostId,
    igMediaId,
    cleanedCloudinary,
    warnings,
  };
}

// تصنيف ذكي للكومنتات + درع الحماية (Anti-Ban: سقف ردود في الساعة وتنويع الصياغة)
const PRICE_REPLIES_EG = [
  "منورنا يا كابتن! بعتنالك السعر وكل التفاصيل في الرسايل دلوقتي 👌",
  "أهلاً بيك! التفاصيل والسعر وصلك في الخاص حالاً 📩",
  "تحت أمرك يا فندم، بعتنالك كل المواصفات والسعر على الخاص ⚡",
];

const SPAM_PATTERNS = [
  /https?:\/\//i,
  /تواصل واتس|كسب فلوس|ربح يومي|قروض|forex|crypto/i,
];

export function classifyCommentIntent(text: string): {
  intent: "price_inquiry" | "product_question" | "objection" | "complaint" | "praise" | "spam" | "other";
  isSpam: boolean;
} {
  const t = text.trim();
  if (SPAM_PATTERNS.some((rx) => rx.test(t))) return { intent: "spam", isSpam: true };
  if (/بكام|السعر|تفاصيل|سعره|تكلفة|price|how much|details|خصم/i.test(t)) return { intent: "price_inquiry", isSpam: false };
  if (/غالي|مضمون|اصلي|أصلي|مستعمل|تقليد|ضمان/i.test(t)) return { intent: "objection", isSpam: false };
  if (/مشكلة|اتأخر|تأخير|مكسور|عيب|رجع|استرجاع|سيء/i.test(t)) return { intent: "complaint", isSpam: false };
  if (/مقاس|وزن|كربون|شحن|توصيل|متاح|موجود|فين/i.test(t)) return { intent: "product_question", isSpam: false };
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
}): Promise<{ action: "hidden" | "replied" | "logged" | "rate_limited"; intent: string }> {
  const { url, key } = getSupabaseEnv();
  const { pageAccessToken } = getMetaEnv();
  const clientId = input.clientId || "ace-gear";
  const { intent, isSpam } = classifyCommentIntent(input.commentText);

  // فحص سقف الردود في آخر ساعة (درع Anti-Ban: حد أقصى 25 رد/ساعة)
  const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
  const countRes = await fetch(
    `${url}/rest/v1/social_comments?select=id&client_id=eq.${encodeURIComponent(clientId)}&status=eq.replied&created_at=gte.${encodeURIComponent(oneHourAgo)}`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` } }
  );
  const recentReplies = countRes.ok ? ((await countRes.json()) as unknown[]).length : 0;

  let status: "pending" | "replied" | "escalated" | "hidden" | "ignored" = "pending";
  let publicReply: string | null = null;
  let dmSent = false;
  let isHidden = false;

  if (isSpam && pageAccessToken) {
    await fetch(`${GRAPH_BASE}/${input.commentId}`, {
      method: "POST",
      body: new URLSearchParams({ is_hidden: "true", access_token: pageAccessToken }),
    }).catch(() => null);
    isHidden = true;
    status = "hidden";
  } else if (intent === "complaint") {
    status = "escalated";
  } else if ((intent === "price_inquiry" || intent === "product_question") && pageAccessToken && recentReplies < 25) {
    publicReply = PRICE_REPLIES_EG[Math.floor(Math.random() * PRICE_REPLIES_EG.length)];
    const repRes = await fetch(`${GRAPH_BASE}/${input.commentId}/comments`, {
      method: "POST",
      body: new URLSearchParams({ message: publicReply, access_token: pageAccessToken }),
    }).catch(() => null);
    if (repRes?.ok) {
      status = "replied";
      // إرسال Private Reply (DM) على الكومنت
      const dmText =
        "أهلاً بيك في Ace Gear Store! كل معداتنا أصلية 100% ومفحوصة قبل الشحن، والشحن مجاني فوق 6,000 ج.م. ابعتلي اسم المضرب أو مقاسك وهبعتلك السعر المتاح حالياً فوراً.";
      const dmRes = await fetch(`${GRAPH_BASE}/${input.commentId}/private_replies`, {
        method: "POST",
        body: new URLSearchParams({ message: dmText, access_token: pageAccessToken }),
      }).catch(() => null);
      dmSent = Boolean(dmRes?.ok);
    }
  }

  // تسجيل الكومنت في Supabase لدراسة أسئلة واعتراضات السوق لاحقاً
  await fetch(`${url}/rest/v1/social_comments`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "resolution=ignore-duplicates",
    },
    body: JSON.stringify({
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
    }),
  }).catch(() => null);

  if (recentReplies >= 25 && (intent === "price_inquiry" || intent === "product_question")) {
    return { action: "rate_limited", intent };
  }
  return {
    action: isHidden ? "hidden" : status === "replied" ? "replied" : "logged",
    intent,
  };
}