const apiBase = () => `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;

export function approvalKeyboard(taskId: string) {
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

function cleanText(text: string): string {
  return text.replace(/\*\*/g, "").replace(/`/g, "").slice(0, 4000);
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  replyMarkup?: Record<string, unknown>
) {
  const res = await fetch(`${apiBase()}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: cleanText(text),
      reply_markup: replyMarkup,
    }),
  });
  if (!res.ok) {
    console.error("Telegram sendMessage failed:", await res.text());
  }
}

export async function answerCallbackQuery(callbackQueryId: string, text?: string) {
  await fetch(`${apiBase()}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
  });
}

export async function downloadTelegramFile(fileId: string): Promise<ArrayBuffer> {
  const metaRes = await fetch(`${apiBase()}/getFile?file_id=${fileId}`);
  const meta = await metaRes.json();
  const filePath = meta?.result?.file_path;
  if (!filePath) throw new Error("Could not resolve Telegram file path");

  const fileRes = await fetch(
    `https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${filePath}`
  );
  return fileRes.arrayBuffer();
}
