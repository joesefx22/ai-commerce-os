import { routeFastText } from "../ai/router";
import { composeSkillPrompt, resolveBrandContext } from "../ai/skills/router";
import type { BrandPromptContext } from "../ai/skills/types";
import { getBrandConfig, type BrandConfig } from "../brands/registry";
import { formatEgpFromMinor, getSupabaseAdmin } from "../db/supabase";
import { getCairoDateParts } from "../time";

interface InventoryRow {
  title_ar: string;
  label: string;
  price_minor: number;
  available: number;
  is_low_stock: boolean;
}

interface CommentRow {
  intent: string;
  comment_text: string;
  meta_comment_id: string;
}

interface ChatMsgRow {
  content: string;
}

type EgyptSeasonKey = "winter" | "spring" | "summer" | "autumn";

const ARABIC_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

function getEgyptSeasonContext(
  brandConfig: BrandConfig,
  now: Date = new Date()
): { label: string; seasonKey: EgyptSeasonKey } {
  const cairo = getCairoDateParts(now);
  const monthName = ARABIC_MONTHS[Math.max(0, Math.min(11, cairo.month - 1))] || `${cairo.month}`;

  let seasonKey: EgyptSeasonKey = "autumn";
  let defaultSeasonNote = "موسم اعتدال ونشاط مسائي مرتفع في مصر";

  if (cairo.month === 12 || cairo.month <= 2) {
    seasonKey = "winter";
    defaultSeasonNote = "موسم الشتاء والهدايا وبداية العام في مصر (نشاط مسائي عالي وعطلات نهاية الأسبوع)";
  } else if (cairo.month >= 3 && cairo.month <= 5) {
    seasonKey = "spring";
    defaultSeasonNote = "موسم الربيع وذروة الخروجات والأنشطة الخارجية في مصر";
  } else if (cairo.month >= 6 && cairo.month <= 8) {
    seasonKey = "summer";
    defaultSeasonNote = "موسم الصيف والساحل والأنشطة المسائية بعد المغرب في مصر";
  } else {
    seasonKey = "autumn";
    defaultSeasonNote = "موسم الخريف والعودة للروتين المنتظم وتجهيزات نهاية السنة في مصر";
  }

  const brandSeasonalNote = brandConfig.brandProfileCatalog?.seasonalAngles[seasonKey];
  const seasonNote = brandSeasonalNote || defaultSeasonNote;

  return {
    seasonKey,
    label: `${cairo.day} ${monthName} ${cairo.year} (توقيت القاهرة) — ${seasonNote}`,
  };
}

