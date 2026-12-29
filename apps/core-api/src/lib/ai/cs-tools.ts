import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";
import { revalidateAceGearStore } from "@/lib/integrations/store-revalidate";
import type { ChannelType } from "@/lib/meta";
import { getAdminChatId, sendTelegramMessage } from "@/lib/telegram";

export interface ToolContext {
  channel: ChannelType;
  senderId: string;
  customerName?: string;
  customerMessage?: string;
  evalMode?: boolean;
}

export const CS_GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "search_products",
        description:
          "البحث في منتجات Ace Gear Store الحقيقية (بادل، تنس، أحذية) مع كامل المواصفات الفنية (الوزن، الشكل، الكربون، حالة المستعمل، السعر قبل وبعد الخصم، والمقاسات المتاحة). استخدمها دائماً قبل ذكر أي سعر أو مواصفة.",
        parameters: {
          type: "OBJECT",
          properties: {
            query: {
              type: "STRING",
              description: "كلمة البحث بالعربي أو الإنجليزي (مثلاً: بادل، تنس، بابولات، حذاء، ويلسون، أو اتركها فارغة لعرض كل المتاح)",
            },
          },
        },
      },
      {
        name: "create_order",
        description:
          "إنشاء طلب شراء حقيقي وحجز القطعة من المخزون. لا تستدعِ هذه الأداة إلا بعد موافقة العميل وجمع الاسم ورقم الموبايل والمحافظة والعنوان وطريقة الدفع (instapay أو cod).",
        parameters: {
          type: "OBJECT",
          properties: {
            customer_name: { type: "STRING", description: "الاسم الكامل للعميل" },
            customer_phone: { type: "STRING", description: "رقم موبايل العميل المصري (مثل 010xxxxxxxx)" },
            governorate_code: {
              type: "STRING",
              description: "كود المحافظة: CAI (القاهرة) | GIZ (الجيزة) | ALX (الإسكندرية) | DEL (الدلتا) | UPP (الصعيد والبحر الأحمر)",
            },
            address_line1: { type: "STRING", description: "العنوان التفصيلي للشحن" },
            product_id: { type: "INTEGER", description: "رقم product_id من نتيجة search_products" },
            variant_id: { type: "INTEGER", description: "رقم variant_id للمنتجات ذات المقاسات (أو احذفه لو المنتج بدون مقاس)" },
            quantity: { type: "INTEGER", description: "الكمية المطلوبة (عادة 1)" },
            payment_method: { type: "STRING", description: "طريقة الدفع: instapay أو cod" },
          },
          required: [
            "customer_name",
            "customer_phone",
            "governorate_code",
            "address_line1",
            "product_id",
            "quantity",
            "payment_method",
          ],
        },
      },
      {
        name: "track_order",
        description: "معرفة حالة طلب سابق وحالة الشحن عبر رقم الطلب أو رقم موبايل العميل.",
        parameters: {
          type: "OBJECT",
          properties: {
            order_id: { type: "INTEGER", description: "رقم الطلب إن وجد" },
            customer_phone: { type: "STRING", description: "رقم موبايل العميل إن لم يذكر رقم الطلب" },
          },
        },
      },
      {
        name: "escalate_to_human",
        description:
          "تحويل المحادثة فوراً لإنسان وإيقاف الرد التلقائي عند وجود شكوى، خدش أو عيب، طلب استرجاع، طلب شراء جملة، مشكلة دفع، أو سؤال غير متوفر في بيانات المتجر.",
        parameters: {
          type: "OBJECT",
          properties: {
            reason: { type: "STRING", description: "سبب التحويل المختصر لصاحب المتجر" },
          },
          required: ["reason"],
        },
      },
    ],
  },
];

export const CS_OPENAI_TOOLS = CS_GEMINI_TOOLS[0].functionDeclarations.map((fn) => ({
  type: "function" as const,
  function: {
    name: fn.name,
    description: fn.description,
    parameters: {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(fn.parameters.properties).map(([k, v]) => [
          k,
          { type: v.type.toLowerCase(), description: v.description },
        ])
      ),
      required: "required" in fn.parameters ? fn.parameters.required : [],
    },
  },
}));

