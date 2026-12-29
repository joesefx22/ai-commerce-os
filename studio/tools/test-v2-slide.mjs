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
const enc = (s) => encodeURIComponent(s.trim());
const url = [
  `https://res.cloudinary.com/${cloud}/image/upload`,
  `b_rgb:00B8FF,co_rgb:05080F,l_text:Cairo-Bold.ttf_30_center:${enc("   دليل سريع   ")}`,
  "fl_layer_apply,g_north,y_285",
  `co_rgb:F8FAFC,c_fit,w_820,l_text:Cairo-Bold.ttf_70_center:${enc("إزاي تختار أول مضرب بادل")}`,
  "fl_layer_apply,g_north,y_440",
  `co_rgb:CBD5E1,c_fit,w_780,l_text:Cairo-Bold.ttf_40_center:${enc("اسحب لليمين عشان تعرف الخلاصة")}`,
  "fl_layer_apply,g_north,y_825",
  "f_jpg,q_auto:good",
  "studio-system/ace-gear/tpl-v2-cover-1-of-5.jpg",
].join("/");

const res = await fetch(url, { method: "HEAD" });
console.log(`V2 Slide JPG Test [${res.status}] | type=${res.headers.get("content-type")} | bytes=${res.headers.get("content-length")} | cld-error=${res.headers.get("x-cld-error") || "none"}`);
if (!res.ok) process.exit(1);