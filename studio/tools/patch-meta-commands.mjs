import fs from "node:fs";
import path from "node:path";

const p = "apps/core-api/src/lib/social/telegram-ops-handler.ts";
let txt = fs.readFileSync(p, "utf8");

if (!txt.includes("meta-intelligence")) {
  const impAnchor = 'import { generateSmartCarousel, generateSmartSocialPost, type ContentPillar } from "./social-brain";';
  if (!txt.includes(impAnchor)) throw new Error("Import anchor not found in telegram-ops-handler.ts");
  txt = txt.replace(
    impAnchor,
    `${impAnchor}\nimport {\n  buildAdBudgetPlan,\n  checkMetaConnectionReport,\n  fetchMetaInsightsReport,\n  searchMetaAdLibraryReport,\n} from "./meta-intelligence";`
  );

  const rxOld = "if (/^\\/(status|models|post|card|carousel|make_reel|social_queue)(\\s|$)/i.test(text)) return true;";
  const rxNew = "if (/^\\/(status|models|post|card|carousel|make_reel|social_queue|meta_check|insights|ads_spy|ad_budget)(\\s|$)/i.test(text)) return true;";
  if (!txt.includes(rxOld)) throw new Error("Command regex not found in telegram-ops-handler.ts");
  txt = txt.replace(rxOld, rxNew);

  const cmdAnchor = 'if (/^\\/make_reel(\\s|$)/i.test(text)) {';
  if (!txt.includes(cmdAnchor)) throw new Error("make_reel anchor not found in telegram-ops-handler.ts");

  const metaCommands = `if (/^\\/meta_check(\\s|$)/i.test(text)) {
      const report = await checkMetaConnectionReport();
      await sendText(chatId, report);
      return true;
    }

    if (/^\\/insights(\\s|$)/i.test(text)) {
      await sendText(chatId, "📊 جاري سحب إحصائيات Facebook و Instagram...");
      const report = await fetchMetaInsightsReport("ace-gear");
      await sendText(chatId, report);
      return true;
    }

    if (/^\\/ads_spy(\\s|$)/i.test(text)) {
      const kw = text.replace(/^\\/ads_spy\\s*/i, "").trim() || "بادل";
      await sendText(chatId, \`🕵️ جاري فحص إعلانات المنافسين النشطة في مصر لكلمة "\${kw}"...\`);
      const report = await searchMetaAdLibraryReport(kw);
      await sendText(chatId, report);
      return true;
    }

    if (/^\\/ad_budget(\\s|$)/i.test(text)) {
      const parts = text.replace(/^\\/ad_budget\\s*/i, "").trim().split(/\\s+/).map(Number);
      const report = buildAdBudgetPlan(parts[0], parts[1], Number.isFinite(parts[2]) ? parts[2] : 120);
      await sendText(chatId, report);
      return true;
    }

    `;

  txt = txt.replace(cmdAnchor, metaCommands + cmdAnchor);
  fs.writeFileSync(p, txt, "utf8");
  console.log("PATCHED: added /meta_check, /insights, /ads_spy, /ad_budget to telegram-ops-handler.ts");
} else {
  console.log("OK: meta-intelligence commands already wired");
}

// تحديث قائمة أوامر / الرسمية في تليجرام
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
    { command: "meta_check", description: "فحص ربط صفحة فيسبوك وحساب إنستجرام" },
    { command: "insights", description: "تقرير وصول وتفاعل وأفضل وقت نشر من Meta" },
    { command: "ads_spy", description: "تحليل إعلانات المنافسين النشطة في مصر" },
    { command: "ad_budget", description: "حاسبة ميزانية الإعلانات والـ ROAS من هامش ربحك" },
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
    { command: "daily_now", description: "التقرير اليومي الشامل الآن" },
  ];
  const res = await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commands }),
  });
  const body = await res.json();
  console.log("Telegram setMyCommands:", body.ok ? "OK (19 commands)" : JSON.stringify(body));
}