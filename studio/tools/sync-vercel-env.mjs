import fs from "node:fs";
import path from "node:path";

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

const ghToken = (process.env.GITHUB_TOKEN || "").trim();
const ghRepo = (process.env.GITHUB_REPO || "joesefx22/ai-commerce-os").trim();
if (ghToken) {
  const r1 = await fetch(`https://api.github.com/repos/${ghRepo}`, {
    headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
  });
  console.log(`GitHub Repo Check (${ghRepo}): HTTP ${r1.status}`);
  const owner = ghRepo.split("/")[0];
  const r2 = await fetch(`https://api.github.com/users/${owner}/settings/billing/actions`, {
    headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
  });
  console.log(`GitHub Actions Billing Check (${owner}): HTTP ${r2.status}`);
}

const vToken = (process.env.VERCEL_TOKEN || "").trim();
if (!vToken) throw new Error("VERCEL_TOKEN missing in .env");

const headers = { Authorization: `Bearer ${vToken}`, "Content-Type": "application/json" };
const projRes = await fetch("https://api.vercel.com/v9/projects?limit=20", { headers });
if (!projRes.ok) throw new Error(`Vercel API failed (${projRes.status})`);
const { projects = [] } = await projRes.json();

const targetProject =
  projects.find((p) => /core-api/i.test(p.name)) ||
  projects.find((p) => /ai-commerce-os/i.test(p.name));

if (!targetProject) throw new Error("Could not find core-api project on Vercel");

const keysToSync = [
  "GITHUB_TOKEN",
  "GITHUB_REPO",
  "VERCEL_TOKEN",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
];

for (const key of keysToSync) {
  const value = (process.env[key] || "").trim();
  if (!value) continue;
  const res = await fetch(`https://api.vercel.com/v10/projects/${targetProject.id}/env?upsert=true`, {
    method: "POST",
    headers,
    body: JSON.stringify({ key, value, type: "encrypted", target: ["production", "preview"] }),
  });
  console.log(`Sync ${key} -> ${targetProject.name}: ${res.ok ? "OK" : `HTTP ${res.status}`}`);
}