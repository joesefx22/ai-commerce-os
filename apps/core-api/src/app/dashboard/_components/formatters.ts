export function formatEgp(minor: number | null | undefined): string {
  const value = Number(minor ?? 0) / 100;
  return `${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`;
}

export function formatCairoDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ar-EG", {
    timeZone: "Africa/Cairo",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function hexToRgbString(hex: string): string {
  const clean = hex.replace(/^#/, "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "0, 184, 255";
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

export const ORDER_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "pending_confirmation", label: "بانتظار التأكيد" },
  { value: "confirmed", label: "مؤكد" },
  { value: "delivered", label: "تم التسليم" },
  { value: "cancelled", label: "ملغي" },
  { value: "exception", label: "استثناء / مشكلة" },
];

export const FULFILLMENT_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "unfulfilled", label: "غير منفّذ" },
  { value: "preparing", label: "قيد التجهيز" },
  { value: "shipped", label: "مشحون" },
  { value: "delivered", label: "مُسلّم" },
  { value: "returned", label: "مرتجع" },
  { value: "cancelled", label: "ملغي" },
];

export const SELL_REQUEST_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "submitted", label: "تم التقديم" },
  { value: "under_review", label: "قيد المراجعة" },
  { value: "offer_sent", label: "تم إرسال عرض سعر" },
  { value: "accepted", label: "مقبول من العميل" },
  { value: "item_received", label: "وصلت القطعة للمخزن" },
  { value: "inspected", label: "تم الفحص الفني" },
  { value: "ownership_transferred", label: "تم نقل الملكية" },
  { value: "payout_pending", label: "بانتظار صرف المستحقات" },
  { value: "completed", label: "مكتمل" },
  { value: "rejected", label: "مرفوض" },
  { value: "cancelled", label: "ملغي" },
];

export const RETURN_REQUEST_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "requested", label: "طلب استرجاع جديد" },
  { value: "pending", label: "معلق" },
  { value: "under_review", label: "قيد المراجعة" },
  { value: "approved", label: "مقبول للاستلام" },
  { value: "item_received", label: "وصلت القطعة للمخزن" },
  { value: "inspected", label: "تم الفحص" },
  { value: "refunded", label: "تم رد المبلغ" },
  { value: "completed", label: "مكتمل" },
  { value: "rejected", label: "مرفوض" },
  { value: "cancelled", label: "ملغي" },
];

export function statusLabelAr(status: string): string {
  const map: Record<string, string> = {
    pending_confirmation: "بانتظار التأكيد",
    confirmed: "مؤكد",
    processing: "قيد التجهيز",
    preparing: "قيد التجهيز",
    packed: "مجهّز",
    ready_to_ship: "جاهز للشحن",
    shipped: "مشحون",
    delivered: "تم التسليم",
    completed: "مكتمل",
    cancelled: "ملغي",
    exception: "استثناء / مشكلة",
    refunded: "تم رد المبلغ",
    returned: "مرتجع",
    unfulfilled: "غير منفّذ",
    packing: "قيد التغليف",
    failed: "فشل",
    pending: "معلق",
    requested: "طلب جديد",
    submitted: "تم التقديم",
    paid: "مدفوع",
    draft: "مسودة",
    pending_approval: "بانتظار الموافقة",
    approved: "مقبول",
    offer_sent: "تم إرسال العرض",
    accepted: "مقبول من العميل",
    item_received: "وصلت للمخزن",
    ownership_transferred: "تم نقل الملكية",
    payout_pending: "بانتظار الصرف",
    scheduled: "مجدول",
    publishing: "جارٍ النشر",
    published: "منشور",
    under_review: "قيد المراجعة",
    quoted: "تم التسعير",
    inspected: "تم الفحص",
    received: "وصل المخزن",
    quarantined: "تحت الفحص",
    restocked: "أُعيد للمخزون",
    rejected: "مرفوض",
    replied: "تم الرد",
    escalated: "مصعّد لإنسان",
    hidden: "مخفي (سبام)",
    ignored: "متجاهل",
  };
  return map[status] || status;
}

export function statusTone(status: string): "ok" | "warn" | "danger" | "accent" {
  if (
    [
      "paid",
      "published",
      "delivered",
      "completed",
      "approved",
      "accepted",
      "ownership_transferred",
      "refunded",
      "replied",
      "restocked",
      "confirmed",
    ].includes(status)
  ) {
    return "ok";
  }
  if (
    ["failed", "cancelled", "exception", "rejected", "escalated", "returned", "hidden"].includes(
      status
    )
  ) {
    return "danger";
  }
  if (
    [
      "scheduled",
      "publishing",
      "preparing",
      "shipped",
      "processing",
      "offer_sent",
      "item_received",
      "quoted",
      "inspected",
    ].includes(status)
  ) {
    return "accent";
  }
  return "warn";
}

export const INTENT_META: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "accent" }> = {
  price_inquiry: { label: "سؤال سعر وتفاصيل", tone: "accent" },
  objection: { label: "اعتراض / تردد", tone: "warn" },
  complaint: { label: "شكوى عاجلة", tone: "danger" },
  product_question: { label: "سؤال مواصفات", tone: "accent" },
  praise: { label: "إشادة", tone: "ok" },
  spam: { label: "سبام", tone: "danger" },
  other: { label: "أخرى", tone: "warn" },
};

export const PILLAR_LABELS: Record<string, string> = {
  educational: "تعليمي",
  product_spotlight: "تسليط ضوء على منتج",
  offer_comparison: "عرض ومقارنة",
  social_proof: "إثبات ثقة",
  behind_the_scenes: "كواليس",
};

export const POST_TYPE_LABELS: Record<string, string> = {
  reel: "ريل",
  image: "كارت / صورة",
  carousel: "كاروسيل",
  story: "ستوري",
};
