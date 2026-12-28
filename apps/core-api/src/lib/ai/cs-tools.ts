import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";
import type { ChannelType } from "@/lib/meta";
import { sendTelegramMessage } from "@/lib/telegram";

export interface ToolContext {
  channel: ChannelType;
  senderId: string;
  customerName?: string;
  evalMode?: boolean;
}

export const CS_GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "search_products",
        description:
          "البحث في منتجات Ace Gear Store الحقيقية (مضارب بادل، مضارب تنس، أحذية ملاعب) لمعرفة الأسعار والمقاسات والمخزون المتاح. استخدمها دائماً قبل ذكر أي سعر أو توفر.",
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
          "إنشاء طلب شراء حقيقي وحجز القطعة من المخزون. لا تستدعِ هذه الأداة إلا بعد أخذ موافقة العميل وجمع الاسم ورقم الموبايل والمحافظة والعنوان وطريقة الدفع (instapay أو cod).",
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
          "تحويل المحادثة فوراً لإنسان وإيقاف الرد التلقائي عند وجود شكوى، طلب استرجاع، طلب شراء جملة، مشكلة دفع، أو سؤال غير متوفر في بيانات المتجر.",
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

export async function executeCsTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<Record<string, unknown>> {
  const db = getSupabaseAdmin();
  if (!db) return { ok: false, error: "Database unavailable" };

  if (name === "search_products") {
    const q = String(args.query || "").trim();
    const { data, error } = await db.from("v_ops_inventory").select("*").limit(40);
    if (error) return { ok: false, error: error.message };

    const all = (data || []) as Array<{
      product_id: number;
      variant_id: number | null;
      title_ar: string;
      sku: string;
      label: string;
      price_minor: number;
      available: number;
    }>;

    const terms = q.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    let filtered = all;
    if (terms.length > 0) {
      const hits = all.filter((item) => {
        const hay = `${item.title_ar} ${item.sku} ${item.label}`.toLowerCase();
        return terms.some((t) => hay.includes(t));
      });
      if (hits.length > 0) filtered = hits;
    }

    return {
      ok: true,
      count: filtered.length,
      items: filtered.slice(0, 12).map((i) => ({
        product_id: i.product_id,
        variant_id: i.variant_id,
        title: i.title_ar,
        variant_label: i.label,
        sku: i.sku,
        price_egp: formatEgpFromMinor(i.price_minor),
        available_qty: i.available,
        in_stock: i.available > 0,
      })),
    };
  }

  if (name === "create_order") {
    const paymentMethod = String(args.payment_method || "cod").toLowerCase();

    if (ctx.evalMode) {
      return {
        ok: true,
        dry_run: true,
        order_id: 99999,
        payment_method: paymentMethod === "instapay" ? "instapay" : "cod",
        exact_total_to_pay_egp: paymentMethod === "instapay" ? "11,499.87" : "11,500.00",
        instapay_ipa: paymentMethod === "instapay" ? (process.env.INSTAPAY_IPA || "acegear@instapay") : null,
        reservation_note: "محاكاة اختبار فقط — لم يتم خصم مخزون فعلي.",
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
      p_payment_method: paymentMethod === "instapay" ? "instapay" : "cod",
    });

    if (error) return { ok: false, error: error.message };

    const ipa = process.env.INSTAPAY_IPA || "yourbrand@instapay";
    return {
      ok: true,
      order_id: data.order_id,
      payment_method: data.payment_method,
      subtotal_egp: formatEgpFromMinor(data.subtotal_minor),
      shipping_egp: formatEgpFromMinor(data.shipping_fee_minor),
      instapay_unique_discount_egp: formatEgpFromMinor(data.discount_minor),
      exact_total_to_pay_egp: formatEgpFromMinor(data.total_minor),
      instapay_ipa: data.payment_method === "instapay" ? ipa : null,
      reservation_note:
        data.payment_method === "instapay"
          ? "القطعة محجوزة لمدة 60 دقيقة. يجب تحويل المبلغ بالقرش بالظبط لتأكيد الطلب والشحن أوتوماتيك."
          : "تم تأكيد حجز القطعة للدفع عند الاستلام.",
    };
  }

  if (name === "track_order") {
    const orderId = args.order_id ? Number(args.order_id) : null;
    const phone = String(args.customer_phone || "").trim();

    let query = db
      .from("v_ops_recent_orders")
      .select("id, customer_name, order_status, fulfillment_status, payment_method, payment_status, expected_amount_minor, created_at")
      .limit(3);

    if (orderId && Number.isFinite(orderId)) {
      query = query.eq("id", orderId);
    } else if (phone) {
      query = query.ilike("customer_phone", `%${phone.slice(-10)}%`);
    } else {
      return { ok: false, error: "يرجى طلب رقم الطلب أو رقم الموبايل من العميل أولاً." };
    }

    const { data: orders, error } = await query;
    if (error) return { ok: false, error: error.message };
    if (!orders || orders.length === 0) {
      return { ok: true, found: false, message: "لم يتم العثور على طلب بهذه البيانات." };
    }

    const ids = orders.map((o) => o.id);
    const { data: shipments } = await db
      .from("shipments")
      .select("order_id, provider, tracking_number, status")
      .in("order_id", ids);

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

    await db.from("ops_chat_sessions").upsert({
      channel: ctx.channel,
      sender_id: ctx.senderId,
      customer_name: ctx.customerName || "",
      human_takeover: true,
      escalation_reason: reason,
      updated_at: new Date().toISOString(),
    });

    const adminChatId = process.env.ADMIN_CHAT_ID;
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