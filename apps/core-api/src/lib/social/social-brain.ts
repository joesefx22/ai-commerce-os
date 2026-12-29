import { routeFastJson } from "../ai/router";
import { composeSkillPrompt, resolveBrandContext } from "../ai/skills/router";
import type { BrandPromptContext } from "../ai/skills/types";
import { buildBrandUtmUrl, getBrandConfig, type BrandConfig } from "../brands/registry";

export type ContentPillar =
  | "educational"
  | "product_spotlight"
  | "offer_comparison"
  | "social_proof"
  | "behind_the_scenes";

export interface SmartSocialPostResult {
  caption: string;
  hashtags: string[];
  contentPillar: ContentPillar;
  utmUrl: string;
  provider: string;
}

export interface SmartCarouselSlide {
  headline: string;
  subline: string;
  badgeText?: string;
}

export interface SmartCarouselResult {
  title: string;
  slides: SmartCarouselSlide[];
  caption: string;
  hashtags: string[];
  contentPillar: ContentPillar;
  utmUrl: string;
  provider: string;
}

interface RawSocialPostPayload extends Record<string, unknown> {
  caption?: string;
  hashtags?: unknown;
  content_pillar?: string;
}

interface RawCarouselPayload extends Record<string, unknown> {
  title?: string;
  content_pillar?: string;
  slides?: unknown;
  caption?: string;
  hashtags?: unknown;
}

const VALID_PILLARS: ContentPillar[] = [
  "educational",
  "product_spotlight",
  "offer_comparison",
  "social_proof",
  "behind_the_scenes",
];

function normalizeHashtags(raw: unknown, brand: BrandConfig): string[] {
  const defaults = brand.defaultHashtags;
  if (!Array.isArray(raw)) return [...defaults];
  const tags = raw
    .map((x) => String(x || "").trim())
    .filter(Boolean)
    .map((t) => (t.startsWith("#") ? t : `#${t.replace(/\s+/g, "_")}`))
    .slice(0, 7);
  return tags.length > 0 ? tags : defaults.slice(0, 4);
}

function resolveInputBrand(input: {
  clientId?: string;
  brandName?: string;
  brand?: Partial<BrandPromptContext>;
}): { brandConfig: BrandConfig; brandCtx: BrandPromptContext } {
  const brandConfig = getBrandConfig(input.clientId || input.brand?.clientId);
  const overrides: Partial<BrandPromptContext> = {
    clientId: brandConfig.id,
    ...(input.brand || {}),
    ...(input.brandName && !input.brand?.brandName ? { brandName: input.brandName } : {}),
  };
  return {
    brandConfig,
    brandCtx: resolveBrandContext(overrides),
  };
}

export async function generateSmartSocialPost(input: {
  rawNote: string;
  postType: "reel" | "image" | "carousel" | "story";
  brandName?: string;
  clientId?: string;
  brand?: Partial<BrandPromptContext>;
}): Promise<SmartSocialPostResult> {
  const { brandConfig, brandCtx } = resolveInputBrand(input);
  const composed = composeSkillPrompt("social_post", brandCtx);
  const utmUrl = buildBrandUtmUrl(brandConfig, `7oksha_${input.postType}`);

  const userPrompt = `المطلوب: اكتب كابشن مصري بشري عالي التفاعل لـ ${input.postType} على فيسبوك وإنستجرام لبراند ${brandCtx.brandName} (${brandCtx.brandNameAr}).
الموضوع أو الملاحظة: "${input.rawNote || brandCtx.trustProof}"

أرجع JSON فقط بهذا الشكل بالظبط (بدون أي رموز ماركداون ** أو # داخل نص الكابشن):
{
  "caption": "الكابشن المصري الكامل بـ 3 فقرات قصيرة (Hook قوي -> فائدة + إثبات ثقة -> Comment-to-DM CTA)",
  "hashtags": ["#هاشتاج1", "#هاشتاج2", "#هاشتاج3", "#هاشتاج4", "#هاشتاج5"],
  "content_pillar": "product_spotlight"
}`;

  const ai = await routeFastJson<RawSocialPostPayload>(composed.systemPrompt, userPrompt, {
    role: "social_post",
    temperature: 0.7,
  });

  if (ai) {
    const caption = String(ai.data.caption || "").trim();
    const pillarRaw = String(ai.data.content_pillar || "product_spotlight") as ContentPillar;
    const contentPillar = VALID_PILLARS.includes(pillarRaw) ? pillarRaw : "product_spotlight";
    if (caption.length >= 20) {
      return {
        caption,
        hashtags: normalizeHashtags(ai.data.hashtags, brandConfig),
        contentPillar,
        utmUrl,
        provider: ai.provider,
      };
    }
  }

  return {
    caption: `${input.rawNote || `جديد ${brandCtx.brandName}`}\n\n✅ ${brandCtx.trustProof}\n🚚 ${brandCtx.shippingRule}\n📩 ${brandCtx.primaryCta}`,
    hashtags: [...brandConfig.defaultHashtags],
    contentPillar: "product_spotlight",
    utmUrl,
    provider: "fallback-template",
  };
}

