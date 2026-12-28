import { routeAI } from "@/lib/ai/router";
import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";

export async function generateCampaignPack(topic: string): Promise<{ text: string; provider: string }> {
  const db = getSupabaseAdmin();
  let catalogContext = "لا توجد بيانات كتالوج متاحة حالياً.";

  if (db) {
    const { data } = await db.from("v_ops_inventory").select("*").limit(20);
    const items = (data || []) as Array<{
      title_ar: string;
      label: string;
      price_minor: number;
      available: number;
    }>;

    if (items.length > 0) {
      catalogContext = items
        .map(
          (i) =>
            `- ${i.title_ar} (${i.label}) | السعر: ${formatEgpFromMinor(i.price_minor)} ج.م | المتاح: ${i.available}`
        )
        .join("\n");
    }
  }

  const systemPrompt = `أنت مدير تسويق ومحتوى محترف لمتجر Ace Gear Store في مصر (مضارب بادل وتنس وأحذية ملاعب أصلية — جديد ومستعمل مفحوص).
ممنوع اختراع أسعار غير الموجودة في الكتالوج التالي. ممنوع استخدام رموز ماركداون مثل النجوم ** أو # أو \`.
اكتب الإجابة مختصرة وجاهزة للتنفيذ الفوري (لا تتجاوز 2500 حرف) بالهيكل التالي فقط:
1) سكريبت ريلز (25 ثانية بالمصري — Hook خاطف أول 3 ثواني + القيمة + CTA واضح).
2) كابشن فيسبوك/إنستجرام جاهز للنشر مع 5 هاشتاجات مصرية.
3) برومبت إنجليزي احترافي واحد لتوليد صورة إعلانية فخمة (Nano Banana / Flow) وبرومبت فيديو قصير (Veo).`;

  const userPrompt = `المطلوب حملة عن: ${topic}

الكتالوج الحقيقي المتاح في المتجر الآن:
${catalogContext}`;

  return routeAI("tier3", systemPrompt, userPrompt);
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

  // استخراج محتوى الصفحة نظيفاً عبر Jina Reader المجاني مع Fallback للجلب المباشر
  let extracted = "";
  try {
    const readerRes = await fetch(`https://r.jina.ai/${safeUrl.toString()}`, {
      headers: { Accept: "text/plain" },
      signal: AbortSignal.timeout(15000),
    });
    if (readerRes.ok) {
      extracted = (await readerRes.text()).trim();
    }
  } catch {
    // Fallback below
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

  const systemPrompt = `أنت محلل سوق ومنافسين متخصص في التجارة الإلكترونية ومعدات البادل والتنس في مصر لصالح متجر Ace Gear Store.
حلل صفحة المنافس التالية بدون رموز ماركداون (** أو #) واكتب تقريراً عملياً مختصراً من 4 نقاط:
1) المنتجات والأسعار الظاهرة في الصفحة.
2) نقاط القوة أو العروض اللي بيستخدمها.
3) نقاط الضعف أو الثغرات (مثل غياب المستعمل المفحوص، بطء، ضعف الوصف، غياب الـ 3D، أسعار عالية).
4) زاوية الهجوم والتسويق المقترحة لـ Ace Gear Store للتفوق عليه.`;

  return routeAI(
    "tier3",
    systemPrompt,
    `الرابط: ${safeUrl.toString()}\n\nمحتوى الصفحة:\n${extracted.slice(0, 6000)}`
  );
}