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

const auth = "Basic " + Buffer.from(`${key}:${secret}`).toString("base64");
const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/ping`, {
  headers: { Authorization: auth },
});
const body = await res.text();
console.log(`Cloudinary Ping [${res.status}]: ${body}`);
if (!res.ok) process.exit(1);

const usageRes = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/usage`, {
  headers: { Authorization: auth },
});
if (usageRes.ok) {
  const u = await usageRes.json();
  console.log(`Plan: ${u.plan} | Credits used: ${u.credits?.usage ?? 0} / ${u.credits?.limit ?? 25}`);
}