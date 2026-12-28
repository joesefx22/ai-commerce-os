import fs from "node:fs";
import path from "node:path";

// 1) تأكيد توافق متغيرات البيئة في meta-publisher و cron و ops
const mpPath = "apps/core-api/src/lib/social/meta-publisher.ts";
let mp = fs.readFileSync(mpPath, "utf8");
if (!mp.includes("META_ACCESS_TOKEN")) {
  mp = mp.replace(
    'pageAccessToken: (process.env.META_PAGE_ACCESS_TOKEN || "").trim(),',
    'pageAccessToken: (process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || "").trim(),'
  );
  fs.writeFileSync(mpPath, mp, "utf8");
  console.log("PATCHED: meta-publisher.ts");
}

for (const p of [
  "apps/core-api/src/app/api/ops/status/route.ts",
  "apps/core-api/src/app/api/cron/publish-social/route.ts",
]) {
  let txt = fs.readFileSync(p, "utf8");
  if (!txt.includes("process.env.ADMIN_CHAT_ID")) {
    txt = txt.replace(
      "process.env.TELEGRAM_ADMIN_CHAT_ID || process.env.TELEGRAM_CHAT_ID",
      "process.env.ADMIN_CHAT_ID || process.env.TELEGRAM_ADMIN_CHAT_ID || process.env.TELEGRAM_CHAT_ID"
    );
    fs.writeFileSync(p, txt, "utf8");
    console.log(`PATCHED: ${p}`);
  }
}

// 2) توصيل telegram/route.ts بشكل مضمون وبترميز UTF-8 سليم
const tgPath = "apps/core-api/src/app/api/webhooks/telegram/route.ts";
let tg = fs.readFileSync(tgPath, "utf8");

if (!tg.includes("handleOpsAndSocialTelegramUpdate")) {
  const importLine = 'import { after, NextRequest, NextResponse } from "next/server";';
  if (!tg.includes(importLine)) {
    throw new Error("Could not find NextRequest import line in telegram/route.ts");
  }
  tg = tg.replace(
    importLine,
    `${importLine}\nimport { handleOpsAndSocialTelegramUpdate, shouldHandleOpsOrSocialUpdate } from "@/lib/social/telegram-ops-handler";`
  );

  const adminLine = 'const adminId = String(process.env.ADMIN_CHAT_ID || "");';
  if (!tg.includes(adminLine)) {
    throw new Error("Could not find adminId line in telegram/route.ts");
  }
  const hookBlock = [
    adminLine,
    "",
    "  if (shouldHandleOpsOrSocialUpdate(update, adminId)) {",
    '    const cid = String(update.message?.chat?.id || update.callback_query?.message?.chat?.id || "");',
    "    if (cid && update.message) await sendTypingIndicator(cid);",
    "    after(async () => {",
    "      await handleOpsAndSocialTelegramUpdate(update);",
    "    });",
    "    return NextResponse.json({ ok: true });",
    "  }",
  ].join("\n");

  tg = tg.replace(adminLine, hookBlock);
  console.log("PATCHED: wired handleOpsAndSocialTelegramUpdate into telegram/route.ts");
} else {
  console.log("OK: telegram/route.ts already wired");
}

// 3) إضافة الأوامر الجديدة لقائمة /start داخل البوت
const startAnchor = "/check | /sites | /db | /status";
if (tg.includes(startAnchor) && !tg.includes("/carousel")) {
  tg = tg.replace(
    startAnchor,
    `${startAnchor} | /models\n\nأوامر السوشيال ميديا والاستوديو:\n• /carousel موضوع — تصميم كاروسيل 5 سلايدات بالذكاء الاصطناعي\n• /card العنوان | السعر | الشارة — بوست صورة بهوية البراند\n• /post نص (أو ابعت صورة/فيديو مباشرة) — رفع على Cloudinary وجدولة\n• /social_queue — طابور البوستات وتحليل الكومنتات\n• /make_reel — تشغيل رندر استوديو الفيديو V3.5`
  );
  console.log("PATCHED: updated /start command list");
}

fs.writeFileSync(tgPath, tg, "utf8");

// تحقق حتمي إن التوصيل موجود فعلاً في الملف
const verify = fs.readFileSync(tgPath, "utf8");
if (!verify.includes("shouldHandleOpsOrSocialUpdate(update, adminId)")) {
  throw new Error("Verification failed: hook not found in telegram/route.ts!");
}
console.log("VERIFIED: telegram/route.ts contains the live hook.");

// 4) تسجيل قائمة الأوامر الرسمية في زر / بتاع تليجرام (لو التوكن موجود في .env)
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
    { command: "status", description: "السيرفرات ومساحة Supabase وCloudinary وGitHub" },
    { command: "models", description: "رادار مزودي وموديلات الـ AI لايف" },
    { command: "carousel", description: "تصميم كاروسيل 5 سلايدات بالذكاء الاصطناعي" },
    { command: "card", description: "تصميم بوست صورة بهوية البراند" },
    { command: "post", description: "تجهيز بوست سوشيال ورفع الميديا" },
    { command: "social_queue", description: "طابور البوستات المجدولة وتحليل الكومنتات" },
    { command: "make_reel", description: "تشغيل استوديو الفيديو السحابي V3.5" },
    { command: "campaign", description: "حزمة حملة وسكريبت ريلز لمنتج" },
    { command: "spy", description: "تحليل موقع منافس" },
    { command: "stock", description: "جرد المخزون الحقيقي" },
    { command: "orders", description: "أحدث الطلبات" },
    { command: "report", description: "التقرير المالي وتقييم المخزون" },
    { command: "usage", description: "استهلاك الموديلات اليومي" },
    { command: "test_models", description: "فحص سرعة استجابة الموديلات" },
    { command: "sim_customer", description: "محاكاة عميل لتجربة الردود" },
    { command: "daily_now", description: "التقرير اليومي الشامل الآن" },
    { command: "check", description: "فحص عميق لكل المواقع" },
  ];
  const res = await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commands }),
  });
  const body = await res.json();
  console.log("Telegram setMyCommands:", body.ok ? "OK (18 commands registered)" : JSON.stringify(body));
} else {
  console.log("SKIP setMyCommands: TELEGRAM_BOT_TOKEN not in local .env");
}