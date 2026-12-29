import { routeAI } from "../ai/router";
import { SKILL_SOCIAL_STRATEGIST } from "../ai/skills/social-media-strategist";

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

const VALID_PILLARS: ContentPillar[] = [
  "educational",
  "product_spotlight",
  "offer_comparison",
  "social_proof",
  "behind_the_scenes",
];

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenceStart = new RegExp("^\\x60{3}(?:json)?\\s*", "i");
  const fenceEnd = new RegExp("\\s*\\x60{3}$", "i");
  const cleaned = withoutThink.replace(fenceStart, "").replace(fenceEnd, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function callFastJsonAI(
  systemPrompt: string,
  userPrompt: string
): Promise<{ parsed: Record<string, unknown>; provider: string } | null> {
  // 1) Gemini Flash JSON Mode (سريع جداً وممتاز في اللهجة المصرية)
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (geminiKey) {
    for (const model of ["gemini-2.5-flash", "gemini-2.0-flash"]) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig: {
                temperature: 0.7,
                responseMimeType: "application/json",
              },
            }),
            signal: AbortSignal.timeout(14000),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
          const parsed = extractJsonObject(text);
          if (parsed) return { parsed, provider: `gemini:${model}` };
        }
      } catch {
        // try next model
      }
    }
  }

  // 2) Groq JSON Mode (احتياطي فوري خلال ثانية واحدة)
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (groqKey) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          temperature: 0.7,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content || "";
        const parsed = extractJsonObject(text);
        if (parsed) return { parsed, provider: "groq:llama-3.3-70b" };
      }
    } catch {
      // fall through to routeAI
    }
  }

  // 3) Fallback عبر routeAI العام مع مهلة 15 ثانية
  try {
    const ai = await Promise.race([
      routeAI("chat_complex", systemPrompt, userPrompt),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("routeAI timeout")), 15000)),
    ]);
    const parsed = extractJsonObject(ai.text);
    if (parsed) return { parsed, provider: ai.provider };
  } catch {
    // final static fallback
  }

  return null;
}

function buildUtm(campaign: string): string {
  const base = (process.env.ACE_GEAR_STORE_URL || "").trim().replace(/\/$/, "");
  if (!base) return "";
  return `${base}?utm_source=social&utm_medium=organic&utm_campaign=${encodeURIComponent(campaign)}`;
}

function normalizeHashtags(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return ["#بادل_مصر", "#تنس_مصر", "#AceGearStore", "#PadelEgypt", "#بادل"];
  }
  const tags = raw
    .map((x) => String(x || "").trim())
    .filter(Boolean)
    .map((t) => (t.startsWith("#") ? t : `#${t.replace(/\s+/g, "_")}`))
    .slice(0, 7);
  return tags.length > 0 ? tags : ["#بادل_مصر", "#AceGearStore", "#PadelEgypt"];
}

export async function generateSmartSocialPost(input: {
  rawNote: string;
  postType: "reel" | "image" | "carousel" | "story";
  brandName?: string;
}): Promise<SmartSocialPostResult> {
  const brand = input.brandName || "Ace Gear Store";
  const utmUrl = buildUtm(`7oksha_${input.postType}`);

  const userPrompt = `المطلوب: اكتب كابشن مصري احترافي لـ ${input.postType} على فيسبوك وإنستجرام لبراند ${brand}.
الموضوع أو الملاحظة: "${input.rawNote || "معدات بادل وتنس أصلية 100% ومفحوصة قبل الشحن"}"

أرجع JSON فقط بهذا الشكل بالظبط:
{
  "caption": "الكابشن المصري الكامل بفقرات قصيرة وبدون رموز ماركداون",
  "hashtags": ["#هاشتاج1", "#هاشتاج2", "#هاشتاج3", "#هاشتاج4", "#هاشتاج5"],
  "content_pillar": "product_spotlight"
}`;

  const ai = await callFastJsonAI(SKILL_SOCIAL_STRATEGIST, userPrompt);
  if (ai) {
    const caption = String(ai.parsed.caption || "").trim();
    const pillarRaw = String(ai.parsed.content_pillar || "product_spotlight") as ContentPillar;
    const contentPillar = VALID_PILLARS.includes(pillarRaw) ? pillarRaw : "product_spotlight";
    if (caption.length >= 20) {
      return {
        caption,
        hashtags: normalizeHashtags(ai.parsed.hashtags),
        contentPillar,
        utmUrl,
        provider: ai.provider,
      };
    }
  }

  return {
    caption: `${input.rawNote || `جديد ${brand}`}\n\n✅ أصلي 100% ومفحوص فنياً قبل الشحن\n🚚 شحن مجاني فوق 6,000 ج.م | InstaPay أو عند الاستلام\n📩 اكتب "تفاصيل" في كومنت وهنبعتلك السعر والترشيح الأنسب لمستواك.`,
    hashtags: ["#بادل_مصر", "#تنس_مصر", "#AceGearStore", "#PadelEgypt", "#بادل"],
    contentPillar: "product_spotlight",
    utmUrl,
    provider: "fallback-template",
  };
}

