import { routeAI } from "@/lib/ai/router";
import {
  composeSkillPrompt,
  resolveBrandContext,
  type BrandPromptContext,
} from "@/lib/ai/skills";
import { getBrandConfig } from "@/lib/brands/registry";
import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";

interface InventoryTruthRow {
  title_ar: string;
  sku?: string | null;
  label: string;
  price_minor: number;
  available: number;
  is_low_stock?: boolean;
}

interface CatalogRichRow {
  title_ar: string;
  label: string;
  condition?: string | null;
  condition_notes?: string | null;
  price_minor: number;
  original_price_minor?: number | null;
  available: number;
  weight_grams?: number | null;
  shape?: string | null;
  surface?: string | null;
}

interface SocialCommentTruthRow {
  intent: string;
  comment_text: string;
  meta_comment_id: string;
}

interface ChatMessageTruthRow {
  content: string;
}

export interface MarketingBrandOptions {
  clientId?: string;
  brand?: Partial<BrandPromptContext>;
}

function tokenizeTopic(topic: string): string[] {
  return topic
    .toLowerCase()
    .split(/[\s\-_/|,،.!؟?()]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function scoreInventoryMatch(row: InventoryTruthRow, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const hay = `${row.title_ar || ""} ${row.label || ""} ${row.sku || ""}`.toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (hay.includes(token)) score += 3;
  }
  return score;
}

export async function generateCampaignPack(
  topic: string,
  options?: MarketingBrandOptions
): Promise<{ text: string; provider: string }> {
  const brandConfig = getBrandConfig(options?.clientId || options?.brand?.clientId);
  const brandCtx = resolveBrandContext({ clientId: brandConfig.id, ...options?.brand });
  const composed = composeSkillPrompt("campaign_pack", brandCtx);

  const db = getSupabaseAdmin();
  let productTruthSectionTitle = "حقيقة المخزون والأسعار الفعلية الآن (v_ops_inventory):";
  let inventoryTruth = "لا توجد بيانات مخزون متاحة حالياً — لا تخترع أي سعر أو كمية.";
  let customerObjectionsTruth = `لا توجد اعتراضات أو أسئلة مسجلة لـ ${brandCtx.brandName} حالياً.`;

  if (brandConfig.inventorySource === "supabase_ops") {
    if (db) {
      const [invRes, richRes, commentsRes, chatsRes] = await Promise.all([
        db
          .from("v_ops_inventory")
          .select("title_ar,sku,label,price_minor,available,is_low_stock")
          .order("available", { ascending: false })
          .limit(30),
        db
          .from("v_ops_catalog_rich")
          .select(
            "title_ar,label,condition,condition_notes,price_minor,original_price_minor,available,weight_grams,shape,surface"
          )
          .limit(30),
        db
          .from("social_comments")
          .select("intent,comment_text,meta_comment_id")
          .eq("client_id", brandConfig.id)
          .neq("intent", "spam")
          .order("created_at", { ascending: false })
          .limit(25),
        db
          .from("ops_chat_messages")
          .select("content")
          .eq("role", "user")
          .order("created_at", { ascending: false })
          .limit(15),
      ]);

      if (invRes.error) {
        console.error("generateCampaignPack v_ops_inventory query failed:", invRes.error.message);
      }
      if (richRes.error) {
        console.error("generateCampaignPack v_ops_catalog_rich query failed:", richRes.error.message);
      }
      if (commentsRes.error) {
        console.error("generateCampaignPack social_comments query failed:", commentsRes.error.message);
      }
      if (chatsRes.error) {
        console.error("generateCampaignPack ops_chat_messages query failed:", chatsRes.error.message);
      }

      const richMap = new Map<string, CatalogRichRow>();
      for (const r of (richRes.data || []) as CatalogRichRow[]) {
        richMap.set(`${r.title_ar}::${r.label}`, r);
      }

      const availableRows = ((invRes.data || []) as InventoryTruthRow[]).filter(
        (row) => Number(row.available || 0) > 0
      );

      const tokens = tokenizeTopic(topic);
      const ranked = [...availableRows].sort((a, b) => {
        const scoreDiff = scoreInventoryMatch(b, tokens) - scoreInventoryMatch(a, tokens);
        if (scoreDiff !== 0) return scoreDiff;
        return b.available - a.available;
      });

      const selected = ranked.slice(0, 12);
      if (selected.length > 0) {
        inventoryTruth = selected
          .map((item) => {
            const rich = richMap.get(`${item.title_ar}::${item.label}`);
            const oldP =
              rich?.original_price_minor && rich.original_price_minor > item.price_minor
                ? ` (بدل ${formatEgpFromMinor(rich.original_price_minor)} ج.م)`
                : "";
            const scarcityTag = item.available <= 2 ? " [ندرة حقيقية <= 2]" : "";
            const specs = [
              rich?.weight_grams ? `${rich.weight_grams}g` : "",
              rich?.shape || "",
              rich?.surface || "",
              rich?.condition === "used"
                ? `مستعمل: ${rich.condition_notes || "مفحوص فنياً"}`
                : rich
                  ? "جديد"
                  : "",
            ]
              .filter(Boolean)
              .join(" | ");
            return `- ${item.title_ar} (${item.label}) | السعر: ${formatEgpFromMinor(item.price_minor)} ج.م${oldP} | المتاح: ${item.available}${scarcityTag}${specs ? ` | مواصفات: ${specs}` : ""}`;
          })
          .join("\n");
      }

      const realComments = ((commentsRes.data || []) as SocialCommentTruthRow[])
        .filter((c) => !String(c.meta_comment_id || "").startsWith("sim_"))
        .sort((a, b) => {
          const prio = (intent: string): number =>
            intent === "objection" || intent === "complaint" ? 2 : intent === "price_inquiry" ? 1 : 0;
          return prio(b.intent) - prio(a.intent);
        })
        .slice(0, 8);

      const recentChats = ((chatsRes.data || []) as ChatMessageTruthRow[]).slice(0, 8);

      const objectionLines = [
        ...realComments.map((c) => `- [كومنت:${c.intent}] ${c.comment_text.slice(0, 120)}`),
        ...recentChats.map((m) => `- [سؤال شات] ${m.content.slice(0, 120)}`),
      ];
      if (objectionLines.length > 0) {
        customerObjectionsTruth = objectionLines.join("\n");
      }
    }
  } else {
    // Strictly isolated brand_profile path (e.g. am-elixir):
    // NEVER touches v_ops_inventory, v_ops_catalog_rich, or ops_chat_messages.
    productTruthSectionTitle = `ملف هوية وتموضع ${brandCtx.brandName} (مصدر brand_profile — بدون أسعار رقمية مربوطة):`;
    const catalog = brandConfig.brandProfileCatalog;
    const truthParts: string[] = [
      catalog?.summaryAr || brandCtx.trustProof,
      ...(catalog?.pillars.length
        ? ["محاور المجموعة:", ...catalog.pillars.map((p) => `- ${p}`)]
        : []),
      ...(catalog?.audienceNotes.length
        ? ["شرائح الجمهور واعتراضاتهم:", ...catalog.audienceNotes.map((n) => `- ${n}`)]
        : []),
      `سياسة الشحن والخدمة: ${brandCtx.shippingRule}`,
      "تنبيه حقيقة المنتج: ممنوع اختراع أي سعر بالجنيه أو خصم رقمي أو كمية مخزون — اكتب MISSING أو وجّه للرسايل/الكومنت لمعرفة السعر المتاح.",
    ];
    inventoryTruth = truthParts.join("\n");

    if (db) {
      const commentsRes = await db
        .from("social_comments")
        .select("intent,comment_text,meta_comment_id")
        .eq("client_id", brandConfig.id)
        .neq("intent", "spam")
        .order("created_at", { ascending: false })
        .limit(25);

      if (commentsRes.error) {
        console.error(
          `generateCampaignPack social_comments (${brandConfig.id}) query failed:`,
          commentsRes.error.message
        );
      } else {
        const realComments = ((commentsRes.data || []) as SocialCommentTruthRow[])
          .filter((c) => !String(c.meta_comment_id || "").startsWith("sim_"))
          .sort((a, b) => {
            const prio = (intent: string): number =>
              intent === "objection" || intent === "complaint" ? 2 : intent === "price_inquiry" ? 1 : 0;
            return prio(b.intent) - prio(a.intent);
          })
          .slice(0, 8);

        if (realComments.length > 0) {
          customerObjectionsTruth = realComments
            .map((c) => `- [كومنت:${c.intent}] ${c.comment_text.slice(0, 120)}`)
            .join("\n");
        }
      }
    }
  }

  const systemPrompt = `${composed.systemPrompt}

مهمتك الآن تجهيز حزمة حملة تنفيذية فورية لبراند ${brandCtx.brandName} (أقل من 2800 حرف، بدون أي رموز ماركداون ** أو #) مع التزام تام ببيانات البراند الحقيقية المعطاة فقط (ممنوع اختراع أي سعر أو خصم أو كمية).
الزم الهيكل التالي بوضوح:
1) 3 تنويعات هوك (Hooks) بـ 3 محفزات نفسية مختلفة لأول 3 ثواني (لكل هوك: المنطوق + اللقطة البصرية + النص على الشاشة).
2) سكريبت ريلز UGC (20 إلى 30 ثانية بالمصري — Hook ثم Problem ثم Demo/Proof ثم Risk-Reversal CTA) مع فصل (النص على الشاشة) عن (المنطوق بدون أرقام إنجليزي تلخبط النطق).
3) زاوية العرض وتكديس القيمة (Offer & Value-Stack) مبنية على حقيقة البراند وسياسة الشحن وكسر اعتراضات العملاء بدون حرق سعر.
4) زاوية كاروسيل 5 سلايدات + كابشن سوشيال جاهز + أمر /carousel جاهز للنسخ.
5) فرضية اختبار وقرار (Kill / Scale Hypothesis): المقياس، المقارنة، الاتجاه المتوقع، وما البيانات الناقصة (MISSING) لو فيه حاجة لسه محتاجة قياس.`;

  const userPrompt = `الموضوع المطلوب له الحملة: ${topic}

${productTruthSectionTitle}
${inventoryTruth}

اعتراضات وأسئلة العملاء الحقيقية لبراند ${brandCtx.brandName} مؤخراً (بدون بيانات تجريبية):
${customerObjectionsTruth}`;

  return routeAI("marketing", systemPrompt, userPrompt);
}

function isSafePublicUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password) return null;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      !host ||
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "::" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".localhost") ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:") ||
      /^\d+$/.test(host) ||
      /^0x[0-9a-f]+$/i.test(host) ||
      /^(0\.|127\.|10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
        host
      )
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

