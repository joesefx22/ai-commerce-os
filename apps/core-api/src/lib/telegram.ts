export interface TelegramApiResult<T = unknown> {
  ok: boolean;
  description?: string;
  result?: T;
}

function getBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

export function getAdminChatId(): string {
  return (
    process.env.ADMIN_CHAT_ID ||
    process.env.TELEGRAM_ADMIN_CHAT_ID ||
    process.env.TELEGRAM_CHAT_ID ||
    ""
  ).trim();
}

export function approvalKeyboard(taskId: string): Record<string, unknown> {
  return {
    inline_keyboard: [
      [
        { text: "✅ اعتمد ونفّذ", callback_data: `approve:${taskId}` },
        { text: "✏️ تعديل", callback_data: `edit:${taskId}` },
        { text: "❌ إلغاء", callback_data: `cancel:${taskId}` },
      ],
    ],
  };
}

function sanitizeTelegramText(text: string): string {
  return text.replace(/\*\*/g, "").replace(/`/g, "").trim();
}

export function chunkTelegramText(text: string, maxLen = 4000): string[] {
  const clean = sanitizeTelegramText(text);
  if (!clean) return [""];
  if (clean.length <= maxLen) return [clean];

  const chunks: string[] = [];
  let remaining = clean;

  while (remaining.length > maxLen) {
    let splitIdx = remaining.lastIndexOf("\n\n", maxLen);
    if (splitIdx < Math.floor(maxLen * 0.5)) {
      splitIdx = remaining.lastIndexOf("\n", maxLen);
    }
    if (splitIdx < Math.floor(maxLen * 0.5)) {
      splitIdx = remaining.lastIndexOf(" ", maxLen);
    }
    if (splitIdx <= 0) {
      splitIdx = maxLen;
    }

    chunks.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }

  return chunks;
}

async function telegramJsonCall<T = unknown>(
  method: string,
  payload: Record<string, unknown>,
  timeoutMs = 20000
): Promise<TelegramApiResult<T>> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: "Missing TELEGRAM_BOT_TOKEN" };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: T;
    };

    const ok = Boolean(res.ok && data.ok !== false);
    if (!ok) {
      console.error(`Telegram ${method} failed:`, data.description || `HTTP ${res.status}`);
    }

    return {
      ok,
      description: data.description || (!res.ok ? `HTTP ${res.status}` : undefined),
      result: data.result,
    };
  } catch (err) {
    const description = err instanceof Error ? err.message : String(err);
    console.error(`Telegram ${method} error:`, description);
    return { ok: false, description };
  }
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  replyMarkup?: Record<string, unknown>
): Promise<TelegramApiResult> {
  const chunks = chunkTelegramText(text, 4000);
  let lastResult: TelegramApiResult = { ok: true };

  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text: chunks[i],
    };
    if (isLast && replyMarkup) {
      payload.reply_markup = replyMarkup;
    }
    lastResult = await telegramJsonCall("sendMessage", payload, 20000);
    if (!lastResult.ok) return lastResult;
  }

  return lastResult;
}

export async function sendAdminTelegramMessage(
  text: string,
  replyMarkup?: Record<string, unknown>
): Promise<TelegramApiResult> {
  const adminChatId = getAdminChatId();
  if (!adminChatId) {
    return { ok: false, description: "Missing ADMIN_CHAT_ID" };
  }
  return sendTelegramMessage(adminChatId, text, replyMarkup);
}

export async function sendChatAction(
  chatId: string | number,
  action: "typing" | "upload_photo" | "upload_video" = "typing"
): Promise<TelegramApiResult> {
  return telegramJsonCall("sendChatAction", { chat_id: chatId, action }, 8000);
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<TelegramApiResult> {
  return telegramJsonCall(
    "answerCallbackQuery",
    {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    },
    10000
  );
}

export async function sendPhotoBuffer(
  chatId: string | number,
  buffer: Buffer,
  caption: string,
  replyMarkup?: Record<string, unknown>,
  filename = "card.jpg"
): Promise<TelegramApiResult> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: "Missing TELEGRAM_BOT_TOKEN" };
  }

  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("photo", new Blob([new Uint8Array(buffer)], { type: "image/jpeg" }), filename);
  form.append("caption", sanitizeTelegramText(caption).slice(0, 1000));
  if (replyMarkup) {
    form.append("reply_markup", JSON.stringify(replyMarkup));
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(25000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: unknown;
    };
    return {
      ok: Boolean(res.ok && data.ok !== false),
      description: data.description || (!res.ok ? `HTTP ${res.status}` : undefined),
      result: data.result,
    };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

export async function sendMediaGroupBuffers(
  chatId: string | number,
  slides: Array<{ buffer: Buffer; caption?: string }>
): Promise<TelegramApiResult> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: "Missing TELEGRAM_BOT_TOKEN" };
  }

  const form = new FormData();
  form.append("chat_id", String(chatId));

  const mediaMeta = slides.map((s, idx) => ({
    type: "photo",
    media: `attach://slide${idx}`,
    ...(s.caption ? { caption: sanitizeTelegramText(s.caption).slice(0, 1000) } : {}),
  }));
  form.append("media", JSON.stringify(mediaMeta));

  slides.forEach((s, idx) => {
    form.append(
      `slide${idx}`,
      new Blob([new Uint8Array(s.buffer)], { type: "image/jpeg" }),
      `slide_${idx + 1}.jpg`
    );
  });

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMediaGroup`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: unknown;
    };
    return {
      ok: Boolean(res.ok && data.ok !== false),
      description: data.description || (!res.ok ? `HTTP ${res.status}` : undefined),
      result: data.result,
    };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

export async function downloadTelegramFileWithMeta(
  fileId: string
): Promise<{ buffer: Buffer; filename: string }> {
  const token = getBotToken();
  if (!token) {
    throw new Error("Missing TELEGRAM_BOT_TOKEN");
  }

  const metaRes = await fetch(
    `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
    { signal: AbortSignal.timeout(15000) }
  );
  if (!metaRes.ok) {
    throw new Error(`Telegram getFile HTTP ${metaRes.status}`);
  }

  const meta = (await metaRes.json()) as { ok?: boolean; result?: { file_path?: string } };
  const filePath = meta.result?.file_path;
  if (!filePath) {
    throw new Error("Could not resolve Telegram file path");
  }

  const fileRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`, {
    signal: AbortSignal.timeout(25000),
  });
  if (!fileRes.ok) {
    throw new Error(`Failed downloading Telegram file (HTTP ${fileRes.status})`);
  }

  const arr = await fileRes.arrayBuffer();
  const filename = filePath.split("/").pop() || "telegram-media.bin";
  return { buffer: Buffer.from(arr), filename };
}

export async function downloadTelegramFile(fileId: string): Promise<ArrayBuffer> {
  const { buffer } = await downloadTelegramFileWithMeta(fileId);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}
