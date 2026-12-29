import fs from "node:fs";
import path from "node:path";

const GRAPH = "https://graph.facebook.com/v21.0";

function loadEnv(envPath) {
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

function upsertLocalEnv(envPath, pairs) {
  let txt = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
  for (const [k, v] of Object.entries(pairs)) {
    if (!v) continue;
    const rx = new RegExp(`^${k}=.*$`, "m");
    if (rx.test(txt)) txt = txt.replace(rx, `${k}=${v}`);
    else txt = `${txt.trimEnd()}\n${k}=${v}\n`;
  }
  fs.writeFileSync(envPath, txt, "utf8");
}

const envPath = path.resolve(process.cwd(), ".env");
loadEnv(envPath);

const appId = (process.argv[2] || process.env.META_APP_ID || "").trim();
const appSecret = (process.argv[3] || process.env.META_APP_SECRET || "").trim();
const shortUserToken = (process.argv[4] || process.env.META_SHORT_USER_TOKEN || "").trim();

if (!appId || !appSecret || !shortUserToken) {
  console.log("Usage:");
  console.log("  node studio/tools/meta-token-helper.mjs <META_APP_ID> <META_APP_SECRET> <SHORT_USER_TOKEN>");
  process.exit(1);
}

console.log("1) Exchanging short-lived User Token -> 60-day Long-Lived User Token...");
const exUrl = `${GRAPH}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&fb_exchange_token=${encodeURIComponent(shortUserToken)}`;
const exRes = await fetch(exUrl);
const exData = await exRes.json();
if (!exRes.ok || !exData.access_token) {
  console.error("Exchange failed:", exData);
  process.exit(1);
}
const longUserToken = exData.access_token;
console.log("   OK: Got Long-Lived User Token");

console.log("2) Fetching Facebook Pages & linked Instagram Business Accounts (Never-Expiring Page Tokens)...");
const pagesRes = await fetch(
  `${GRAPH}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(longUserToken)}`
);
const pagesData = await pagesRes.json();
if (!pagesRes.ok || !Array.isArray(pagesData.data) || pagesData.data.length === 0) {
  console.error("No Facebook Pages found on this token:", pagesData);
  process.exit(1);
}

console.log("\nPages found:");
pagesData.data.forEach((p, idx) => {
  console.log(`  [${idx}] ${p.name} (Page ID: ${p.id}) | IG: ${p.instagram_business_account ? `@${p.instagram_business_account.username} (${p.instagram_business_account.id})` : "Not linked"}`);
});

const chosen = pagesData.data.find((p) => /ace|gear/i.test(p.name)) || pagesData.data[0];
const pageId = chosen.id;
const pageToken = chosen.access_token;
const igId = chosen.instagram_business_account?.id || "";

console.log(`\nSelected Page: ${chosen.name} (${pageId}) | IG ID: ${igId || "NONE"}`);

const metaVars = {
  META_APP_ID: appId,
  META_APP_SECRET: appSecret,
  META_PAGE_ID: pageId,
  META_IG_ACCOUNT_ID: igId,
  META_PAGE_ACCESS_TOKEN: pageToken,
  META_ACCESS_TOKEN: pageToken,
  META_AD_LIBRARY_TOKEN: longUserToken,
};

upsertLocalEnv(envPath, metaVars);
console.log("3) Saved Meta credentials to local .env (Never-Expiring Page Token!)");

const vToken = (process.env.VERCEL_TOKEN || "").trim();
if (vToken) {
  console.log("4) Syncing Meta credentials to Vercel (core-api)...");
  const headers = { Authorization: `Bearer ${vToken}`, "Content-Type": "application/json" };
  const projRes = await fetch("https://api.vercel.com/v9/projects?limit=20", { headers });
  const { projects = [] } = await projRes.json();
  const core = projects.find((p) => /core-api|ai-commerce-os/i.test(p.name));
  if (core) {
    for (const [key, value] of Object.entries(metaVars)) {
      if (!value) continue;
      const r = await fetch(`https://api.vercel.com/v10/projects/${core.id}/env?upsert=true`, {
        method: "POST",
        headers,
        body: JSON.stringify({ key, value, type: "encrypted", target: ["production", "preview"] }),
      });
      console.log(`   Sync ${key} -> ${core.name}: ${r.ok ? "OK" : `HTTP ${r.status}`}`);
    }
  }
}
console.log("\nDONE! Now trigger a Redeploy or push, then test /meta_check on Telegram.");