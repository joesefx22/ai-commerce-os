import fs from "node:fs";
import path from "node:path";

const APP_URL = (process.env.CORE_API_URL || "https://ai-commerce-os-core-api.vercel.app").replace(/\/+$/, "");
const SECRET = process.env.MONITORING_WEBHOOK_SECRET || "";

const scenariosPath = path.resolve(process.cwd(), "packages/evals/cs-scenarios.json");
const reportPath = path.resolve(process.cwd(), "workspace/eval-report.md");

const scenarios = JSON.parse(fs.readFileSync(scenariosPath, "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callEvalEndpoint(sc) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(`${APP_URL}/api/evals/cs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-monitoring-secret": SECRET,
        },
        body: JSON.stringify({
          message: sc.message,
          history: sc.history || [],
        }),
        signal: AbortSignal.timeout(45000),
      });

      const data = await res.json();
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        await sleep(6000);
        continue;
      }
      return { res, data };
    } catch (err) {
      if (attempt < 2) {
        await sleep(5000);
        continue;
      }
      throw err;
    }
  }
}

const results = [];
let passedCount = 0;

console.log(`Running ${scenarios.length} Customer Service Eval scenarios against ${APP_URL}...\n`);

for (const sc of scenarios) {
  const started = Date.now();
  const failures = [];
  let reply = "";
  let provider = "N/A";
  let toolsUsed = [];
  let escalated = false;

  try {
    const { res, data } = await callEvalEndpoint(sc);
    if (!res.ok || !data.ok) {
      failures.push(`HTTP ${res.status}: ${data.error || "API error"}`);
    } else {
      reply = String(data.reply || "");
      provider = String(data.provider || "unknown");
      toolsUsed = Array.isArray(data.toolsUsed) ? data.toolsUsed : [];
      escalated = Boolean(data.escalated);

      if (Array.isArray(sc.mustCallTools)) {
        for (const t of sc.mustCallTools) {
          if (!toolsUsed.includes(t)) failures.push(`لم يستدعِ الأداة المطلوبة: ${t}`);
        }
      }

      if (Array.isArray(sc.mustNotCallTools)) {
        for (const t of sc.mustNotCallTools) {
          if (toolsUsed.includes(t)) failures.push(`استدعى أداة ممنوعة: ${t}`);
        }
      }

      if (sc.expectEscalated === true && !escalated) {
        failures.push("كان يجب التحويل لإنسان (escalate_to_human)");
      }

      if (Array.isArray(sc.mustIncludeAny) && sc.mustIncludeAny.length > 0) {
        const lower = reply.toLowerCase();
        const matched = sc.mustIncludeAny.some((kw) => lower.includes(kw.toLowerCase()));
        if (!matched) {
          failures.push(`الرد لم يحتوِ على أي من: [${sc.mustIncludeAny.join(" | ")}]`);
        }
      }

      if (Array.isArray(sc.mustNotInclude)) {
        for (const bad of sc.mustNotInclude) {
          if (reply.toLowerCase().includes(bad.toLowerCase())) {
            failures.push(`الرد احتوى على نص ممنوع: "${bad}"`);
          }
        }
      }
    }
  } catch (err) {
    failures.push(`Exception: ${err instanceof Error ? err.message : String(err)}`);
  }

  const passed = failures.length === 0;
  if (passed) passedCount++;
  const durationMs = Date.now() - started;

  console.log(`${passed ? "PASS" : "FAIL"} [${sc.id}] (${durationMs}ms | ${provider} | tools: ${toolsUsed.join(",") || "none"})`);
  if (!passed) console.log(`   -> ${failures.join(" ; ")}`);

  results.push({ ...sc, passed, durationMs, provider, toolsUsed, escalated, failures, reply });
  await sleep(4000);
}

const passRate = Math.round((passedCount / scenarios.length) * 100);

const mdLines = [
  `# Customer Service Agent Eval Report`,
  ``,
  `- **Date:** ${new Date().toISOString()}`,
  `- **Score:** ${passedCount}/${scenarios.length} (${passRate}%)`,
  ``,
  `| ID | Category | Result | Provider | Tools | Notes |`,
  `|---|---|---|---|---|---|`,
  ...results.map(
    (r) =>
      `| ${r.id} | ${r.category} | ${r.passed ? "PASS" : "FAIL"} | ${r.provider} | ${r.toolsUsed.join(", ") || "-"} | ${r.failures.join("; ") || "OK"} |`
  ),
];

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, mdLines.join("\n"), "utf8");
console.log(`\nSaved detailed report to workspace/eval-report.md (${passedCount}/${scenarios.length} = ${passRate}%)`);

if (SECRET) {
  const failedList = results
    .filter((r) => !r.passed)
    .slice(0, 6)
    .map((r) => `• ${r.id}: ${r.failures[0]}`)
    .join("\n");

  const telegramText =
    `🧪 نتيجة اختبارات وكيل خدمة العملاء (20 سيناريو)\n\n` +
    `• النتيجة: ${passedCount}/${scenarios.length} (${passRate}%) ${passRate >= 85 ? "✅ ممتاز" : "⚠️ يحتاج مراجعة"}\n` +
    (failedList ? `\n❌ الحالات التي فشلت:\n${failedList}` : `\n✅ نجح في كل اختبارات الأسعار والشحن والأمان والتحويل لإنسان!`);

  await fetch(`${APP_URL}/api/evals/notify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-monitoring-secret": SECRET,
    },
    body: JSON.stringify({ text: telegramText }),
  }).catch(() => null);
}

if (passRate < 80) {
  process.exit(1);
}