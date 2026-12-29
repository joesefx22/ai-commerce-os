#!/usr/bin/env node
/**
 * sync-telegram-commands.mjs
 *
 * Registers the official, up-to-date `/` command menu for the 7oksha Telegram bot
 * via the Bot API `setMyCommands` method. This tool ONLY talks to Telegram — it never
 * patches or rewrites any source file.
 *
 * Usage:
 *   node studio/tools/sync-telegram-commands.mjs            # register commands
 *   node studio/tools/sync-telegram-commands.mjs --dry-run  # print the list only
 *
 * Reads TELEGRAM_BOT_TOKEN from the environment or from the local (gitignored) .env file.
 */
import fs from "node:fs";
import path from "node:path";

/** Keep this list in sync with apps/core-api/src/lib/social/commands/*.ts */
export const BOT_COMMANDS = [
  // Infrastructure & AI monitoring
  { command: "start", description: "عرض كل أوامر غرفة العمليات" },
  { command: "brand", description: "عرض وتبديل البراند النشط (Ace Gear / A&M Elixir)" },
  { command: "status", description: "السيرفرات ومساحة Supabase وCloudinary وGitHub" },
  { command: "models", description: "رادار مزودي وموديلات الـ AI لايف" },
  { command: "skills", description: "خريطة المهارات الذكية وميزانية التوكنز" },
  { command: "usage", description: "استهلاك الموديلات اليومي" },
  { command: "test_models", description: "فحص سرعة استجابة الموديلات" },
  { command: "test_gemini", description: "فحص موديلات Gemini المتاحة" },
  { command: "check", description: "فحص عميق لكل المواقع" },
  { command: "sites", description: "المواقع تحت المراقبة" },
  { command: "daily_now", description: "التقرير اليومي الشامل الآن" },

  // Social media & creative studio
  { command: "ideas", description: "3 أفكار محتوى من المخزون والكومنتات الحقيقية" },
  { command: "carousel", description: "تصميم كاروسيل 5 سلايدات بالذكاء الاصطناعي" },
  { command: "card", description: "تصميم بوست صورة بهوية البراند" },
  { command: "post", description: "تجهيز بوست سوشيال ورفع الميديا" },
  { command: "social_queue", description: "طابور البوستات المجدولة وتحليل الكومنتات" },
  { command: "make_reel", description: "تشغيل استوديو الفيديو السحابي V3.5" },

  // Meta intelligence & growth
  { command: "meta_check", description: "فحص ربط فيسبوك وإنستجرام" },
  { command: "insights", description: "إحصائيات أداء فيسبوك وإنستجرام" },
  { command: "ads_spy", description: "رادار إعلانات المنافسين في مصر" },
  { command: "ad_budget", description: "حاسبة ميزانية الإعلانات ونقطة التعادل" },
  { command: "sim_comment", description: "اختبار محرك الكومنتات بدون إرسال لميتا" },
  { command: "campaign", description: "حزمة حملة وسكريبت ريلز لمنتج" },
  { command: "spy", description: "تحليل موقع منافس" },

  // Store operations & customer service
  { command: "stock", description: "جرد المخزون الحقيقي" },
  { command: "orders", description: "أحدث الطلبات" },
  { command: "report", description: "التقرير المالي وتقييم المخزون" },
  { command: "db", description: "حالة الاتصال بقاعدة البيانات" },
  { command: "expense", description: "تسجيل مصروف: المبلغ التصنيف الوصف" },
  { command: "set_bank", description: "ضبط آخر 4 أرقام والرصيد المرجعي" },
  { command: "sim_customer", description: "محاكاة عميل لتجربة الردود" },
  { command: "reset_sim", description: "تصفير ذاكرة المحادثة التجريبية" },
  { command: "reply", description: "إرسال رد معدّل لمهمة معلقة" },
  { command: "review_chats", description: "ملخص التعديلات والتصعيدات" },
  { command: "resume_ai", description: "إعادة تشغيل البوت لمحادثة عميل" },
];

function loadLocalEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    const k = t.slice(0, i).trim();
    const v = t.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

function validateCommands(commands) {
  const seen = new Set();
  for (const c of commands) {
    if (!/^[a-z0-9_]{1,32}$/.test(c.command)) throw new Error(`Invalid command name: ${c.command}`);
    if (!c.description || c.description.length > 256) throw new Error(`Invalid description for /${c.command}`);
    if (seen.has(c.command)) throw new Error(`Duplicate command: /${c.command}`);
    seen.add(c.command);
  }
  if (commands.length > 100) throw new Error("Telegram allows at most 100 commands");
}

async function main() {
  validateCommands(BOT_COMMANDS);
  const dryRun = process.argv.includes("--dry-run");

  if (dryRun) {
    for (const c of BOT_COMMANDS) console.log(`/${c.command} — ${c.description}`);
    console.log(`\nDRY RUN: ${BOT_COMMANDS.length} commands (nothing sent to Telegram).`);
    return;
  }

  loadLocalEnv();
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!botToken) {
    console.error("Missing TELEGRAM_BOT_TOKEN (env or local .env).");
    process.exitCode = 1;
    return;
  }

  const res = await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commands: BOT_COMMANDS }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok !== true) {
    console.error("Telegram setMyCommands failed:", JSON.stringify(body));
    process.exitCode = 1;
    return;
  }
  console.log(`Telegram setMyCommands: OK (${BOT_COMMANDS.length} commands registered)`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