interface RichCatalogRow {
  product_id: number;
  variant_id: number | null;
  title_ar: string;
  brand_name?: string;
  sku: string;
  label: string;
  sport_type?: string;
  product_type?: string;
  condition?: string;
  condition_grade?: string | null;
  condition_notes?: string;
  price_minor: number;
  original_price_minor?: number | null;
  available: number;
  weight_grams?: number | null;
  balance?: string | null;
  shape?: string | null;
  surface?: string | null;
  core?: string | null;
  thickness_mm?: number | null;
  head_size_cm2?: number | null;
  string_pattern?: string | null;
  court_type?: string | null;
  specs_notes?: string;
}

const SEARCH_SYNONYMS: Record<string, string[]> = {
  بادل: ["padel"],
  padel: ["بادل"],
  تنس: ["tennis"],
  tennis: ["تنس"],
  حذاء: ["shoe", "shoes", "جزمه"],
  جزمه: ["حذاء", "shoe", "shoes"],
  كوتشي: ["حذاء", "shoe", "shoes"],
  مستعمل: ["used"],
  used: ["مستعمل"],
  جديد: ["new"],
  بابولات: ["babolat"],
  babolat: ["بابولات"],
  ويلسون: ["wilson"],
  wilson: ["ويلسون"],
  اديداس: ["adidas"],
  adidas: ["اديداس"],
  نوكس: ["nox"],
  nox: ["نوكس"],
  هيد: ["head"],
  head: ["هيد"],
  بولبادل: ["bullpadel"],
  bullpadel: ["بولبادل"],
  اسيكس: ["asics"],
  asics: ["اسيكس"],
};

const STOP_WORDS = new Set([
  "عايز",
  "محتاج",
  "عندكم",
  "بكام",
  "سعر",
  "الاسعار",
  "كام",
  "ايه",
  "لو",
  "سمحت",
  "من",
  "في",
  "على",
  "عن",
  "ممكن",
  "فيه",
  "فيش",
  "موجود",
  "متاح",
]);

function normalizeArabic(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();
}

