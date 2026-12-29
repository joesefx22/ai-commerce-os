import fs from "node:fs";
import path from "node:path";

// أ) توصيل استقبال كومنتات FB Page (feed) و Instagram (comments) داخل webhooks/meta/route.ts
{
  const metaRoutePath = "apps/core-api/src/app/api/webhooks/meta/route.ts";
  let txt = fs.readFileSync(metaRoutePath, "utf8");

  if (!txt.includes("extractIncomingComments")) {
    const nextImportOld = 'import { NextRequest, NextResponse } from "next/server";';
    if (!txt.includes(nextImportOld)) {
      throw new Error("Could not find NextRequest import in webhooks/meta/route.ts");
    }
    txt = txt.replace(
      nextImportOld,
      'import { after, NextRequest, NextResponse } from "next/server";\nimport { handleIncomingMetaComment } from "@/lib/social/meta-publisher";'
    );

    const extractFnAnchor = "function extractIncomingMessages(body: Record<string, unknown>): NormalizedIncoming[] {";
    if (!txt.includes(extractFnAnchor)) {
      throw new Error("Could not find extractIncomingMessages in webhooks/meta/route.ts");
    }

    const commentHelpers = `interface NormalizedComment {
  platform: "facebook" | "instagram";
  commentId: string;
  postId?: string;
  authorId?: string;
  authorName?: string;
  commentText: string;
}

function extractIncomingComments(body: Record<string, unknown>): NormalizedComment[] {
  const out: NormalizedComment[] = [];
  const obj = String(body.object || "");
  if (obj !== "page" && obj !== "instagram") return out;

  const entries = (Array.isArray(body.entry) ? body.entry : []) as Array<Record<string, unknown>>;
  for (const entry of entries) {
    const entryId = String(entry.id || "").trim();
    const changes = (Array.isArray(entry.changes) ? entry.changes : []) as Array<Record<string, unknown>>;

    for (const ch of changes) {
      const field = String(ch.field || "");
      const val = (ch.value || {}) as Record<string, unknown>;

      if (obj === "page" && field === "feed" && String(val.item || "") === "comment") {
        const verb = String(val.verb || "add");
        if (verb !== "add") continue;

        const commentId = String(val.comment_id || "").trim();
        const commentText = String(val.message || "").trim();
        const from = (val.from || {}) as Record<string, unknown>;
        const authorId = String(from.id || "").trim();
        const authorName = String(from.name || "").trim() || undefined;
        const postId = String(val.post_id || "").trim() || undefined;

        if (!commentId || !commentText) continue;
        if (authorId && entryId && authorId === entryId) continue;

        out.push({
          platform: "facebook",
          commentId,
          postId,
          authorId: authorId || undefined,
          authorName,
          commentText,
        });
      }

      if (obj === "instagram" && field === "comments") {
        const commentId = String(val.id || "").trim();
        const commentText = String(val.text || "").trim();
        const from = (val.from || {}) as Record<string, unknown>;
        const media = (val.media || {}) as Record<string, unknown>;
        const authorId = String(from.id || "").trim();
        const authorName = String(from.username || "").trim() || undefined;
        const postId = String(media.id || "").trim() || undefined;

        if (!commentId || !commentText) continue;
        if (authorId && entryId && authorId === entryId) continue;

        out.push({
          platform: "instagram",
          commentId,
          postId,
          authorId: authorId || undefined,
          authorName,
          commentText,
        });
      }
    }
  }

  return out;
}

`;
    txt = txt.replace(extractFnAnchor, commentHelpers + extractFnAnchor);

    const incomingCallAnchor = "const incoming = extractIncomingMessages(body);";
    if (!txt.includes(incomingCallAnchor)) {
      throw new Error("Could not find extractIncomingMessages call in webhooks/meta/route.ts");
    }

    const hookBlock = `const incoming = extractIncomingMessages(body);
  const comments = extractIncomingComments(body);

  if (comments.length > 0) {
    after(async () => {
      for (const c of comments) {
        try {
          await handleIncomingMetaComment({
            clientId: "ace-gear",
            platform: c.platform,
            commentId: c.commentId,
            postId: c.postId,
            authorId: c.authorId,
            authorName: c.authorName,
            commentText: c.commentText,
          });
        } catch (err) {
          console.error("Meta comment handler failed:", err);
        }
      }
    });
  }

  if (incoming.length === 0) {
    return NextResponse.json({ ok: true, processed: 0, commentsQueued: comments.length });
  }`;

    const oldEmptyBlock = `const incoming = extractIncomingMessages(body);
  if (incoming.length === 0) {
    return NextResponse.json({ ok: true, processed: 0 });
  }`;

    if (!txt.includes(oldEmptyBlock)) {
      throw new Error("Could not find empty incoming block in webhooks/meta/route.ts");
    }
    txt = txt.replace(oldEmptyBlock, hookBlock);

    const finalRetOld = "return NextResponse.json({ ok: true, processed: incoming.length, mode: csMode });";
    const finalRetNew = "return NextResponse.json({ ok: true, processed: incoming.length, commentsQueued: comments.length, mode: csMode });";
    if (txt.includes(finalRetOld)) {
      txt = txt.replace(finalRetOld, finalRetNew);
    }

    fs.writeFileSync(metaRoutePath, txt, "utf8");
    console.log("PATCHED: webhooks/meta/route.ts -> FB & IG comments wired via after()");
  } else {
    console.log("OK: webhooks/meta/route.ts already wired for comments");
  }
}

