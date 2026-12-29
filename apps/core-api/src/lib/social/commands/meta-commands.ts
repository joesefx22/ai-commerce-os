import { getBrandConfig } from "@/lib/brands/registry";
import {
  buildAdBudgetPlan,
  checkMetaConnectionReport,
  fetchMetaInsightsReport,
  searchMetaAdLibraryReport,
} from "@/lib/social/meta-intelligence";
import { handleIncomingMetaComment } from "@/lib/social/meta-publisher";
import { sendTelegramMessage } from "@/lib/telegram";

export async function handleMetaCommand(
  chatId: string | number,
  text: string,
  clientId?: string
): Promise<boolean> {
  const brand = getBrandConfig(clientId);

  if (/^\/meta_check(\s|$)/i.test(text)) {
    const report = await checkMetaConnectionReport();
    await sendTelegramMessage(chatId, report);
    return true;
  }

  if (/^\/insights(\s|$)/i.test(text)) {
    await sendTelegramMessage(
      chatId,
      `📊 جاري سحب إحصائيات Facebook و Instagram لبراند ${brand.brandName}...`
    );
    const report = await fetchMetaInsightsReport(brand.id);
    await sendTelegramMessage(chatId, report);
    return true;
  }

  if (/^\/ads_spy(\s|$)/i.test(text)) {
    const kw = text.replace(/^\/ads_spy\s*/i, "").trim() || brand.defaultAdsSpyKeyword;
    await sendTelegramMessage(
      chatId,
      `🕵️ جاري فحص إعلانات المنافسين النشطة في مصر لصالح ${brand.brandName} لكلمة "${kw}"...`
    );
    const report = await searchMetaAdLibraryReport(kw, brand.id);
    await sendTelegramMessage(chatId, report);
    return true;
  }

  if (/^\/ad_budget(\s|$)/i.test(text)) {
    const parts = text.replace(/^\/ad_budget\s*/i, "").trim().split(/\s+/).map(Number);
    const report = buildAdBudgetPlan(parts[0], parts[1], Number.isFinite(parts[2]) ? parts[2] : 120);
    await sendTelegramMessage(chatId, report);
    return true;
  }

  if (/^\/sim_comment(\s|$)/i.test(text)) {
    const sample = text.replace(/^\/sim_comment\s*/i, "").trim();
    if (!sample) {
      await sendTelegramMessage(
        chatId,
        [
          `🧪 اختبر محرك كومنتات Meta لبراند ${brand.brandName} محلياً (بدون الحاجة لربط ميتا):`,
          `/sim_comment ${brand.commentAutomation.sampleSimComment}`,
          "أو جرّب شكوى أو سبام وشوف التصنيف والتسجيل والتنبيه.",
        ].join("\n")
      );
      return true;
    }

    const simId = `sim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const res = await handleIncomingMetaComment({
      clientId: brand.id,
      platform: "instagram",
      commentId: simId,
      authorName: "Sim Tester",
      commentText: sample,
    });
    await sendTelegramMessage(
      chatId,
      `🧪 نتيجة اختبار كومنت Meta — ${brand.brandName} (Dry Run — بدون إرسال لميتا):\n• البراند (client_id): ${brand.id}\n• النص: "${sample}"\n• التصنيف (Intent): ${res.intent}\n• الإجراء: ${res.action}\n• اتسجل في Supabase: social_comments (${simId})\n\n💡 عند ربط Meta لاحقاً هيشتغل الرد العام والـ DM الخاص ببراند ${brand.brandName} وإخفاء السبام تلقائياً.`
    );
    return true;
  }

  return false;
}