function sanitizePostgrestTerm(term: string): string {
  return term.replace(/[,()%*\\"]/g, "").trim();
}

function buildSearchTerms(rawQuery: string): { rawTerms: string[]; normalizedTerms: string[] } {
  const split = rawQuery
    .trim()
    .split(/[\s\-_/،,؟?!.]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const meaningful = split.filter((t) => !STOP_WORDS.has(normalizeArabic(t)));
  const baseTerms = meaningful.length > 0 ? meaningful : split;

  const rawSet = new Set<string>();
  const normSet = new Set<string>();

  for (const term of baseTerms) {
    const cleanRaw = sanitizePostgrestTerm(term);
    const norm = normalizeArabic(cleanRaw);
    if (cleanRaw.length >= 2) rawSet.add(cleanRaw);
    if (norm.length >= 2) {
      normSet.add(norm);
      const syns = SEARCH_SYNONYMS[norm];
      if (syns) {
        for (const s of syns) {
          rawSet.add(s);
          normSet.add(normalizeArabic(s));
        }
      }
    }
  }

  return {
    rawTerms: [...rawSet].slice(0, 8),
    normalizedTerms: [...normSet].slice(0, 12),
  };
}

function buildRowHaystack(item: RichCatalogRow): string {
  return normalizeArabic(
    [
      item.title_ar,
      item.brand_name,
      item.sku,
      item.label,
      item.sport_type,
      item.product_type,
      item.condition,
      item.condition_notes,
      item.specs_notes,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

function normalizePhoneForSearch(raw: string): string | null {
  const westernDigits = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  let digits = westernDigits.replace(/\D/g, "");
  if (!digits) return null;

  if (digits.startsWith("0020")) {
    digits = digits.slice(4);
  } else if (digits.startsWith("20") && digits.length >= 11) {
    digits = digits.slice(2);
  }

  digits = digits.replace(/^0+/, "");
  if (digits.length < 7) return null;
  return digits.slice(-10);
}

function formatCatalogItem(i: RichCatalogRow): Record<string, unknown> {
  return {
    product_id: i.product_id,
    variant_id: i.variant_id,
    title: i.title_ar,
    brand: i.brand_name || null,
    variant_label: i.label,
    sku: i.sku,
    condition: i.condition === "used" ? `مستعمل (${i.condition_grade || "مفحوص"})` : "جديد",
    condition_notes: i.condition_notes || null,
    price_egp: formatEgpFromMinor(i.price_minor),
    original_price_egp: i.original_price_minor ? formatEgpFromMinor(i.original_price_minor) : null,
    available_qty: i.available,
    in_stock: i.available > 0,
    specs: {
      weight_grams: i.weight_grams ?? null,
      balance: i.balance ?? null,
      shape: i.shape ?? null,
      surface: i.surface ?? null,
      core: i.core ?? null,
      thickness_mm: i.thickness_mm ?? null,
      head_size_cm2: i.head_size_cm2 ?? null,
      string_pattern: i.string_pattern ?? null,
      court_type: i.court_type ?? null,
      notes: i.specs_notes || null,
    },
  };
}

export async function executeCsTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<Record<string, unknown>> {
  const db = getSupabaseAdmin();
  if (!db) return { ok: false, error: "Database unavailable" };

  if (name === "search_products") {
    const q = String(args.query || "").trim();
    const { rawTerms, normalizedTerms } = buildSearchTerms(q);

    // 1) Browse mode when query is empty or only stop-words
    if (normalizedTerms.length === 0) {
      const richRes = await db
        .from("v_ops_catalog_rich")
        .select("*")
        .order("available", { ascending: false })
        .limit(50);

      let rows: RichCatalogRow[] = [];
      if (!richRes.error && richRes.data) {
        rows = richRes.data as RichCatalogRow[];
      } else {
        const basicRes = await db
          .from("v_ops_inventory")
          .select("*")
          .order("available", { ascending: false })
          .limit(50);
        if (basicRes.error) return { ok: false, error: basicRes.error.message };
        rows = (basicRes.data || []) as RichCatalogRow[];
      }

      return {
        ok: true,
        matched: true,
        count: rows.length,
        items: rows.slice(0, 12).map(formatCatalogItem),
      };
    }

    // 2) Targeted server-side search via PostgREST .or() across searchable columns
    const richCols = [
      "title_ar",
      "brand_name",
      "sku",
      "label",
      "sport_type",
      "product_type",
      "condition",
      "condition_notes",
    ];
    const basicCols = ["title_ar", "sku", "label"];

    const buildOrFilter = (cols: string[], terms: string[]): string =>
      terms
        .slice(0, 6)
        .flatMap((term) => cols.map((col) => `${col}.ilike.%${term}%`))
        .join(",");

    let rows: RichCatalogRow[] = [];
    let useBasicFallback = false;

    const richOr = buildOrFilter(richCols, rawTerms);
    const richRes = await db.from("v_ops_catalog_rich").select("*").or(richOr).limit(100);
    if (!richRes.error && richRes.data) {
      rows = richRes.data as RichCatalogRow[];
    } else {
      useBasicFallback = true;
      const basicOr = buildOrFilter(basicCols, rawTerms);
      const basicRes = await db.from("v_ops_inventory").select("*").or(basicOr).limit(100);
      if (basicRes.error) return { ok: false, error: basicRes.error.message };
      rows = (basicRes.data || []) as RichCatalogRow[];
    }

    // 3) If DB ilike returned 0 (e.g., Arabic hamza/taa-marbouta variant), run normalized scan
    if (rows.length === 0) {
      const scanTable = useBasicFallback ? "v_ops_inventory" : "v_ops_catalog_rich";
      const scanRes = await db.from(scanTable).select("*").limit(250);
      if (!scanRes.error && scanRes.data) {
        rows = (scanRes.data as RichCatalogRow[]).filter((item) => {
          const hay = buildRowHaystack(item);
          return normalizedTerms.some((t) => hay.includes(t));
        });
      }
    }

    // Rank matching rows by term overlap + in-stock status
    const scored = rows
      .map((item) => {
        const hay = buildRowHaystack(item);
        const matchCount = normalizedTerms.reduce((acc, t) => (hay.includes(t) ? acc + 1 : acc), 0);
        return { item, matchCount };
      })
      .filter((entry) => entry.matchCount > 0)
      .sort((a, b) => {
        if (b.matchCount !== a.matchCount) return b.matchCount - a.matchCount;
        const aStock = a.item.available > 0 ? 1 : 0;
        const bStock = b.item.available > 0 ? 1 : 0;
        return bStock - aStock;
      });

    if (scored.length === 0) {
      return {
        ok: true,
        matched: false,
        count: 0,
        items: [],
        message: "لم يتم العثور على منتجات مطابقة لهذا البحث في المخزون الحالي. لا تقترح أسعاراً أو منتجات غير موجودة.",
      };
    }

    return {
      ok: true,
      matched: true,
      count: scored.length,
      items: scored.slice(0, 12).map((entry) => formatCatalogItem(entry.item)),
    };
  }

  if (name === "create_order") {
    const paymentMethod = String(args.payment_method || "cod").toLowerCase() === "instapay" ? "instapay" : "cod";

    if (ctx.evalMode) {
      return {
        ok: true,
        dry_run: true,
        order_id: 99999,
        payment_method: paymentMethod,
        exact_total_to_pay_egp: paymentMethod === "instapay" ? "11,499.87" : "11,500.00",
        instapay_ipa: paymentMethod === "instapay" ? (process.env.INSTAPAY_IPA?.trim() || "acegear@instapay") : null,
        reservation_note: "محاكاة اختبار فقط — لم يتم خصم مخزون فعلي.",
      };
    }

    const liveIpa = (process.env.INSTAPAY_IPA || "").trim();
    if (paymentMethod === "instapay" && !liveIpa) {
      const adminChatId = getAdminChatId();
      if (adminChatId) {
        await sendTelegramMessage(
          adminChatId,
          `⚠️ تنبيه عاجل: العميل ${String(args.customer_name || ctx.customerName || ctx.senderId)} طلب الدفع بـ InstaPay لكن متغير INSTAPAY_IPA غير مضاف في Vercel.`
        );
      }
      return {
        ok: false,
        instapay_ipa: null,
        escalation_required: true,
        error:
          "عنوان التحويل الرسمي لـ InstaPay غير مهيأ آلياً حالياً. أبلغ العميل بأدب أن أحد ممثلي خدمة العملاء سيتواصل معه فوراً لإرسال بيانات التحويل الرسمية وتأكيد الطلب، أو اعرض عليه الدفع عند الاستلام (COD)، واستدعِ escalate_to_human.",
      };
    }

    const { data, error } = await db.rpc("ops_create_ai_order", {
      p_customer_name: String(args.customer_name || "").trim(),
      p_customer_phone: String(args.customer_phone || "").trim(),
      p_governorate_code: String(args.governorate_code || "CAI").trim().toUpperCase(),
      p_address_line1: String(args.address_line1 || "").trim(),
      p_product_id: Number(args.product_id),
      p_variant_id: args.variant_id ? Number(args.variant_id) : null,
      p_quantity: Number(args.quantity || 1),
      p_payment_method: paymentMethod,
    });

    if (error) return { ok: false, error: error.message };

    // Non-blocking storefront cache revalidation after stock reservation/order creation
    try {
      const productIdNum = Number(args.product_id);
      const slugs: string[] = [];
      if (Number.isInteger(productIdNum) && productIdNum > 0) {
        const { data: prodRow } = await db
          .from("products")
          .select("slug")
          .eq("id", productIdNum)
          .maybeSingle();
        const slugVal =
          prodRow && typeof (prodRow as { slug?: unknown }).slug === "string"
            ? (prodRow as { slug: string }).slug.trim()
            : "";
        if (slugVal) slugs.push(slugVal);
      }
      await revalidateAceGearStore({
        event: "ai_order_created",
        productSlugs: slugs,
      });
    } catch (revalErr) {
      console.warn(
        "create_order storefront revalidation failed:",
        revalErr instanceof Error ? revalErr.message : String(revalErr)
      );
    }

    return {
      ok: true,
      order_id: data.order_id,
      payment_method: data.payment_method,
      subtotal_egp: formatEgpFromMinor(data.subtotal_minor),
      shipping_egp: formatEgpFromMinor(data.shipping_fee_minor),
      instapay_unique_discount_egp: formatEgpFromMinor(data.discount_minor),
      exact_total_to_pay_egp: formatEgpFromMinor(data.total_minor),
      instapay_ipa: data.payment_method === "instapay" ? liveIpa : null,
      reservation_note:
        data.payment_method === "instapay"
          ? "القطعة محجوزة لمدة 60 دقيقة. يجب تحويل المبلغ بالقرش بالظبط لتأكيد الطلب والشحن أوتوماتيك."
          : "تم تأكيد حجز القطعة للدفع عند الاستلام.",
    };
  }

  if (name === "track_order") {
    const orderId = args.order_id ? Number(args.order_id) : null;
    const rawPhone = String(args.customer_phone || "").trim();

    let query = db
      .from("v_ops_recent_orders")
      .select("id, customer_name, order_status, fulfillment_status, payment_method, payment_status, expected_amount_minor, created_at")
      .limit(3);

    if (orderId && Number.isFinite(orderId)) {
      query = query.eq("id", orderId);
    } else if (rawPhone) {
      const normalized = normalizePhoneForSearch(rawPhone);
      if (!normalized) {
        return { ok: false, error: "رقم الموبايل غير مكتمل — يرجى كتابة رقم الموبايل المصري الصحيح (مثل 010xxxxxxxx)." };
      }
      query = query.ilike("customer_phone", `%${normalized}%`);
    } else {
      return { ok: false, error: "يرجى طلب رقم الطلب أو رقم الموبايل من العميل أولاً." };
    }

    const { data: orders, error } = await query;
    if (error) return { ok: false, error: error.message };
    if (!orders || orders.length === 0) {
      return { ok: true, found: false, message: "لم يتم العثور على طلب بهذه البيانات." };
    }

    const ids = orders.map((o) => o.id);
    const { data: shipments, error: shipErr } = await db
      .from("shipments")
      .select("order_id, provider, tracking_number, status")
      .in("order_id", ids);

    if (shipErr) {
      console.error("track_order shipments query failed:", shipErr.message);
    }

    return {
      ok: true,
      found: true,
      orders: orders.map((o) => ({
        order_id: o.id,
        status: o.order_status,
        fulfillment_status: o.fulfillment_status,
        payment_method: o.payment_method,
        payment_status: o.payment_status,
        total_egp: formatEgpFromMinor(o.expected_amount_minor),
        shipment: (shipments || []).find((s) => s.order_id === o.id) || null,
      })),
    };
  }

  if (name === "escalate_to_human") {
    const reason = String(args.reason || "طلب تواصل مع خدمة العملاء");
    if (ctx.evalMode) {
      return { ok: true, escalated: true, dry_run: true, reason };
    }

    const { error: sessErr } = await db.from("ops_chat_sessions").upsert({
      channel: ctx.channel,
      sender_id: ctx.senderId,
      customer_name: ctx.customerName || "",
      human_takeover: true,
      escalation_reason: reason,
      updated_at: new Date().toISOString(),
    });
    if (sessErr) {
      console.error("escalate_to_human session upsert failed:", sessErr.message);
    }

    const { error: fbErr } = await db.from("ops_eval_feedback").insert({
      channel: ctx.channel,
      sender_id: ctx.senderId,
      feedback_type: "escalation",
      customer_message: (ctx.customerMessage || "").slice(0, 1000),
      notes: reason,
    });
    if (fbErr) {
      console.error("escalate_to_human feedback insert failed:", fbErr.message);
    }

    const adminChatId = getAdminChatId();
    if (adminChatId) {
      await sendTelegramMessage(
        adminChatId,
        `🙋‍♂️ تحويل محادثة لإنسان فوراً!\n• القناة: ${ctx.channel}\n• العميل: ${ctx.customerName || ctx.senderId} (${ctx.senderId})\n• السبب: ${reason}\n\nتم إيقاف البوت على هذه المحادثة. لإعادة تشغيله لاحقاً ابعت:\n/resume_ai ${ctx.senderId}`
      );
    }

    return { ok: true, escalated: true };
  }

  return { ok: false, error: `Unknown tool: ${name}` };
}