export async function generateContentIdeasFromRealData(
  clientId?: string,
  brand?: Partial<BrandPromptContext>
): Promise<string> {
  const db = getSupabaseAdmin();
  const brandConfig = getBrandConfig(clientId || brand?.clientId);
  const brandCtx = resolveBrandContext({ clientId: brandConfig.id, ...brand });
  const composed = composeSkillPrompt("content_ideas", brandCtx);
  const season = getEgyptSeasonContext(brandConfig);

  // Branch strictly by inventorySource so non-supabase_ops brands (e.g. am-elixir)
  // NEVER query Ace Gear's v_ops_inventory or ops_chat_messages tables.
  if (brandConfig.inventorySource === "supabase_ops") {
    if (!db) {
      return "⚠️ Supabase admin client غير مهيأ — راجع مفاتيح الداتابيز في Vercel.";
    }

    const [invRes, commentsRes, chatsRes] = await Promise.all([
      db
        .from("v_ops_inventory")
        .select("title_ar,label,price_minor,available,is_low_stock")
        .order("available", { ascending: true })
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
        .limit(20),
    ]);

    if (invRes.error) {
      console.error("generateContentIdeas v_ops_inventory failed:", invRes.error.message);
    }
    if (commentsRes.error) {
      console.error("generateContentIdeas social_comments failed:", commentsRes.error.message);
    }
    if (chatsRes.error) {
      console.error("generateContentIdeas ops_chat_messages failed:", chatsRes.error.message);
    }

    const inventory = ((invRes.data || []) as InventoryRow[]).filter((r) => r.available > 0);
    const lowStock = inventory.filter((r) => r.is_low_stock || r.available <= 2);
    const highStock = [...inventory]
      .filter((r) => r.available >= 3)
      .sort((a, b) => b.available - a.available)
      .slice(0, 6);

    const comments = ((commentsRes.data || []) as CommentRow[]).filter(
      (c) => !String(c.meta_comment_id || "").startsWith("sim_")
    );
    const chats = (chatsRes.data || []) as ChatMsgRow[];

    const lowStockSummary = lowStock.length
      ? lowStock
          .slice(0, 6)
          .map(
            (r) =>
              `- ${r.title_ar} (${r.label}) | متاح: ${r.available} فقط | السعر: ${formatEgpFromMinor(r.price_minor)} ج.م`
          )
          .join("\n")
      : "لا توجد منتجات بمخزون <= 2 حالياً (ممنوع اختراع ندرة).";

    const highStockSummary = highStock.length
      ? highStock
          .map(
            (r) =>
              `- ${r.title_ar} (${r.label}) | متاح: ${r.available} قطعة | السعر: ${formatEgpFromMinor(r.price_minor)} ج.م`
          )
          .join("\n")
      : "لا توجد بيانات مخزون عالٍ منفصلة حالياً.";

    const commentsSummary = comments.length
      ? comments
          .slice(0, 12)
          .map((c) => `- [${c.intent}] ${c.comment_text.slice(0, 120)}`)
          .join("\n")
      : "لا توجد كومنتات فعلية بعد (لسه ربط Meta مؤجل).";

    const chatsSummary = chats.length
      ? chats
          .slice(0, 10)
          .map((m) => `- ${m.content.slice(0, 120)}`)
          .join("\n")
      : "لا توجد رسائل عملاء مسجلة بعد.";

    const prompt = `بناءً على البيانات الحقيقية دي من متجر ${brandCtx.brandName} (${brandCtx.brandNameAr}) — وممنوع تأليف أي سعر أو خصم أو كمية غير موجودة تحت — اقترح 3 أفكار محتوى حادة وجاهزة للتنفيذ دلوقتي:

1) فكرة Carousel تعليمي أو مقارنة تكسر اعتراض شائع من أسئلة العملاء أو تحرك قرار الشراء.
2) فكرة Card لمنتج حقيقي (ندرة صادقة فقط لو available <= 2، أو عرض قيمة/باقة لتحريك المخزون العالي ورفع AOV حول سياسة الشحن).
3) فكرة Reel تجيب تفاعل ومبيعات مرتبطة بالتوقيت الموسمي الحالي في مصر وسؤال حقيقي من العملاء.

لكل فكرة اكتب بإيجاز بالعامية المصرية وبدون أي رموز ماركداون (** أو #):
- النوع والمحور
- الهوك (أول جملة توقف السكرول)
- ليه الفكرة دي مناسبة دلوقتي بناءً على البيانات والموسم
- أمر تليجرام جاهز ينسخه الأدمن فوراً:
  • للفكرة 1: /carousel <الموضوع>
  • للفكرة 2: /card <العنوان> | <السعر الحقيقي> | <الشارة>
  • للفكرة 3: /make_reel ${brandConfig.defaultReelArchetype} مع جملة الهوك المقترحة

السياق الزمني والموسمي الحالي في مصر:
${season.label}

أ) منتجات الندرة الصادقة (available <= 2):
${lowStockSummary}

ب) منتجات المخزون العالي المحتاجة حركة ورفع مبيعات:
${highStockSummary}

ج) أحدث الكومنتات الحقيقية (بدون تجريبي):
${commentsSummary}

د) أحدث أسئلة واعتراضات العملاء في الشات:
${chatsSummary}`;

    const ai = await routeFastText(composed.systemPrompt, prompt, {
      role: "content_ideas",
      temperature: 0.7,
      minLength: 40,
    });

    if (ai) {
      return [
        `💡 خطة أفكار المحتوى — ${brandCtx.brandName} (${ai.provider})`,
        `المصادر: ${inventory.length} منتج متاح (${lowStock.length} ندرة <=2 | ${highStock.length} مخزون عالٍ) | ${comments.length} كومنت | ${chats.length} رسالة`,
        `📅 الموسم: ${season.label}`,
        "",
        ai.text,
      ].join("\n");
    }

    const lines = [
      `💡 أفكار محتوى سريعة من المخزون الفعلي لـ ${brandCtx.brandName} (بدون AI):`,
      `المصادر: ${inventory.length} منتج متاح | ${lowStock.length} كمية محدودة | ${highStock.length} مخزون عالٍ`,
      `📅 الموسم: ${season.label}`,
      "",
    ];
    if (lowStock[0]) {
      const p = lowStock[0];
      lines.push(
        `1) كارت ندرة صادقة (${p.available} قطعة متاحة فقط):`,
        `/card ${p.title_ar} | ${formatEgpFromMinor(p.price_minor)} ج.م | متاح ${p.available} فقط`,
        ""
      );
    } else if (highStock[0]) {
      const p = highStock[0];
      lines.push(
        `1) كارت تحريك مخزون متاح (${p.available} قطعة):`,
        `/card ${p.title_ar} | ${formatEgpFromMinor(p.price_minor)} ج.م | متاح للشحن الفوري`,
        ""
      );
    }
    lines.push(
      "2) كاروسيل مقارنة وقرار (أعلى حفظ Save):",
      brandConfig.examples.carouselCommand,
      "",
      "3) ريل إثبات ثقة وتجربة حقيقية:",
      `/make_reel ${brandConfig.defaultReelArchetype}`
    );
    return lines.join("\n");
  }

  // Brand-profile isolated path (e.g., am-elixir): reads ONLY social_comments for this clientId
  let comments: CommentRow[] = [];
  if (db) {
    const commentsRes = await db
      .from("social_comments")
      .select("intent,comment_text,meta_comment_id")
      .eq("client_id", brandConfig.id)
      .neq("intent", "spam")
      .order("created_at", { ascending: false })
      .limit(25);

    if (commentsRes.error) {
      console.error(`generateContentIdeas social_comments (${brandConfig.id}) failed:`, commentsRes.error.message);
    } else {
      comments = ((commentsRes.data || []) as CommentRow[]).filter(
        (c) => !String(c.meta_comment_id || "").startsWith("sim_")
      );
    }
  }

  const catalog = brandConfig.brandProfileCatalog;
  const pillarsSummary = catalog?.pillars.length
    ? catalog.pillars.map((p) => `- ${p}`).join("\n")
    : `- مجال البراند: ${brandCtx.domain}\n- إثبات الثقة: ${brandCtx.trustProof}`;

  const audienceSummary = catalog?.audienceNotes.length
    ? catalog.audienceNotes.map((n) => `- ${n}`).join("\n")
    : `- جمهور ${brandCtx.brandName} في مصر`;

  const commentsSummary = comments.length
    ? comments
        .slice(0, 12)
        .map((c) => `- [${c.intent}] ${c.comment_text.slice(0, 120)}`)
        .join("\n")
    : `لا توجد كومنتات فعلية مسجلة لـ ${brandCtx.brandName} بعد (لسه ربط Meta مؤجل).`;

  const prompt = `بناءً على هوية براند ${brandCtx.brandName} (${brandCtx.brandNameAr}) والموسم الحالي في مصر — وممنوع تماماً اختراع أي سعر بالجنيه أو خصم أو كمية مخزون لأن البراند لا يعتمد على مخزون رقمي مربوط هنا — اقترح 3 أفكار محتوى راقية وجاهزة للتنفيذ دلوقتي:

1) فكرة Carousel تعليمي/حسي يساعد المشتري يختار الأنسب لذوقه أو مناسبته ويكسر تردد الشراء أونلاين.
2) فكرة Card راقية بهوية البراند (بدون اختراع سعر — استخدم مكان السعر دعوة مثل "اطلب السعر في كومنت" أو "ترشيح خاص في الرسايل").
3) فكرة Reel بستايل ${brandConfig.defaultReelArchetype} مرتبطة بالموسم الحالي في مصر وتجربة البراند الحسية.

لكل فكرة اكتب بإيجاز بالعامية المصرية الراقية وبدون أي رموز ماركداون (** أو #):
- النوع والمحور
- الهوك (أول جملة توقف السكرول)
- ليه الفكرة دي مناسبة دلوقتي بناءً على الهوية والموسم
- أمر تليجرام جاهز ينسخه الأدمن فوراً:
  • للفكرة 1: /carousel <الموضوع>
  • للفكرة 2: /card <العنوان> | <دعوة السعر/الاستشارة بدون أرقام مخترعة> | <الشارة>
  • للفكرة 3: /make_reel ${brandConfig.defaultReelArchetype} مع جملة الهوك المقترحة

السياق الزمني والموسمي الحالي في مصر:
${season.label}

أ) ملخص هوية البراند وتموضعه:
${catalog?.summaryAr || brandCtx.trustProof}

ب) محاور ومنتجات البراند الأساسية:
${pillarsSummary}

ج) شرائح واعتراضات الجمهور المستهدف:
${audienceSummary}

د) أحدث الكومنتات الحقيقية لبراند ${brandCtx.brandName} فقط:
${commentsSummary}`;

  const ai = await routeFastText(composed.systemPrompt, prompt, {
    role: "content_ideas",
    temperature: 0.7,
    minLength: 40,
  });

  if (ai) {
    return [
      `💡 خطة أفكار المحتوى — ${brandCtx.brandName} (${ai.provider})`,
      `المصادر: ملف هوية ${brandCtx.brandName} + السياق الموسمي | ${comments.length} كومنت خاص بالبراند`,
      `📅 الموسم: ${season.label}`,
      "",
      ai.text,
    ].join("\n");
  }

  return [
    `💡 أفكار محتوى سريعة لبراند ${brandCtx.brandName} (بدون AI):`,
    `المصادر: ملف هوية ${brandCtx.brandName} | ${comments.length} كومنت`,
    `📅 الموسم: ${season.label}`,
    "",
    "1) كارت بهوية البراند الفاخرة:",
    brandConfig.examples.cardCommand,
    "",
    "2) كاروسيل اختيار العطر والمناسبة (أعلى حفظ Save):",
    brandConfig.examples.carouselCommand,
    "",
    "3) ريل سينمائي فاخر:",
    `/make_reel ${brandConfig.defaultReelArchetype}`,
  ].join("\n");
}
