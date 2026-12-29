import fs from "node:fs";

const p = "apps/core-api/src/lib/social/telegram-ops-handler.ts";
let txt = fs.readFileSync(p, "utf8");

if (!txt.includes("fetchSlideBufferWithFallback")) {
  const helperAnchor = "async function sendText(";
  const helpers = `async function fetchSlideBufferWithFallback(url: string): Promise<{ buffer: Buffer; finalUrl: string }> {
  const tryFetch = async (u: string) => {
    const res = await fetch(u, { signal: AbortSignal.timeout(18000) });
    if (!res.ok) {
      const cldErr = res.headers.get("x-cld-error") || res.statusText;
      throw new Error(\`Cloudinary HTTP \${res.status}: \${cldErr}\`);
    }
    return Buffer.from(await res.arrayBuffer());
  };

  try {
    return { buffer: await tryFetch(url), finalUrl: url };
  } catch {
    // Fallback تلقائي لـ Arial لو خط Cairo-Bold رجّع أي خطأ على Cloudinary
    const arialUrl = url.replace(/Cairo-Bold\\.ttf/g, "Arial");
    if (arialUrl !== url) {
      return { buffer: await tryFetch(arialUrl), finalUrl: arialUrl };
    }
    throw new Error(\`Failed fetching rendered slide: \${url.slice(0, 80)}\`);
  }
}

async function sendMediaGroupBuffers(
  chatId: string | number,
  slides: Array<{ buffer: Buffer; caption?: string }>
): Promise<{ ok: boolean; description?: string }> {
  const { token } = getTgEnv();
  if (!token) return { ok: false, description: "Missing TELEGRAM_BOT_TOKEN" };

  const form = new FormData();
  form.append("chat_id", String(chatId));
  const mediaMeta = slides.map((s, idx) => ({
    type: "photo",
    media: \`attach://slide\${idx}\`,
    ...(s.caption ? { caption: s.caption.slice(0, 1000) } : {}),
  }));
  form.append("media", JSON.stringify(mediaMeta));

  slides.forEach((s, idx) => {
    form.append(\`slide\${idx}\`, new Blob([new Uint8Array(s.buffer)], { type: "image/jpeg" }), \`slide_\${idx + 1}.jpg\`);
  });

  try {
    const res = await fetch(\`https://api.telegram.org/bot\${token}/sendMediaGroup\`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    return { ok: Boolean(res.ok && data.ok !== false), description: data.description || (!res.ok ? \`HTTP \${res.status}\` : undefined) };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

async function sendPhotoBuffer(
  chatId: string | number,
  buffer: Buffer,
  caption: string,
  replyMarkup?: Record<string, unknown>
): Promise<{ ok: boolean; description?: string }> {
  const { token } = getTgEnv();
  if (!token) return { ok: false, description: "Missing TELEGRAM_BOT_TOKEN" };

  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("photo", new Blob([new Uint8Array(buffer)], { type: "image/jpeg" }), "card.jpg");
  form.append("caption", caption.slice(0, 1000));
  if (replyMarkup) form.append("reply_markup", JSON.stringify(replyMarkup));

  try {
    const res = await fetch(\`https://api.telegram.org/bot\${token}/sendPhoto\`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(25000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    return { ok: Boolean(res.ok && data.ok !== false), description: data.description || (!res.ok ? \`HTTP \${res.status}\` : undefined) };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

`;

  if (!txt.includes(helperAnchor)) throw new Error("sendText anchor not found");
  txt = txt.replace(helperAnchor, helpers + helperAnchor);

  // استبدال إرسال ألبوم الكاروسيل بإرسال الـ Buffers مباشرة
  const oldCarouselSend = `      const mg = await tgCall("sendMediaGroup", {
        chat_id: chatId,
        media: cards.map((c, idx) => ({
          type: "photo",
          media: c.imageUrl,
          ...(idx === 0 ? { caption: \`📚 كاروسيل (\${cards.length} سلايدات) — \${plan.title}\` } : {}),
        })),
      });`;

  const newCarouselSend = `      const renderedSlides = await Promise.all(
        cards.map(async (c, idx) => {
          const fetched = await fetchSlideBufferWithFallback(c.imageUrl);
          return {
            buffer: fetched.buffer,
            caption: idx === 0 ? \`📚 كاروسيل (\${cards.length} سلايدات) — \${plan.title}\` : undefined,
          };
        })
      );
      const mg = await sendMediaGroupBuffers(chatId, renderedSlides);`;

  if (!txt.includes(oldCarouselSend)) throw new Error("Carousel sendMediaGroup block not found");
  txt = txt.replace(oldCarouselSend, newCarouselSend);

  // استبدال إرسال صورة /card بإرسال الـ Buffer مباشرة
  const oldCardSend = `      const photoRes = await tgCall("sendPhoto", {
        chat_id: chatId,
        photo: card.imageUrl,
        caption: \`🎨 جاهز للموافقة (\${smart.provider})\\n\\n\${draft.caption}\\n\\n\${draft.hashtags.join(" ")}\`.slice(0, 1000),
        reply_markup: socialApprovalKeyboard(draft.id),
      });`;

  const newCardSend = `      const fetchedCard = await fetchSlideBufferWithFallback(card.imageUrl);
      const photoRes = await sendPhotoBuffer(
        chatId,
        fetchedCard.buffer,
        \`🎨 جاهز للموافقة (\${smart.provider})\\n\\n\${draft.caption}\\n\\n\${draft.hashtags.join(" ")}\`,
        socialApprovalKeyboard(draft.id)
      );`;

  if (!txt.includes(oldCardSend)) throw new Error("Card sendPhoto block not found");
  txt = txt.replace(oldCardSend, newCardSend);

  fs.writeFileSync(p, txt, "utf8");
  console.log("PATCHED: telegram-ops-handler.ts -> multipart binary uploads (zero WEBPAGE_CURL_FAILED)");
} else {
  console.log("OK: telegram-ops-handler.ts already patched");
}