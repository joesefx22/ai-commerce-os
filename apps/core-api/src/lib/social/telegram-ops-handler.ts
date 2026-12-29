import { getActiveBrand } from "@/lib/brands/context";
import { getAdminChatId, sendTelegramMessage } from "@/lib/telegram";
import { handleMetaCommand } from "./commands/meta-commands";
import { handleBrandCallback, handleOpsCommand } from "./commands/ops-commands";
import { handleSocialCallback, handleSocialCommand } from "./commands/social-commands";
import type { TelegramUpdateLike } from "./commands/types";

export type { TelegramUpdateLike } from "./commands/types";

const OPS_OR_SOCIAL_COMMAND_REGEX =
  /^\/(brand|status|models|skills|post|card|carousel|make_reel|social_queue|meta_check|insights|ads_spy|ad_budget|sim_comment|ideas)(\s|$)/i;

function normalizeCommandText(raw: string): string {
  return raw.trim().replace(/^(\/[a-z_]+)@\w+/i, "$1");
}

function isAuthorizedAdminChat(chatId: string, explicitAdminId?: string): boolean {
  const adminId = (explicitAdminId || getAdminChatId()).trim();
  if (!adminId) {
    // Fail closed whenever ADMIN_CHAT_ID is missing in production (and reject unknown senders).
    return process.env.NODE_ENV !== "production" && false;
  }
  return chatId === adminId;
}

export function shouldHandleOpsOrSocialUpdate(
  update: TelegramUpdateLike,
  explicitAdminId?: string
): boolean {
  if (update.callback_query) {
    const chatId = String(update.callback_query.message?.chat?.id || "").trim();
    if (!chatId || !isAuthorizedAdminChat(chatId, explicitAdminId)) return false;
    const cbData = String(update.callback_query.data || "");
    return cbData.startsWith("social:") || cbData.startsWith("brand:set:");
  }

  const msg = update.message;
  const chatId = String(msg?.chat?.id || "").trim();
  if (!msg || !chatId) return false;
  if (!isAuthorizedAdminChat(chatId, explicitAdminId)) return false;

  const text = normalizeCommandText(msg.text || msg.caption || "");
  if (OPS_OR_SOCIAL_COMMAND_REGEX.test(text)) return true;
  if (Boolean(msg.photo?.length || msg.video)) return true;

  return false;
}

export async function handleOpsAndSocialTelegramUpdate(
  update: TelegramUpdateLike,
  explicitAdminId?: string
): Promise<boolean> {
  try {
    if (update.callback_query) {
      const chatId = String(update.callback_query.message?.chat?.id || "").trim();
      if (!chatId || !isAuthorizedAdminChat(chatId, explicitAdminId)) return false;
      const cbData = String(update.callback_query.data || "");
      if (cbData.startsWith("brand:set:")) {
        return await handleBrandCallback(update.callback_query);
      }
      return await handleSocialCallback(update.callback_query);
    }

    const msg = update.message;
    const chatId = msg?.chat?.id;
    if (!msg || chatId === undefined || chatId === null) return false;
    if (!isAuthorizedAdminChat(String(chatId).trim(), explicitAdminId)) return false;

    const text = normalizeCommandText(msg.text || msg.caption || "");
    const activeBrand = await getActiveBrand(chatId);

    if (await handleOpsCommand(chatId, text, activeBrand)) return true;
    if (await handleMetaCommand(chatId, text, activeBrand.id)) return true;
    if (await handleSocialCommand(chatId, text, msg, activeBrand.id)) return true;

    return false;
  } catch (err) {
    const cid = update.message?.chat?.id || update.callback_query?.message?.chat?.id;
    if (cid !== undefined && cid !== null) {
      await sendTelegramMessage(
        cid,
        `⚠️ حصل خطأ في أمر الأتمتة/المراقبة:\n${err instanceof Error ? err.message : String(err)}`
      );
    }
    return true;
  }
}