// ب) حارس دائم لـ sim_ داخل meta-publisher.ts عشان اختبار الكومنتات ميضربش Graph API حتى بعد الربط
{
  const mpPath = "apps/core-api/src/lib/social/meta-publisher.ts";
  let txt = fs.readFileSync(mpPath, "utf8");
  const target = "const { pageAccessToken, pageId } = getMetaCredentials();";
  if (txt.includes(target) && !txt.includes("startsWith(\"sim_\")")) {
    txt = txt.replace(
      target,
      'const metaCreds = getMetaCredentials();\n  const pageAccessToken = input.commentId.startsWith("sim_") ? "" : metaCreds.pageAccessToken;\n  const pageId = metaCreds.pageId;'
    );
    fs.writeFileSync(mpPath, txt, "utf8");
    console.log("PATCHED: meta-publisher.ts -> permanent sim_ dry-run guard");
  } else {
    console.log("OK: meta-publisher.ts already guarded");
  }
}

// ج) توصيل أوامر /sim_comment و /ideas داخل telegram-ops-handler.ts
{
  const tgOpsPath = "apps/core-api/src/lib/social/telegram-ops-handler.ts";
  let txt = fs.readFileSync(tgOpsPath, "utf8");

  if (!txt.includes("generateContentIdeasFromRealData")) {
    txt = txt.replace(
      'import { buildBrandedCarouselUrls, buildBrandedSocialCardUrl } from "./card-generator";',
      'import { buildBrandedCarouselUrls, buildBrandedSocialCardUrl } from "./card-generator";\nimport { generateContentIdeasFromRealData } from "./content-ideas";'
    );
  }

  if (!txt.includes("handleIncomingMetaComment")) {
    txt = txt.replace(
      "publishSocialPost,",
      "handleIncomingMetaComment,\n  publishSocialPost,"
    );
  }

  // إضافة sim_comment و ideas لريجيكس الأوامر
  const rxMatch = txt.match(/if \(\/\^\\\/\(([^)]+)\)\(\\s\|\$\)\/i\.test\(text\)\) return true;/);
  if (!rxMatch) throw new Error("Could not find command regex in telegram-ops-handler.ts");
  const existingCmds = rxMatch[1].split("|");
  for (const extra of ["sim_comment", "ideas"]) {
    if (!existingCmds.includes(extra)) existingCmds.push(extra);
  }
  txt = txt.replace(rxMatch[0], `if (/^\\/(${existingCmds.join("|")})(\\s|$)/i.test(text)) return true;`);

  if (!txt.includes("/sim_comment")) {
    const anchor = 'if (/^\\/make_reel(\\s|$)/i.test(text)) {';
    if (!txt.includes(anchor)) throw new Error("Could not find make_reel anchor in telegram-ops-handler.ts");

    const newHandlers = `if (/^\\/ideas(\\s|$)/i.test(text)) {
      await sendText(chatId, "💡 جاري تحليل المخزون الحقيقي وأسئلة العملاء لتوليد 3 أفكار محتوى...");
      const report = await generateContentIdeasFromRealData("ace-gear");
      await sendText(chatId, report);
      return true;
    }

    if (/^\\/sim_comment(\\s|$)/i.test(text)) {
      const sample = text.replace(/^\\/sim_comment\\s*/i, "").trim();
      if (!sample) {
        await sendText(
          chatId,
          "🧪 اختبر محرك كومنتات Meta محلياً (بدون الحاجة لربط ميتا):\n/sim_comment بكام مضرب بابولات Technical Viper؟\nأو جرّب شكوى أو سبام وشوف التصنيف والتسجيل والتنبيه."
        );
        return true;
      }
      const simId = \`sim_\${Date.now()}_\${Math.random().toString(36).slice(2, 6)}\`;
      const res = await handleIncomingMetaComment({
        clientId: "ace-gear",
        platform: "instagram",
        commentId: simId,
        authorName: "Sim Tester",
        commentText: sample,
      });
      await sendText(
        chatId,
        \`🧪 نتيجة اختبار كومنت Meta (Dry Run — بدون إرسال لـ Meta):\\n• النص: "\${sample}"\\n• التصنيف (Intent): \${res.intent}\\n• الإجراء: \${res.action}\\n• اتسجل في Supabase: social_comments (\${simId})\\n\\n💡 عند ربط Meta لاحقاً هيشتغل الرد العام والـ DM وإخفاء السبام تلقائياً.\`
      );
      return true;
    }

    `;
    txt = txt.replace(anchor, newHandlers + anchor);
    console.log("PATCHED: telegram-ops-handler.ts -> added /ideas and /sim_comment");
  } else {
    console.log("OK: telegram-ops-handler.ts already contains /sim_comment");
  }

  fs.writeFileSync(tgOpsPath, txt, "utf8");
}