export async function generateSmartCarousel(input: {
  topic: string;
  slidesCount?: number;
  brandName?: string;
  clientId?: string;
  brand?: Partial<BrandPromptContext>;
}): Promise<SmartCarouselResult> {
  const count = Math.min(7, Math.max(3, input.slidesCount || 5));
  const { brandConfig, brandCtx } = resolveInputBrand(input);
  const composed = composeSkillPrompt("social_carousel", brandCtx);
  const utmUrl = buildBrandUtmUrl(brandConfig, "7oksha_carousel");

  const userPrompt = `المطلوب: صمّم كاروسيل إنستجرام وفيسبوك من ${count} سلايدات بالعربي المصري لبراند ${brandCtx.brandName} (${brandCtx.brandNameAr}).
موضوع الكاروسيل: "${input.topic}"

معمارية السلايدات الإلزامية (ممنوع الحشو والكلام العام):
- سلايد 1 (Cover): هوك مصري حاد يوقف السكرول (حقيقة معاكسة أو تحذير من غلطة مكلفة أو فجوة فضول) — headline من 3 إلى 6 كلمات + subline يشوّق للسحب.
- السلايدات 2 إلى ${count - 1} (Value): كل سلايد يقدّم مقارنة عملية، رقم/معيار محدد، مقايضة حقيقية (Trade-off)، أو قاعدة قرار واضحة تساعد المشتري يختار صح فوراً — ممنوع تماماً العبارات الإنشائية العامة.
- سلايد ${count} (CTA): خلاصة قرار واضحة + دعوة صريحة للحفظ (Save) وكتابة كلمة في كومنت لتفعيل الرد التلقائي (Comment-to-DM).

قواعد صارمة للأطوال عشان التصميم على 1080x1350 يطلع نظيف:
- headline لكل سلايد: 3 إلى 6 كلمات فقط.
- subline لكل سلايد: 5 إلى 11 كلمة فقط.
- badgeText: كلمة إلى 3 كلمات فقط (مثلاً: دليل سريع / قاعدة 1 / مقارنة عملية / احفظ البوست).

أرجع JSON فقط بهذا الشكل:
{
  "title": "عنوان مختصر للكاروسيل",
  "content_pillar": "educational",
  "slides": [
    { "headline": "عنوان الغلاف القوي", "subline": "سطر فرعي يشوّق للسحب", "badgeText": "دليل سريع" }
  ],
  "caption": "كابشن مصري قصير للكاروسيل يدعو للحفظ Save والكومنت بدون رموز ماركداون",
  "hashtags": ["#هاشتاج1", "#هاشتاج2", "#هاشتاج3", "#هاشتاج4"]
}`;

  const ai = await routeFastJson<RawCarouselPayload>(composed.systemPrompt, userPrompt, {
    role: "social_carousel",
    temperature: 0.7,
  });

  if (ai) {
    const rawSlides = Array.isArray(ai.data.slides) ? ai.data.slides : [];
    const slides: SmartCarouselSlide[] = rawSlides
      .slice(0, count)
      .map((s) => {
        const obj = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
        return {
          headline: String(obj.headline || "").trim(),
          subline: String(obj.subline || "").trim(),
          badgeText: obj.badgeText ? String(obj.badgeText).trim() : undefined,
        };
      })
      .filter((s) => s.headline.length > 0);

    const pillarRaw = String(ai.data.content_pillar || "educational") as ContentPillar;
    const contentPillar = VALID_PILLARS.includes(pillarRaw) ? pillarRaw : "educational";

    if (slides.length >= 3) {
      return {
        title: String(ai.data.title || input.topic).trim(),
        slides,
        caption:
          String(ai.data.caption || "").trim() ||
          `احفظ البوست ده عشان ترجعله قبل قرارك الجاي 🔖\n📩 ${brandCtx.primaryCta}`,
        hashtags: normalizeHashtags(ai.data.hashtags, brandConfig),
        contentPillar,
        utmUrl,
        provider: ai.provider,
      };
    }
  }

  return {
    title: input.topic,
    slides: [
      {
        headline: input.topic.slice(0, 42),
        subline: "اسحب لليمين وشوف القاعدة اللي بتوفر فلوسك",
        badgeText: "دليل سريع",
      },
      {
        headline: "حدد هدف استخدامك الأول",
        subline: "اختيارك الصح يبدأ من احتياجك الفعلي مش الشكل",
        badgeText: "قاعدة 1",
      },
      {
        headline: "قارن القيمة مش السعر بس",
        subline: "الخامة والأصالة تفرق في العمر والنتيجة اليومية",
        badgeText: "قاعدة 2",
      },
      {
        headline: "راجع دليل الثقة قبل الدفع",
        subline: brandCtx.trustProof.slice(0, 58),
        badgeText: brandConfig.theme.defaultCardBadge.slice(0, 20),
      },
      {
        headline: "محتار تختار الأنسب ليك؟",
        subline: "اكتب تفاصيل استخدامك في كومنت ونرشّحلك فوراً",
        badgeText: brandConfig.theme.defaultCtaButtonText.slice(0, 24),
      },
    ],
    caption: `ملخص عملي عن ${input.topic}\nاحفظ البوست عشان ترجعله وقت الشراء.\n📩 ${brandCtx.primaryCta}`,
    hashtags: brandConfig.defaultHashtags.slice(0, 4),
    contentPillar: "educational",
    utmUrl,
    provider: "fallback-template",
  };
}
