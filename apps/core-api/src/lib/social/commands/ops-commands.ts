import { getSkillRouterSummary } from "@/lib/ai/skills/router";
import { setActiveBrand } from "@/lib/brands/context";
import {
  DEFAULT_CLIENT_ID,
  getBrandCloudinaryFont,
  getBrandConfig,
  listBrands,
  toBrandPromptContext,
  type BrandConfig,
} from "@/lib/brands/registry";
import {
  formatModelsRadarTelegram,
  formatSystemStatusTelegram,
  runFullSystemStatus,
  runModelsRadar,
} from "@/lib/ops/system-monitor";
import { answerCallbackQuery, sendTelegramMessage } from "@/lib/telegram";
import type { TelegramCallbackQueryLike } from "./types";

function buildBrandSwitcherKeyboard(activeClientId: string): Record<string, unknown> {
  const buttons = listBrands().map((b) => ({
    text: `${b.id === activeClientId ? "✅ " : ""}${b.emoji} ${b.brandName}`,
    callback_data: `brand:set:${b.id}`,
  }));

  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < buttons.length; i += 2) {
    rows.push(buttons.slice(i, i + 2));
  }

  return { inline_keyboard: rows };
}

function formatBrandStatusMessage(brand: BrandConfig, switched: boolean): string {
  const sourceLabel =
    brand.inventorySource === "supabase_ops"
      ? "كتالوج ومخزون Supabase الحي (v_ops_inventory)"
      : "ملف هوية البراند فقط (معزول تماماً عن مخزون وشات Ace Gear)";

  const title = switched
    ? `✅ تم التبديل للبراند النشط: ${brand.emoji} ${brand.brandName} (${brand.brandNameAr})`
    : `🏷️ البراند النشط حالياً: ${brand.emoji} ${brand.brandName} (${brand.brandNameAr})`;

  const availableIds = listBrands()
    .map((b) => `/brand ${b.id}`)
    .join("  |  ");

  return [
    title,
    `• المعرّف (client_id): ${brand.id}`,
    `• المجال: ${brand.domain}`,
    `• مصدر البيانات: ${sourceLabel}`,
    `• الهوية البصرية: #${brand.theme.primaryHex} | العلامة المائية: ${brand.theme.watermarkWord} | الخط: ${getBrandCloudinaryFont(brand)}`,
    `• مجلد Cloudinary: ${brand.cloudinaryFolder}/*`,
    `• كلمة رادار الإعلانات الافتراضية (/ads_spy): ${brand.defaultAdsSpyKeyword}`,
    "",
    `💡 للتبديل السريع اضغط زراً بالأسفل أو اكتب:\n${availableIds}`,
  ].join("\n");
}

async function triggerGithubStudioRender(
  brand: BrandConfig,
  archetype: string
): Promise<string> {
  const token = (process.env.GITHUB_TOKEN || "").trim();
  const repo = (process.env.GITHUB_REPO || "joesefx22/ai-commerce-os").trim();
  if (!token) {
    return "⚠️ أضف GITHUB_TOKEN في Vercel Environment Variables عشان /make_reel يشغّل GitHub Actions أوتوماتيك.";
  }

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/studio-v3-render.yml/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          project_dir: "studio/benchmarks/golden-01-cinematic",
          voice: "Orus",
          archetype,
          quality: "preview-540p",
        },
      }),
      signal: AbortSignal.timeout(15000),
    }
  );

  if (res.status === 204 || res.ok) {
    return `🎬 تم تشغيل استوديو الفيديو V3.5 لبراند ${brand.brandName} على GitHub Actions (ستايل: ${archetype} | Preview 540p)!\nأول ما يخلص هيبعتلك إشعار هنا فوراً.`;
  }
  return `❌ تعذّر تشغيل Workflow (${res.status}) — راجع صلاحية Actions:Write في GITHUB_TOKEN.`;
}

export async function handleBrandCallback(cb: TelegramCallbackQueryLike): Promise<boolean> {
  const data = String(cb.data || "");
  if (!data.startsWith("brand:set:")) return false;

  const targetClientId = data.slice("brand:set:".length).trim();
  const chatId = cb.message?.chat?.id;
  await answerCallbackQuery(cb.id, "جاري تبديل البراند...");

  if (chatId === undefined || chatId === null) return true;

  const result = await setActiveBrand(chatId, targetClientId);
  if (!result.ok || !result.brand) {
    await sendTelegramMessage(
      chatId,
      `❌ ${result.error || "تعذّر تبديل البراند."}`,
      buildBrandSwitcherKeyboard(DEFAULT_CLIENT_ID)
    );
    return true;
  }

  await sendTelegramMessage(
    chatId,
    formatBrandStatusMessage(result.brand, true),
    buildBrandSwitcherKeyboard(result.brand.id)
  );
  return true;
}

export async function handleOpsCommand(
  chatId: string | number,
  text: string,
  activeBrand: BrandConfig = getBrandConfig(DEFAULT_CLIENT_ID)
): Promise<boolean> {
  if (/^\/brand(\s|$)/i.test(text)) {
    const arg = text.replace(/^\/brand\s*/i, "").trim();
    if (!arg) {
      await sendTelegramMessage(
        chatId,
        formatBrandStatusMessage(activeBrand, false),
        buildBrandSwitcherKeyboard(activeBrand.id)
      );
      return true;
    }

    const switched = await setActiveBrand(chatId, arg);
    if (!switched.ok || !switched.brand) {
      await sendTelegramMessage(
        chatId,
        `❌ ${switched.error || "تعذّر تبديل البراند."}`,
        buildBrandSwitcherKeyboard(activeBrand.id)
      );
      return true;
    }

    await sendTelegramMessage(
      chatId,
      formatBrandStatusMessage(switched.brand, true),
      buildBrandSwitcherKeyboard(switched.brand.id)
    );
    return true;
  }

  if (/^\/status(\s|$)/i.test(text)) {
    const report = await runFullSystemStatus();
    await sendTelegramMessage(chatId, formatSystemStatusTelegram(report));
    return true;
  }

  if (/^\/models(\s|$)/i.test(text)) {
    const report = await runModelsRadar();
    await sendTelegramMessage(chatId, formatModelsRadarTelegram(report));
    return true;
  }

  if (/^\/skills(\s|$)/i.test(text)) {
    await sendTelegramMessage(chatId, getSkillRouterSummary(toBrandPromptContext(activeBrand)));
    return true;
  }

  if (/^\/make_reel(\s|$)/i.test(text)) {
    const arg = text.replace(/^\/make_reel\s*/i, "").trim().toLowerCase();
    const archetype = ["cinematic", "dynamic", "luxury"].includes(arg)
      ? arg
      : activeBrand.defaultReelArchetype;
    const out = await triggerGithubStudioRender(activeBrand, archetype);
    await sendTelegramMessage(chatId, out);
    return true;
  }

  return false;
}
