import { NextRequest, NextResponse } from "next/server";
import { getBrandConfig } from "@/lib/brands/registry";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { isAuthorizedMonitoringRequest } from "@/lib/security/auth";
import { claimPostForPublishing, publishSocialPost } from "@/lib/social/meta-publisher";
import { getAdminChatId, sendTelegramMessage } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function notifyPostOwner(chatId: string | null | undefined, text: string): Promise<void> {
  const target = (chatId || "").trim() || getAdminChatId();
  if (!target) return;
  await sendTelegramMessage(target, text);
}

export async function GET(req: NextRequest) {
  if (!isAuthorizedMonitoringRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getSupabaseAdmin();
  if (!db) {
    return NextResponse.json({ error: "Missing Supabase config" }, { status: 500 });
  }

  const nowIso = new Date().toISOString();
  const { data: dueRows, error: dueErr } = await db
    .from("social_posts")
    .select("id")
    .eq("status", "scheduled")
    .lte("scheduled_at", nowIso)
    .order("scheduled_at", { ascending: true })
    .limit(5);

  if (dueErr) {
    console.error("publish-social due query failed:", dueErr.message);
    return NextResponse.json({ error: "Database query failed" }, { status: 500 });
  }

  const results: Array<{ id: string; clientId?: string; status: string; note?: string }> = [];

  for (const row of (dueRows || []) as Array<{ id: string }>) {
    // Atomically lock the post into status = "publishing" so overlapping crons cannot double-publish.
    const { post, error: claimErr } = await claimPostForPublishing(row.id, ["scheduled"]);
    if (claimErr) {
      results.push({ id: row.id, status: "lock_error", note: claimErr });
      continue;
    }
    if (!post) {
      results.push({ id: row.id, status: "skipped_already_claimed" });
      continue;
    }

    const postBrand = getBrandConfig(post.client_id);

    try {
      const pub = await publishSocialPost(post);
      if (pub.mode === "dry_run") {
        // Restore scheduled status so the post is not left stuck in "publishing".
        const { error: revertErr } = await db
          .from("social_posts")
          .update({ status: "scheduled", updated_at: new Date().toISOString() })
          .eq("id", post.id)
          .eq("status", "publishing");
        if (revertErr) {
          console.error("Failed reverting dry_run post to scheduled:", revertErr.message);
        }
        results.push({
          id: post.id,
          clientId: postBrand.id,
          status: "waiting_meta_keys",
          note: pub.warnings.join(" "),
        });
        continue;
      }

      const { error: pubUpdateErr } = await db
        .from("social_posts")
        .update({
          status: "published",
          published_at: new Date().toISOString(),
          meta_fb_post_id: pub.fbPostId || null,
          meta_ig_media_id: pub.igMediaId || null,
          cloudinary_cleaned: pub.cleanedCloudinary,
          updated_at: new Date().toISOString(),
        })
        .eq("id", post.id);

      if (pubUpdateErr) {
        console.error("Failed updating published social post:", pubUpdateErr.message);
      }

      await notifyPostOwner(
        post.telegram_chat_id,
        `🚀 تم نشر البوست المجدول بنجاح — ${postBrand.brandName}!\n${post.title || ""}\n📘 FB: ${pub.fbPostId || "-"}\n📸 IG: ${pub.igMediaId || "-"}\n🧹 تنظيف Cloudinary: ${pub.cleanedCloudinary ? "تم ✅" : "معلّق"}`
      );
      results.push({ id: post.id, clientId: postBrand.id, status: "published" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const { error: failUpdateErr } = await db
        .from("social_posts")
        .update({ status: "failed", error_log: msg, updated_at: new Date().toISOString() })
        .eq("id", post.id);

      if (failUpdateErr) {
        console.error("Failed updating failed social post:", failUpdateErr.message);
      }

      await notifyPostOwner(
        post.telegram_chat_id,
        `❌ فشل نشر البوست المجدول — ${postBrand.brandName} (${post.title || post.id}):\n${msg}`
      );
      results.push({ id: post.id, clientId: postBrand.id, status: "failed", note: msg });
    }
  }

  return NextResponse.json({ checkedAt: nowIso, processed: results.length, results });
}
