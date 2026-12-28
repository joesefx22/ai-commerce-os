import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";
import { checkAllSites } from "@/lib/sites";

export async function buildDailyDigestMessage(): Promise<string> {
  const db = getSupabaseAdmin();
  const siteResults = await checkAllSites();

  const sitesSummary = siteResults
    .map((s) => {
      const icon = !s.ok ? "🚨" : s.slow ? "⚠️" : "✅";
      return `${icon} ${s.site.name}: ${s.ok ? `${s.latencyMs}ms (${s.vercelCache})` : s.error}`;
    })
    .join("\n");

  if (!db) {
    return `🌙 التقرير الليلي السريع\n\n🌐 حالة المواقع:\n${sitesSummary}\n\n⚠️ قاعدة البيانات غير متصلة.`;
  }

  const [dashRes, lowRes, pendingApprovalsRes] = await Promise.all([
    db.from("v_ops_dashboard").select("*").single(),
    db.from("v_ops_inventory").select("title_ar, label, available").eq("is_low_stock", true).limit(6),
    db.from("ops_pending_approvals").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);

  if (dashRes.error) {
    return `🌙 التقرير الليلي\n\n🌐 حالة المواقع:\n${sitesSummary}\n\n❌ خطأ قراءة التقرير المالي: ${dashRes.error.message}`;
  }

  const d = dashRes.data;
  const lowItems = (lowRes.data || []) as Array<{ title_ar: string; label: string; available: number }>;
  const lowText =
    lowItems.length > 0
      ? lowItems.map((i) => `• ${i.title_ar} (${i.label}): متاح ${i.available}`).join("\n")
      : "• لا توجد نواقص حرجة ✅";

  const todayStr = new Intl.DateTimeFormat("ar-EG", {
    timeZone: "Africa/Cairo",
    dateStyle: "medium",
  }).format(new Date());

  return `🌙 التقرير الليلي التلقائي — Ace Gear Store (${todayStr})

💰 ملخص آخر 30 يوم:
• الطلبات: ${d.orders_30d} | الإيراد المحصّل: ${formatEgpFromMinor(d.net_revenue_30d_minor)} ج.م
• المصروفات المسجلة: ${formatEgpFromMinor(d.expenses_30d_minor)} ج.م

🚨 مهام بانتظارك:
• طلبات تحتاج تأكيد: ${d.pending_orders} (InstaPay معلق: ${d.pending_instapay_orders})
• موافقات معلقة على 7oksha: ${pendingApprovalsRes.count ?? 0}
• طلبات بيع مستعمل (C2B): ${d.pending_sell_requests} | مرتجعات: ${d.pending_returns}

📦 تنبيهات المخزون:
${lowText}

🌐 صحة المواقع الآن:
${sitesSummary}`;
}