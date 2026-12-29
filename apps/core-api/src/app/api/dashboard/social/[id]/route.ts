import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { requireDashboardSession } from "@/lib/security/dashboard-auth";
import {
  claimPostForPublishing,
  cleanupPostCloudinaryMedia,
  publishSocialPost,
  type SocialPostRecord,
} from "@/lib/social/meta-publisher";
import { getNextCairoSchedule } from "@/lib/time";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SocialAction = "schedule" | "publish" | "cancel";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireDashboardSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const postId = String(id || "").trim();
  if (!postId) {
    return NextResponse.json({ ok: false, error: "معرّف المنشور مطلوب." }, { status: 400 });
  }

  let body: { action?: unknown };
  try {
    body = (await req.json()) as { action?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة الطلب غير صالحة." }, { status: 400 });
  }

  const action = String(body.action || "").trim() as SocialAction;
  if (action !== "schedule" && action !== "publish" && action !== "cancel") {
    return NextResponse.json(
      { ok: false, error: "إجراء غير مدعوم. القيم المسموحة: schedule | publish | cancel." },
      { status: 400 }
    );
  }

  const db = getSupabaseAdmin();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Supabase غير متصل." }, { status: 500 });
  }

  const { data: existingRow, error: fetchErr } = await db
    .from("social_posts")
    .select("*")
    .eq("id", postId)
    .maybeSingle();

  if (fetchErr) {
    return NextResponse.json(
      { ok: false, error: `تعذّر قراءة المنشور: ${fetchErr.message}` },
      { status: 500 }
    );
  }

  const post = existingRow as SocialPostRecord | null;
  if (!post) {
    return NextResponse.json({ ok: false, error: "المنشور غير موجود." }, { status: 404 });
  }

  if (action === "schedule") {
    if (post.status === "published" || post.status === "cancelled") {
      return NextResponse.json(
        { ok: false, error: "لا يمكن جدولة منشور منشور بالفعل أو ملغي." },
        { status: 409 }
      );
    }

    const slot = getNextCairoSchedule(20, 0);
    const { error: schedErr } = await db
      .from("social_posts")
      .update({
        status: "scheduled",
        scheduled_at: slot.iso,
        updated_at: new Date().toISOString(),
      })
      .eq("id", postId);

    if (schedErr) {
      return NextResponse.json(
        { ok: false, error: `فشل جدولة المنشور: ${schedErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      action: "schedule",
      status: "scheduled",
      scheduledAt: slot.iso,
      message: `تم جدولة المنشور الساعة 8:00 مساءً بتوقيت القاهرة (${slot.cairoDate}).`,
    });
  }

  if (action === "cancel") {
    const cleaned = await cleanupPostCloudinaryMedia(post.media_items || []);
    const { error: cancelErr } = await db
      .from("social_posts")
      .update({
        status: "cancelled",
        cloudinary_cleaned: cleaned,
        updated_at: new Date().toISOString(),
      })
      .eq("id", postId);

    if (cancelErr) {
      return NextResponse.json(
        { ok: false, error: `فشل إلغاء المنشور: ${cancelErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      action: "cancel",
      status: "cancelled",
      cleanedCloudinary: cleaned,
      message: cleaned
        ? "تم إلغاء المنشور ومسح ملفاته من Cloudinary."
        : "تم إلغاء المنشور (تنبيه: تعذر مسح بعض الملفات من Cloudinary).",
    });
  }

  // action === "publish"
  if (post.status === "publishing") {
    return NextResponse.json(
      { ok: false, error: "المنشور قيد النشر بالفعل — انتظر ثوانٍ." },
      { status: 409 }
    );
  }
  if (post.status === "published") {
    return NextResponse.json({ ok: false, error: "المنشور تم نشره بالفعل." }, { status: 409 });
  }
  if (post.status === "cancelled") {
    return NextResponse.json({ ok: false, error: "لا يمكن نشر منشور ملغي." }, { status: 400 });
  }

  const previousStatus = post.status;
  const { post: claimed, error: claimErr } = await claimPostForPublishing(postId, [previousStatus]);
  if (claimErr) {
    return NextResponse.json(
      { ok: false, error: `تعذّر قفل المنشور للنشر: ${claimErr}` },
      { status: 500 }
    );
  }
  if (!claimed) {
    return NextResponse.json(
      { ok: false, error: "المنشور قيد النشر بالفعل من طلب آخر." },
      { status: 409 }
    );
  }

  try {
    const result = await publishSocialPost(claimed);
    if (result.mode === "dry_run") {
      const { error: revertErr } = await db
        .from("social_posts")
        .update({ status: previousStatus, updated_at: new Date().toISOString() })
        .eq("id", postId)
        .eq("status", "publishing");
      if (revertErr) {
        console.error("Dashboard dry_run status revert failed:", revertErr.message);
      }

      return NextResponse.json({
        ok: true,
        action: "publish",
        mode: "dry_run",
        status: previousStatus,
        warnings: result.warnings,
        message: result.warnings.join(" ") || "وضع التجربة (Meta غير مربوط بعد) — المنشور جاهز.",
      });
    }

    const { error: pubErr } = await db
      .from("social_posts")
      .update({
        status: "published",
        published_at: new Date().toISOString(),
        meta_fb_post_id: result.fbPostId || null,
        meta_ig_media_id: result.igMediaId || null,
        cloudinary_cleaned: result.cleanedCloudinary,
        updated_at: new Date().toISOString(),
      })
      .eq("id", postId);
    if (pubErr) {
      console.error("Dashboard published status update failed:", pubErr.message);
    }

    return NextResponse.json({
      ok: true,
      action: "publish",
      mode: "live",
      status: "published",
      fbPostId: result.fbPostId || null,
      igMediaId: result.igMediaId || null,
      cleanedCloudinary: result.cleanedCloudinary,
      message: result.cleanedCloudinary
        ? "تم النشر بنجاح وتنظيف Cloudinary تلقائياً."
        : "تم النشر بنجاح على المنصات.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const { error: failErr } = await db
      .from("social_posts")
      .update({ status: "failed", error_log: msg, updated_at: new Date().toISOString() })
      .eq("id", postId);
    if (failErr) {
      console.error("Dashboard failed status update failed:", failErr.message);
    }
    return NextResponse.json({ ok: false, error: `فشل النشر: ${msg}` }, { status: 500 });
  }
}