// د) تحديث قائمة أوامر تليجرام الرسمية بإضافة /ideas و /sim_comment
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    const k = t.slice(0, i).trim();
    const v = t.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

const botToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
if (botToken) {
  const commands = [
    { command: "start", description: "عرض كل أوامر غرفة العمليات" },
    { command: "status", description: "السيرفرات ومساحة Vercel/Supabase/Cloudinary/GitHub" },
    { command: "models", description: "رادار مزودي وموديلات الـ AI لايف" },
    { command: "ideas", description: "3 أفكار محتوى من المخزون وأسئلة العملاء" },
    { command: "carousel", description: "تصميم كاروسيل 5 سلايدات بالذكاء الاصطناعي" },
    { command: "card", description: "تصميم بوست صورة بهوية البراند" },
    { command: "post", description: "تجهيز بوست سوشيال ورفع الميديا" },
    { command: "social_queue", description: "طابور البوستات المجدولة وتحليل الكومنتات" },
    { command: "sim_comment", description: "اختبار تصنيف وردود كومنتات Meta محلياً" },
    { command: "make_reel", description: "تشغيل استوديو الفيديو السحابي V3.5" },
    { command: "meta_check", description: "فحص ربط صفحة فيسبوك وحساب إنستجرام" },
    { command: "insights", description: "تقرير وصول وتفاعل وأفضل وقت نشر من Meta" },
    { command: "ads_spy", description: "تحليل إعلانات المنافسين النشطة في مصر" },
    { command: "ad_budget", description: "حاسبة ميزانية الإعلانات والـ ROAS من هامش ربحك" },
    { command: "campaign", description: "حزمة حملة وسكريبت ريلز لمنتج" },
    { command: "spy", description: "تحليل موقع منافس" },
    { command: "stock", description: "جرد المخزون الحقيقي" },
    { command: "orders", description: "أحدث الطلبات" },
    { command: "report", description: "التقرير المالي وتقييم المخزون" },
    { command: "daily_now", description: "التقرير اليومي الشامل الآن" },
  ];
  const res = await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commands }),
  });
  const body = await res.json();
  console.log("Telegram setMyCommands:", body.ok ? "OK (20 commands)" : JSON.stringify(body));
}