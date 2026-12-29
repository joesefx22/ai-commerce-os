import {
  getBrandConfig,
  getBrandFontFallbackChain,
  type BrandConfig,
} from "@/lib/brands/registry";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { deleteFromCloudinary, uploadToCloudinary } from "@/lib/media/cloudinary";
import { buildBrandedCarouselUrls, buildBrandedSocialCardUrl } from "@/lib/social/card-generator";
import { generateContentIdeasFromRealData } from "@/lib/social/content-ideas";
import {
  claimPostForPublishing,
  cleanupPostCloudinaryMedia,
  publishSocialPost,
  type SocialMediaItem,
  type SocialPostRecord,
} from "@/lib/social/meta-publisher";
import { generateSmartCarousel, generateSmartSocialPost, type ContentPillar } from "@/lib/social/social-brain";
import {
  answerCallbackQuery,
  downloadTelegramFileWithMeta,
  sendMediaGroupBuffers,
  sendPhotoBuffer,
  sendTelegramMessage,
} from "@/lib/telegram";
import { getNextCairoSchedule } from "@/lib/time";
import type { TelegramCallbackQueryLike, TelegramMessageLike } from "./types";

function socialApprovalKeyboard(postId: string): Record<string, unknown> {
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

function replaceCloudinaryOverlayFont(url: string, fontName: string): string {
  return url.replace(/(l_text:)[^:]+?(_\d+_center:)/g, `$1${fontName}$2`);
}

async function fetchSlideBufferWithFallback(
  url: string,
  brand: BrandConfig
): Promise<{ buffer: Buffer; finalUrl: string; usedFallback: boolean }> {
  const tryFetch = async (u: string): Promise<Buffer> => {
    const res = await fetch(u, { signal: AbortSignal.timeout(18000) });
    if (!res.ok) {
      const cldErr = res.headers.get("x-cld-error") || res.statusText;
      throw new Error(`Cloudinary HTTP ${res.status}: ${cldErr}`);
    }
    return Buffer.from(await res.arrayBuffer());
  };

  const fallbackFonts = getBrandFontFallbackChain(brand);
  const triedUrls = new Set<string>();
  let lastError: unknown;

  // Ordered safe fallback chain: configured font -> Cairo-Bold.ttf -> Arial
  for (let idx = 0; idx < fallbackFonts.length; idx++) {
    const candidateUrl =
      idx === 0 ? url : replaceCloudinaryOverlayFont(url, fallbackFonts[idx]);
    if (triedUrls.has(candidateUrl)) continue;
    triedUrls.add(candidateUrl);

    try {
      const buffer = await tryFetch(candidateUrl);
      return {
        buffer,
        finalUrl: candidateUrl,
        usedFallback: idx > 0,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(
    `Failed fetching rendered slide after font fallbacks (${fallbackFonts.join(" -> ")}): ${
      lastError instanceof Error ? lastError.message : url.slice(0, 80)
    }`
  );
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
  const db = getSupabaseAdmin();
  if (!db) {
    throw new Error("Supabase admin client is not configured.");
  }

  const brand = getBrandConfig(draft.clientId);

  const { data, error } = await db
    .from("social_posts")
    .insert({
      client_id: brand.id,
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
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `Supabase social_posts insert failed (${error?.message || "empty response"}) — تأكد من تنفيذ 001_social_automation.sql`
    );
  }

  return data as SocialPostRecord;
}

async function persistUpdatedMediaItems(postId: string, mediaItems: SocialMediaItem[]): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db) return;

  const { error } = await db
    .from("social_posts")
    .update({ media_items: mediaItems, updated_at: new Date().toISOString() })
    .eq("id", postId);

  if (error) {
    console.error(`Failed updating fallback media_items for post ${postId}:`, error.message);
  }
}

export async function handleSocialCallback(cb: TelegramCallbackQueryLike): Promise<boolean> {
  const data = cb.data || "";
  if (!data.startsWith("social:")) return false;

  const [, action, postId] = data.split(":");
  const chatId = cb.message?.chat?.id;
  await answerCallbackQuery(cb.id, "جاري التنفيذ...");

  if (!chatId || !postId) return true;

  const db = getSupabaseAdmin();
  if (!db) {
    await sendTelegramMessage(chatId, "❌ Supabase غير متصل.");
    return true;
  }

  const { data: existingRow, error: fetchErr } = await db
    .from("social_posts")
    .select("*")
    .eq("id", postId)
    .maybeSingle();

  if (fetchErr) {
    await sendTelegramMessage(chatId, `❌ تعذّر قراءة البوست: ${fetchErr.message}`);
    return true;
  }

  const post = existingRow as SocialPostRecord | null;
  if (!post) {
    await sendTelegramMessage(chatId, "⚠️ البوست ده غير موجود أو اتحذف بالفعل.");
    return true;
  }

  const postBrand = getBrandConfig(post.client_id);

  if (action === "cancel") {
    if (post.status === "published" || post.status === "publishing") {
      await sendTelegramMessage(
        chatId,
        `⚠️ لا يمكن إلغاء بوست ${postBrand.brandName} لأنه ${post.status === "published" ? "تم نشره بالفعل" : "قيد النشر حالياً"}.`
      );
      return true;
    }
    if (post.status === "cancelled") {
      await sendTelegramMessage(chatId, `ℹ️ بوست ${postBrand.brandName} ملغي بالفعل.`);
      return true;
    }

    const cleaned = await cleanupPostCloudinaryMedia(post.media_items || []);
    const { error: cancelErr } = await db
      .from("social_posts")
      .update({
        status: "cancelled",
        cloudinary_cleaned: cleaned,
        updated_at: new Date().toISOString(),
      })
      .eq("id", postId);

    if (cancelErr) {
      await sendTelegramMessage(chatId, `❌ تعذّر تحديث حالة الإلغاء: ${cancelErr.message}`);
      return true;
    }

    await sendTelegramMessage(
      chatId,
      cleaned
        ? `🗑️ تم إلغاء بوست ${postBrand.brandName} ومسح ملفاته من Cloudinary للحفاظ على المساحة.`
        : `🗑️ تم إلغاء بوست ${postBrand.brandName} (تنبيه: تعذر مسح بعض الملفات من Cloudinary).`
    );
    return true;
  }

  if (action === "sched") {
    if (post.status === "published" || post.status === "cancelled" || post.status === "publishing") {
      await sendTelegramMessage(
        chatId,
        `⚠️ لا يمكن جدولة بوست ${postBrand.brandName} لأن حالته الحالية (${post.status}).`
      );
      return true;
    }

    const slot = getNextCairoSchedule(20, 0);
    const { error: schedErr } = await db
      .from("social_posts")
      .update({
        status: "scheduled",
        scheduled_at: slot.iso,
        updated_at: new Date().toISOString(),
      })
      .eq("id", postId);

    if (schedErr) {
      await sendTelegramMessage(chatId, `❌ تعذّر جدولة البوست: ${schedErr.message}`);
      return true;
    }

    await sendTelegramMessage(
      chatId,
      `⏰ تمام! بوست ${postBrand.brandName} اتجدول للنشر التلقائي الساعة 8:00 مساءً بتوقيت القاهرة (${slot.cairoDate}).\nأول ما ينزل هبعتلك تأكيد وأمسح الملف من Cloudinary.`
    );
    return true;
  }

  if (action === "pub") {
    if (post.status === "publishing") {
      await sendTelegramMessage(chatId, "⏳ البوست قيد النشر بالفعل — انتظر ثواني للتأكيد.");
      return true;
    }
    if (post.status === "published") {
      await sendTelegramMessage(chatId, "✅ البوست ده اتنشر بالفعل قبل كده.");
      return true;
    }
    if (post.status === "cancelled") {
      await sendTelegramMessage(chatId, "⚠️ البوست ده ملغي ولا يمكن نشره.");
      return true;
    }

    const previousStatus = post.status;
    // Atomic status transition lock so double-clicks cannot trigger duplicate Meta posts
    const { post: claimed, error: lockErr } = await claimPostForPublishing(postId, [previousStatus]);
    if (lockErr) {
      await sendTelegramMessage(chatId, `❌ تعذّر قفل البوست للنشر: ${lockErr}`);
      return true;
    }
    if (!claimed) {
      await sendTelegramMessage(chatId, "⏳ البوست قيد النشر بالفعل من طلب آخر.");
      return true;
    }

    try {
      const result = await publishSocialPost(claimed);
      if (result.mode === "dry_run") {
        // Revert status so the post is not stuck in "publishing" while awaiting Meta keys
        const { error: revertErr } = await db
          .from("social_posts")
          .update({ status: previousStatus, updated_at: new Date().toISOString() })
          .eq("id", postId)
          .eq("status", "publishing");
        if (revertErr) {
          console.error("Failed reverting dry_run manual publish status:", revertErr.message);
        }

        await sendTelegramMessage(
          chatId,
          `📦 بوست ${postBrand.brandName} جاهز ومرفوع بنجاح على Cloudinary!\n${result.warnings.join("\n")}\n\n🔗 رابط المعاينة:\n${claimed.media_items[0]?.url || "نص فقط"}`
        );
      } else {
        const { error: pubErr } = await db
          .from("social_posts")
          .update({
            status: "published",
            published_at: new Date().toISOString(),
            meta_fb_post_id: result.fbPostId || null,
            meta_ig_media_id: result.igMediaId || null,
            cloudinary_cleaned: result.cleanedCloudinary,
            updated_at: new Date().toISOString(),
          })
          .eq("id", postId);
        if (pubErr) {
          console.error("Failed updating published status:", pubErr.message);
        }

        await sendTelegramMessage(
          chatId,
          `✅ تم نشر بوست ${postBrand.brandName} بنجاح!\n📘 Facebook ID: ${result.fbPostId || "-"}\n📸 Instagram ID: ${result.igMediaId || "-"}\n🧹 تنظيف Cloudinary: ${result.cleanedCloudinary ? "تم تصفير المساحة ✅" : "معلّق"}`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const { error: failErr } = await db
        .from("social_posts")
        .update({ status: "failed", error_log: msg, updated_at: new Date().toISOString() })
        .eq("id", postId);
      if (failErr) {
        console.error("Failed updating failed status:", failErr.message);
      }
      await sendTelegramMessage(chatId, `❌ حصل خطأ وقت نشر بوست ${postBrand.brandName}:\n${msg}`);
    }
    return true;
  }

  return true;
}

export async function handleSocialCommand(
  chatId: string | number,
  text: string,
  msg: TelegramMessageLike,
  clientId?: string
): Promise<boolean> {
  const brand = getBrandConfig(clientId);

  if (/^\/social_queue(\s|$)/i.test(text)) {
    const db = getSupabaseAdmin();
    if (!db) {
      await sendTelegramMessage(chatId, "❌ Supabase غير متصل.");
      return true;
    }

    const [postsRes, commentsRes] = await Promise.all([
      db
        .from("social_posts")
        .select("id, post_type, title, status, scheduled_at, created_at")
        .eq("client_id", brand.id)
        .order("created_at", { ascending: false })
        .limit(6),
      db
        .from("social_comments")
        .select("intent")
        .eq("client_id", brand.id)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    if (postsRes.error) {
      await sendTelegramMessage(chatId, `❌ خطأ قراءة طابور البوستات: ${postsRes.error.message}`);
      return true;
    }
    if (commentsRes.error) {
      console.error(`/social_queue social_comments (${brand.id}) error:`, commentsRes.error.message);
    }

    const posts = (postsRes.data || []) as Array<{
      id: string;
      post_type: string;
      title: string | null;
      status: string;
      scheduled_at: string | null;
    }>;
    const comments = (commentsRes.data || []) as Array<{ intent: string }>;

    const lines = [
      `📅 طابور السوشيال ميديا — ${brand.emoji} ${brand.brandName} (${brand.brandNameAr})`,
      `(آخر 6 بوستات لـ ${brand.id} | للتبديل: /brand)`,
      "",
    ];
    if (posts.length === 0) {
      lines.push(`لا توجد بوستات مسجلة لـ ${brand.brandName} بعد. جرّب /carousel أو /card أو ابعت صورة/فيديو هنا.`);
    } else {
      for (const p of posts) {
        lines.push(
          `• [${p.status}] (${p.post_type}) ${p.title || p.id.slice(0, 8)}${p.scheduled_at ? ` ⏰ ${p.scheduled_at.slice(0, 16)}` : ""}`
        );
      }
    }
    if (comments.length > 0) {
      const counts: Record<string, number> = {};
      for (const c of comments) counts[c.intent] = (counts[c.intent] || 0) + 1;
      lines.push(
        "",
        `💬 تحليل آخر ${comments.length} كومنت (${brand.brandName}):`,
        ...Object.entries(counts).map(([k, v]) => `• ${k}: ${v}`)
      );
    }
    await sendTelegramMessage(chatId, lines.join("\n"));
    return true;
  }

  if (/^\/ideas(\s|$)/i.test(text)) {
    const statusText =
      brand.inventorySource === "supabase_ops"
        ? `💡 جاري تحليل المخزون الحقيقي وأسئلة العملاء لتوليد 3 أفكار محتوى لبراند ${brand.brandName}...`
        : `💡 جاري توليد 3 أفكار محتوى من ملف هوية ${brand.brandName} والموسم الحالي...`;
    await sendTelegramMessage(chatId, statusText);
    const report = await generateContentIdeasFromRealData(brand.id);
    await sendTelegramMessage(chatId, report);
    return true;
  }

  if (/^\/carousel(\s|$)/i.test(text)) {
    const topic = text.replace(/^\/carousel\s*/i, "").trim();
    if (!topic) {
      await sendTelegramMessage(
        chatId,
        `📚 لإنشاء كاروسيل من 5 سلايدات مصممة بهوية ${brand.brandName} + كابشن ذكي، اكتب:\n${brand.examples.carouselCommand}`
      );
      return true;
    }

    await sendTelegramMessage(
      chatId,
      `⏳ جاري كتابة وتصميم 5 سلايدات كاروسيل بهوية ${brand.brandName}...`
    );
    const plan = await generateSmartCarousel({ topic, slidesCount: 5, clientId: brand.id });
    const cards = await buildBrandedCarouselUrls({
      clientId: brand.id,
      slides: plan.slides.map((s) => ({
        headline: s.headline,
        subline: s.subline,
        badgeText: s.badgeText,
      })),
    });

    const initialMediaItems: SocialMediaItem[] = cards.map((c) => ({
      url: c.imageUrl,
      public_id: c.publicId,
      resource_type: "image",
    }));

    const draft = await saveSocialDraft({
      clientId: brand.id,
      postType: "carousel",
      contentPillar: plan.contentPillar,
      title: plan.title,
      caption: plan.caption,
      hashtags: plan.hashtags,
      mediaItems: initialMediaItems,
      utmUrl: plan.utmUrl,
      chatId,
    });

    const fetchedSlides = await Promise.all(
      cards.map(async (c, idx) => {
        const fetched = await fetchSlideBufferWithFallback(c.imageUrl, brand);
        return {
          slideNumber: c.slideNumber,
          publicId: c.publicId,
          buffer: fetched.buffer,
          finalUrl: fetched.finalUrl,
          usedFallback: fetched.usedFallback,
          caption:
            idx === 0
              ? `📚 كاروسيل ${brand.brandName} (${cards.length} سلايدات) — ${plan.title}`
              : undefined,
        };
      })
    );

    // If any slide fell back along the font chain, persist the working URLs in Supabase
    if (fetchedSlides.some((s) => s.usedFallback)) {
      const updatedMediaItems: SocialMediaItem[] = fetchedSlides.map((s) => ({
        url: s.finalUrl,
        public_id: s.publicId,
        resource_type: "image",
      }));
      await persistUpdatedMediaItems(draft.id, updatedMediaItems);
    }

    const mg = await sendMediaGroupBuffers(
      chatId,
      fetchedSlides.map((s) => ({ buffer: s.buffer, caption: s.caption }))
    );

    const fallbackNote = mg.ok
      ? ""
      : `\n\n⚠️ تعذّر عرض الألبوم مباشرة (${mg.description || "Telegram fetch error"}).\nروابط السلايدات:\n${fetchedSlides.map((s) => `${s.slideNumber}) ${s.finalUrl}`).join("\n")}`;

    await sendTelegramMessage(
      chatId,
      `🤖 كابشن ${brand.brandName} (${plan.provider} | محور: ${plan.contentPillar}):\n\n${draft.caption}\n\n${draft.hashtags.join(" ")}${fallbackNote}`,
      socialApprovalKeyboard(draft.id)
    );
    return true;
  }

  if (/^\/card(\s|$)/i.test(text)) {
    const raw = text.replace(/^\/card\s*/i, "").trim();
    if (!raw) {
      await sendTelegramMessage(
        chatId,
        `🎨 لإنشاء بوست صورة مصمم بهوية ${brand.brandName} (1080×1350)، ابعته بالشكل ده (تقدر ترفق معاه صورة منتج):\n${brand.examples.cardCommand}`
      );
      return true;
    }

    await sendTelegramMessage(chatId, `🎨 جاري تصميم كارت ${brand.brandName} وكتابة الكابشن...`);
    const [headline, priceBadge, badgeText] = raw.split("|").map((s) => s.trim());

    let sourcePublicId: string | undefined;
    if (msg.photo && msg.photo.length > 0) {
      const largest = msg.photo[msg.photo.length - 1];
      const dl = await downloadTelegramFileWithMeta(largest.file_id);
      const up = await uploadToCloudinary({
        file: dl.buffer,
        folder: `${brand.cloudinaryFolder}/social-inbox`,
        resourceType: "image",
        filename: dl.filename,
      });
      sourcePublicId = up.publicId;
    }

    let card: Awaited<ReturnType<typeof buildBrandedSocialCardUrl>>;
    let smart: Awaited<ReturnType<typeof generateSmartSocialPost>>;
    try {
      [card, smart] = await Promise.all([
        buildBrandedSocialCardUrl({
          clientId: brand.id,
          format: "post_4_5",
          sourcePublicId,
          headline: headline || brand.brandName,
          priceBadge: priceBadge || undefined,
          badgeText: badgeText || brand.theme.defaultCardBadge,
        }),
        generateSmartSocialPost({
          rawNote: `${headline} ${priceBadge ? `- السعر ${priceBadge}` : ""} ${badgeText ? `(${badgeText})` : ""}`,
          postType: "image",
          clientId: brand.id,
        }),
      ]);
    } catch (err) {
      // Defensive cleanup in case anything failed before buildBrandedSocialCardUrl's finally block
      if (sourcePublicId && !sourcePublicId.startsWith("studio-system/")) {
        await deleteFromCloudinary(sourcePublicId, "image").catch(() => false);
      }
      throw err;
    }

    const draft = await saveSocialDraft({
      clientId: brand.id,
      postType: "image",
      contentPillar: smart.contentPillar,
      title: headline || `${brand.brandName} Card`,
      caption: smart.caption,
      hashtags: smart.hashtags,
      mediaItems: [{ url: card.imageUrl, public_id: card.publicId, resource_type: "image" }],
      utmUrl: smart.utmUrl,
      chatId,
    });

    const fetchedCard = await fetchSlideBufferWithFallback(card.imageUrl, brand);
    if (fetchedCard.usedFallback) {
      await persistUpdatedMediaItems(draft.id, [
        { url: fetchedCard.finalUrl, public_id: card.publicId, resource_type: "image" },
      ]);
    }

    const photoRes = await sendPhotoBuffer(
      chatId,
      fetchedCard.buffer,
      `🎨 جاهز للموافقة — ${brand.brandName} (${smart.provider})\n\n${draft.caption}\n\n${draft.hashtags.join(" ")}`,
      socialApprovalKeyboard(draft.id)
    );

    if (!photoRes.ok) {
      await sendTelegramMessage(
        chatId,
        `⚠️ تعذّر إرسال الصورة مباشرة (${photoRes.description}).\n🔗 رابط التصميم:\n${fetchedCard.finalUrl}\n\n${draft.caption}`,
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
      await sendTelegramMessage(
        chatId,
        `📣 ابعت أي صورة أو فيديو مع سطر وصف لبراند ${brand.brandName}، أو اكتب:\n${brand.examples.postCommand}\nوهرفعه على Cloudinary وأكتبلك كابشن مصري ذكي بمهارة السوشيال وأزرار النشر.`
      );
      return true;
    }

    await sendTelegramMessage(
      chatId,
      `☁️ جاري رفع الميديا لمجلد ${brand.cloudinaryFolder} وتجهيز كابشن ${brand.brandName}...`
    );
    const mediaItems: SocialMediaItem[] = [];
    let postType: "reel" | "image" = "image";

    if (msg.video) {
      postType = "reel";
      const dl = await downloadTelegramFileWithMeta(msg.video.file_id);
      const up = await uploadToCloudinary({
        file: dl.buffer,
        folder: `${brand.cloudinaryFolder}/social-inbox`,
        resourceType: "video",
        filename: msg.video.file_name || dl.filename,
      });
      mediaItems.push({ url: up.url, public_id: up.publicId, resource_type: "video" });
    } else if (msg.photo && msg.photo.length > 0) {
      const largest = msg.photo[msg.photo.length - 1];
      const dl = await downloadTelegramFileWithMeta(largest.file_id);
      const up = await uploadToCloudinary({
        file: dl.buffer,
        folder: `${brand.cloudinaryFolder}/social-inbox`,
        resourceType: "image",
        filename: dl.filename,
      });
      mediaItems.push({ url: up.url, public_id: up.publicId, resource_type: "image" });
    }

    let smart: Awaited<ReturnType<typeof generateSmartSocialPost>>;
    let draft: SocialPostRecord;
    try {
      smart = await generateSmartSocialPost({ rawNote, postType, clientId: brand.id });
      draft = await saveSocialDraft({
        clientId: brand.id,
        postType,
        contentPillar: smart.contentPillar,
        title: rawNote.slice(0, 60) || `${brand.brandName} Social Post`,
        caption: smart.caption,
        hashtags: smart.hashtags,
        mediaItems,
        utmUrl: smart.utmUrl,
        chatId,
      });
    } catch (err) {
      if (mediaItems.length > 0) {
        await cleanupPostCloudinaryMedia(mediaItems).catch(() => false);
      }
      throw err;
    }

    await sendTelegramMessage(
      chatId,
      `✅ مسودة ${postType === "reel" ? "ريل" : "بوست"} — ${brand.brandName} (${smart.provider} | محور: ${smart.contentPillar}):\n\n${draft.caption}\n\n${draft.hashtags.join(" ")}${mediaItems[0] ? `\n\n☁️ رابط Cloudinary:\n${mediaItems[0].url}` : ""}`,
      socialApprovalKeyboard(draft.id)
    );
    return true;
  }

  return false;
}
