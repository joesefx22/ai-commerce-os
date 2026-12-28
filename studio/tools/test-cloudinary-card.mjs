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

const cloud = process.env.CLOUDINARY_CLOUD_NAME;
const key = process.env.CLOUDINARY_API_KEY;
const secret = process.env.CLOUDINARY_API_SECRET;
const ts = Math.floor(Date.now() / 1000);
const folder = "studio-system/ace-gear";
const publicId = "brand-canvas-v1";
const sig = crypto.createHash("sha1").update(`folder=${folder}&public_id=${publicId}&timestamp=${ts}${secret}`).digest("hex");

const form = new FormData();
form.append("file", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
form.append("api_key", key);
form.append("timestamp", String(ts));
form.append("folder", folder);
form.append("public_id", publicId);
form.append("signature", sig);

const upRes = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: "POST", body: form });
const upData = await upRes.json();
if (!upRes.ok) {
  console.error("Canvas upload failed:", upData);
  process.exit(1);
}

const enc = (s) => encodeURIComponent(s.trim());
const url = [
  `https://res.cloudinary.com/${cloud}/image/upload`,
  "c_scale,w_1080,h_1350,e_colorize:100,co_rgb:07090D",
  `co_rgb:00B8FF,l_text:Arial_36_bold:${enc("ACE GEAR STORE")}`,
  "fl_layer_apply,g_north,y_80",
  `b_rgb:00B8FF,co_rgb:07090D,l_text:Arial_32_bold:${enc("  دليل سريع  ")}`,
  "fl_layer_apply,g_north,y_210",
  `co_rgb:F7F7F5,c_fit,w_900,l_text:Arial_62_bold_center:${enc("إزاي تختار أول مضرب بادل")}`,
  "fl_layer_apply,g_center,y_-40",
  "f_png,q_auto:good",
  `${upData.public_id}.png`,
].join("/");

const check = await fetch(url, { method: "HEAD" });
console.log(`Arabic Card Render Test [${check.status}] | content-type=${check.headers.get("content-type")} | cld-error=${check.headers.get("x-cld-error") || "none"}`);
if (!check.ok) process.exit(1);