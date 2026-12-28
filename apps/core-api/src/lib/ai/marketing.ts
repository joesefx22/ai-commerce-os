import { routeAI } from "@/lib/ai/router";
import { SKILL_MARKETING_HOOKS } from "@/lib/ai/skills";
import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";

export async function generateCampaignPack(topic: string): Promise<{ text: string; provider: string }> {
  const db = getSupabaseAdmin();
  let catalogContext = "لا توجد بيانات كتالوج متاحة حالياً.";

  if (db) {
    const rich = await db.from("v_ops_catalog_rich").select("*").limit(20);
    const items = ((rich.data || []) as Array<{
      title_ar: string;
      label: string;
      condition?: string;
      condition_notes?: string;
      price_minor: number;
      original_price_minor?: number | null;
      available: number;
      weight_grams?: number | null;
      shape?: string | null;
      surface?: string | null;
    }>);

    if (items.length > 0) {
      catalogContext = items
        .map((i) => {
          const oldP = i.original_price_minor ? ` (بدل ${formatEgpFromMinor(i.original_price_minor)})` : "";
          const specStr = [
            i.weight_grams ? `${i.weight_grams}g` : "",
            i.shape || "",
            i.surface || "",
            i.condition === "used" ? `مستعمل: ${i.condition_notes || "مفحوص"}` : "جديد",
          ]
            .filter(Boolean)
            .join(" | ");
          return `- ${i.title_ar} (${i.label}) | ${formatEgpFromMinor(i.price_minor)} ج.م${oldP} | متاح: ${i.available} | مواصفات: ${specStr}`;
        })
        .join("\n");
    }
  }

  const systemPrompt = `${SKILL_MARKETING_HOOKS}

ممنوع اختراع أسعار غير الموجودة في الكتالوج التالي. اكتب الإجابة جاهزة للتنفيذ الفوري (أقل من 2500 حرف) بالهيكل التالي:
1) سكريبت ريلز (20 ثانية بالمصري — 4 مشاهد: هوك خاطف + مواصفات + ثقة وفحص + كشف السعر وCTA).
2) كابشن فيسبوك/إنستجرام بشري غير ممل مع 5 هاشتاجات مصرية.
3) برومبت إنجليزي احترافي لصورة إعلانية سينمائية وبرومبت فيديو قصير.`;

  const userPrompt = `المطلوب حملة عن: ${topic}

الكتالوج الحقيقي ومواصفاته الآن:
${catalogContext}`;

  return routeAI("marketing", systemPrompt, userPrompt);
}

function isSafePublicUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

export async function analyzeCompetitorUrl(rawUrl: string): Promise<{ text: string; provider: string }> {
  const safeUrl = isSafePublicUrl(rawUrl);
  if (!safeUrl) {
    throw new Error("الرابط غير صالح. ابعت رابط يبدأ بـ https:// مثل: /spy https://example.com");
  }

  let extracted = "";
  try {
    const readerRes = await fetch(`https://r.jina.ai/${safeUrl.toString()}`, {
      headers: { Accept: "text/plain" },
      signal: AbortSignal.timeout(15000),
    });
    if (readerRes.ok) extracted = (await readerRes.text()).trim();
  } catch {
    // fallback below
  }

  if (!extracted) {
    const directRes = await fetch(safeUrl.toString(), {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; AceGearResearch/1.0)" },
      signal: AbortSignal.timeout(12000),
    });
    if (!directRes.ok) {
      throw new Error(`تعذر فتح صفحة المنافس (HTTP ${directRes.status})`);
    }
    const html = await directRes.text();
    extracted = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  if (extracted.length < 40) {
    throw new Error("الصفحة لم تُرجع نصاً كافياً للتحليل (ربما محمية ضد البوتات).");
  }

  const systemPrompt = `أنت محلل سوق ومنافسين متخصص في معدات البادل والتنس في مصر لصالح متجر Ace Gear Store.
حلل صفحة المنافس بدون رموز ماركداون (** أو #) في 4 نقاط عملية:
1) المنتجات والأسعار الظاهرة.
2) نقاط القوة أو العروض.
3) نقاط الضعف والثغرات.
4) زاوية التفوق التسويقي المقترحة لـ Ace Gear Store.`;

  return routeAI(
    "marketing",
    systemPrompt,
    `الرابط: ${safeUrl.toString()}\n\nمحتوى الصفحة:\n${extracted.slice(0, 6000)}`
  );
}