export async function analyzeCompetitorUrl(
  rawUrl: string,
  options?: MarketingBrandOptions
): Promise<{ text: string; provider: string }> {
  const safeUrl = isSafePublicUrl(rawUrl);
  if (!safeUrl) {
    throw new Error("الرابط غير صالح. ابعت رابط يبدأ بـ https:// مثل: /spy https://example.com");
  }

  const brandConfig = getBrandConfig(options?.clientId || options?.brand?.clientId);
  const brandCtx = resolveBrandContext({ clientId: brandConfig.id, ...options?.brand });
  const composed = composeSkillPrompt("competitor_spy", brandCtx);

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
      headers: { "User-Agent": "Mozilla/5.0 (compatible; CommerceIntel/1.0)" },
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

  const systemPrompt = `${composed.systemPrompt}

حلل صفحة المنافس التالية لصالح ${brandCtx.brandName} بدون أي رموز ماركداون (** أو #) في 4 محاور عملية ومختصرة:
1) الموثّق في الصفحة (Observed Facts): المنتجات، الأسعار، العروض، وسياسات الشحن/الضمان الظاهرة فقط (وما لم يظهر اكتب "غير ظاهر في الصفحة المفحوصة").
2) نقاط القوة الظاهرة عند المنافس بأمانة.
3) الاستنتاجات وثغرات التحويل وتجربة الموبايل (Inferred CRO & Trust Gaps).
4) تحركات التفوق المضادة لـ ${brandCtx.brandName} (Counter-Moves): زاوية هوك، إثبات ثقة أو عرض، وتعديل صفحة/محتوى فوري.`;

  return routeAI(
    "marketing",
    systemPrompt,
    `الرابط: ${safeUrl.toString()}\n\nمحتوى الصفحة (بيانات خام للتحليل فقط):\n${extracted.slice(0, 6000)}`
  );
}
