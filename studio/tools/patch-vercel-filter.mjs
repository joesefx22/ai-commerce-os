import fs from "node:fs";

const p = "apps/core-api/src/lib/ops/system-monitor.ts";
let txt = fs.readFileSync(p, "utf8");

const oldFilter = `    const failedProjects = projects
      .filter((p) => p.targets?.production?.readyState === "ERROR")
      .map((p) => p.name);

    const projectSummary = projects
      .slice(0, 4)
      .map((p) => {
        const st = p.targets?.production?.readyState || "UNKNOWN";
        const icon = st === "READY" ? "✅" : st === "ERROR" ? "🔴" : "🟡";
        return \`\${icon}\${p.name}\`;
      })
      .join(" | ");`;

const newFilter = `    // فلترة لمشاريعك النشطة فقط (تجاهل المشاريع القديمة التجريبية مثل paddle-apps و mn-akher)
    const customFilter = (process.env.VERCEL_MONITORED_PROJECTS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const activeProjects = projects.filter((p) => {
      const n = p.name.toLowerCase();
      if (customFilter.length > 0) return customFilter.some((f) => n.includes(f));
      return /(core-api|ace-gear|elixir)/i.test(n);
    });
    const monitored = activeProjects.length > 0 ? activeProjects : projects;

    const failedProjects = monitored
      .filter((p) => p.targets?.production?.readyState === "ERROR")
      .map((p) => p.name);

    const projectSummary = monitored
      .slice(0, 5)
      .map((p) => {
        const st = p.targets?.production?.readyState || "UNKNOWN";
        const icon = st === "READY" ? "✅" : st === "ERROR" ? "🔴" : "🟡";
        return \`\${icon}\${p.name}\`;
      })
      .join(" | ");`;

if (txt.includes(oldFilter)) {
  txt = txt.replace(oldFilter, newFilter);
  fs.writeFileSync(p, txt, "utf8");
  console.log("PATCHED: system-monitor.ts -> filtered to active Vercel projects only");
} else {
  console.log("OK: system-monitor.ts already filtered");
}