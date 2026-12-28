import crypto from "node:crypto";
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

const cloud = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
const key = (process.env.CLOUDINARY_API_KEY || "").trim();
const secret = (process.env.CLOUDINARY_API_SECRET || "").trim();
if (!cloud || !key || !secret) throw new Error("Missing CLOUDINARY_* in .env");

// 1) تحميل خط Cairo-Bold.ttf ورفعه كخط مخصص على Cloudinary
const fontUrls = [
  "https://raw.githubusercontent.com/google/fonts/main/ofl/cairo/static/Cairo-Bold.ttf",
  "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/cairo/static/Cairo-Bold.ttf",
];
let fontBuf = null;
for (const u of fontUrls) {
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
    if (r.ok) {
      fontBuf = Buffer.from(await r.arrayBuffer());
      console.log(`Downloaded Cairo-Bold.ttf (${Math.round(fontBuf.length / 1024)} KB)`);
      break;
    }
  } catch {
    // try next mirror
  }
}
if (!fontBuf) throw new Error("Failed to download Cairo-Bold.ttf");

const ts = Math.floor(Date.now() / 1000);
const publicId = "Cairo-Bold.ttf";
const sig = crypto
  .createHash("sha1")
  .update(`public_id=${publicId}&timestamp=${ts}&type=authenticated${secret}`)
  .digest("hex");

const form = new FormData();
form.append("file", new Blob([new Uint8Array(fontBuf)], { type: "font/ttf" }), "Cairo-Bold.ttf");
form.append("api_key", key);
form.append("timestamp", String(ts));
form.append("public_id", publicId);
form.append("type", "authenticated");
form.append("signature", sig);

const upRes = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/raw/upload`, {
  method: "POST",
  body: form,
});
const upData = await upRes.json();
console.log("Font Upload:", upRes.ok ? `OK (${upData.public_id})` : `FAIL (${upRes.status}) ${JSON.stringify(upData)}`);

// 2) اختبار عرض نص عربي بخط Cairo-Bold.ttf لايف
const enc = (s) => encodeURIComponent(s.trim());
const testUrl = `https://res.cloudinary.com/${cloud}/image/upload/c_scale,w_1080,h_1350,e_colorize:100,co_rgb:07090D/co_rgb:F7F7F5,c_fit,w_860,l_text:Cairo-Bold.ttf_68_center:${enc("إزاي تختار أول مضرب بادل")}/fl_layer_apply,g_center/f_png/studio-system/ace-gear/brand-canvas-v1.png`;
const head = await fetch(testUrl, { method: "HEAD" });
console.log(`Cairo Font Render Test [${head.status}] | cld-error=${head.headers.get("x-cld-error") || "none"}`);

// 3) فحص متغيرات Vercel على مشروع core-api للتأكد إن VERCEL_TOKEN و GITHUB_TOKEN موجودين فعلاً
const vToken = (process.env.VERCEL_TOKEN || "").trim();
if (vToken) {
  const h = { Authorization: `Bearer ${vToken}` };
  const pRes = await fetch("https://api.vercel.com/v9/projects?limit=20", { headers: h });
  if (pRes.ok) {
    const { projects = [] } = await pRes.json();
    const core = projects.find((p) => /core-api|ai-commerce-os/i.test(p.name));
    if (core) {
      const eRes = await fetch(`https://api.vercel.com/v9/projects/${core.id}/env`, { headers: h });
      if (eRes.ok) {
        const { envs = [] } = await eRes.json();
        const names = new Set(envs.map((e) => e.key));
        console.log(
          `Vercel Env Check (${core.name}): VERCEL_TOKEN=${names.has("VERCEL_TOKEN") ? "OK" : "MISSING"} | GITHUB_TOKEN=${names.has("GITHUB_TOKEN") ? "OK" : "MISSING"} | CLOUDINARY=${names.has("CLOUDINARY_CLOUD_NAME") ? "OK" : "MISSING"}`
        );
      }
    } else {
      console.log("Vercel projects:", projects.map((p) => p.name).join(", "));
    }
  }
}