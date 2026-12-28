import { NextRequest, NextResponse } from "next/server";
import { publishSocialPost, type SocialPostRecord } from "@/lib/social/meta-publisher";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorized(req: NextRequest): boolean {
  const secret = (process.env.MONITORING_WEBHOOK_SECRET || process.env.CRON_SECRET || "").trim();
  if (!secret) return true;
  const headerSecret = (req.headers.get("x-monitoring-secret") || "").trim();
  const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  return headerSecret === secret || auth === secret;
}

async function notifyTelegram(chatId: string | null | undefined, text: string) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const target = (chatId || process.env.ADMIN_CHAT_ID || process.env.TELEGRAM_ADMIN_CHAT_ID || process.env.TELEGRAM_CHAT_ID || "").trim();
  if (!token || !target) return;
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: target, text }),
  }).catch(() => null);
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) {
    return NextResponse.json({ error: "Missing Supabase config" }, { status: 500 });
  }

  const nowIso = new Date().toISOString();
  const dueRes = await fetch(
    `${url}/rest/v1/social_posts?status=eq.scheduled&scheduled_at=lte.${encodeURIComponent(nowIso)}&order=scheduled_at.asc&limit=5`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` } }
  );
  if (!dueRes.ok) {
    return NextResponse.json({ error: `Supabase query failed (${dueRes.status})` }, { status: 500 });
  }

  const duePosts = (await dueRes.json()) as SocialPostRecord[];
  const results: Array<{ id: string; status: string; note?: string }> = [];

  for (const post of duePosts) {
    try {
      const pub = await publishSocialPost(post);
      if (pub.mode === "dry_run") {
        results.push({ id: post.id, status: "waiting_meta_keys", note: pub.warnings.join(" ") });
        continue;
      }

      await fetch(`${url}/rest/v1/social_posts?id=eq.${encodeURIComponent(post.id)}`, {
        method: "PATCH",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "published",
          published_at: new Date().toISOString(),
          meta_fb_post_id: pub.fbPostId || null,
          meta_ig_media_id: pub.igMediaId || null,
          cloudinary_cleaned: pub.cleanedCloudinary,
          updated_at: new Date().toISOString(),
        }),
      });

      await notifyTelegram(
        post.telegram_chat_id,
        `🚀 تم نشر البوست المجدول بنجاح!\n${post.title || ""}\n📘 FB: ${pub.fbPostId || "-"}\n📸 IG: ${pub.igMediaId || "-"}\n🧹 تنظيف Cloudinary: ${pub.cleanedCloudinary ? "تم ✅" : "معلّق"}`
      );
      results.push({ id: post.id, status: "published" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await fetch(`${url}/rest/v1/social_posts?id=eq.${encodeURIComponent(post.id)}`, {
        method: "PATCH",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "failed", error_log: msg, updated_at: new Date().toISOString() }),
      });
      await notifyTelegram(post.telegram_chat_id, `❌ فشل نشر البوست المجدول (${post.title || post.id}):\n${msg}`);
      results.push({ id: post.id, status: "failed", note: msg });
    }
  }

  return NextResponse.json({ checkedAt: nowIso, processed: results.length, results });
}