export async function generateSmartCarousel(input: {
  topic: string;
  slidesCount?: number;
  brandName?: string;
}): Promise<SmartCarouselResult> {
  const count = Math.min(7, Math.max(3, input.slidesCount || 5));
  const brand = input.brandName || "Ace Gear Store";
  const utmUrl = buildUtm("7oksha_carousel");

  const userPrompt = `المطلوب: صمّم كاروسيل إنستجرام وفيسبوك من ${count} سلايدات بالعربي المصري لبراند ${brand}.
موضوع الكاروسيل: "${input.topic}"

قواعد صارمة للأطوال عشان التصميم على 1080x1350 يطلع نظيف:
- headline لكل سلايد: 3 إلى 6 كلمات فقط.
- subline لكل سلايد: 5 إلى 11 كلمة فقط.
- badgeText: كلمتين فقط (مثلاً: دليل سريع / الخطوة 1 / احفظ البوست).

أرجع JSON فقط بهذا الشكل:
{
  "title": "عنوان مختصر للكاروسيل",
  "content_pillar": "educational",
  "slides": [
    { "headline": "عنوان الغلاف القوي", "subline": "سطر فرعي يشوّق للسحب", "badgeText": "دليل سريع" }
  ],
  "caption": "كابشن مصري قصير للكاروسيل يدعو للحفظ Save والكومنت",
  "hashtags": ["#بادل_مصر", "#AceGearStore", "#PadelEgypt", "#تنس_مصر"]
}`;

  const ai = await callFastJsonAI(SKILL_SOCIAL_STRATEGIST, userPrompt);
  if (ai) {
    const rawSlides = Array.isArray(ai.parsed.slides) ? ai.parsed.slides : [];
    const slides: SmartCarouselSlide[] = rawSlides
      .slice(0, count)
      .map((s) => {
        const obj = s as Record<string, unknown>;
        return {
          headline: String(obj.headline || "").trim(),
          subline: String(obj.subline || "").trim(),
          badgeText: obj.badgeText ? String(obj.badgeText).trim() : undefined,
        };
      })
      .filter((s) => s.headline.length > 0);

    const pillarRaw = String(ai.parsed.content_pillar || "educational") as ContentPillar;
    const contentPillar = VALID_PILLARS.includes(pillarRaw) ? pillarRaw : "educational";

    if (slides.length >= 3) {
      return {
        title: String(ai.parsed.title || input.topic).trim(),
        slides,
        caption:
          String(ai.parsed.caption || "").trim() ||
          `احفظ البوست ده عشان ترجعله قبل ما تشتري مضربك الجاي 🔖\n📩 اكتب "ترشيح" في كومنت وهنساعدك تختار الأنسب لمستواك.`,
        hashtags: normalizeHashtags(ai.parsed.hashtags),
        contentPillar,
        utmUrl,
        provider: ai.provider,
      };
    }
  }

  return {
    title: input.topic,
    slides: [
      { headline: input.topic.slice(0, 42), subline: "اسحب لليمين عشان تعرف الخلاصة", badgeText: "دليل سريع" },
      { headline: "حدد مستوى لعبك", subline: "المبتدئ يحتاج تحكم وراحة والمتقدم يحتاج باور", badgeText: "الخطوة 1" },
      { headline: "الشكل والوزن", subline: "الدائري للتحكم والماسي لأعلى باور في السماش", badgeText: "الخطوة 2" },
      { headline: "الفحص والأصالة", subline: "كل قطعة في إيس جير بتعدي فحص فني كامل", badgeText: "ضمان 100%" },
      { headline: "محتار تختار إيه", subline: "اكتب مستواك في كومنت ونرشّحلك الأنسب فوراً", badgeText: "احفظ البوست" },
    ],
    caption: `ملخص سريع عن ${input.topic} 🎾\nاحفظ البوست عشان ترجعله، واكتب "تفاصيل" في كومنت لو عايز ترشيح لمستواك.`,
    hashtags: ["#بادل_مصر", "#تنس_مصر", "#AceGearStore", "#PadelEgypt"],
    contentPillar: "educational",
    utmUrl,
    provider: "fallback-template",
  };
}