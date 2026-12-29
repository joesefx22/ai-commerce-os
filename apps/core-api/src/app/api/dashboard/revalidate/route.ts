import { NextRequest, NextResponse } from "next/server";
import { revalidateAceGearStore } from "@/lib/integrations/store-revalidate";
import { requireDashboardSession } from "@/lib/security/dashboard-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireDashboardSession();
  if (!auth.ok) return auth.response;

  let body: {
    event?: unknown;
    tags?: unknown;
    paths?: unknown;
    productSlugs?: unknown;
  } = {};
  try {
    const text = await req.text();
    if (text.trim()) {
      body = JSON.parse(text) as typeof body;
    }
  } catch {
    // Allow empty POST body for one-click manual revalidation
  }

  const toStringArray = (val: unknown): string[] | undefined =>
    Array.isArray(val)
      ? val.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : undefined;

  const event =
    typeof body.event === "string" && body.event.trim()
      ? body.event.trim()
      : "dashboard_manual_revalidate";

  const result = await revalidateAceGearStore({
    event,
    tags: toStringArray(body.tags),
    paths: toStringArray(body.paths),
    productSlugs: toStringArray(body.productSlugs),
  });

  if (result.skipped) {
    return NextResponse.json(
      {
        ok: false,
        skipped: true,
        error:
          "تم التخطي: تأكد من إضافة ACE_GEAR_STORE_URL و REVALIDATE_SECRET في متغيرات البيئة على Vercel.",
      },
      { status: 503 }
    );
  }

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        status: result.status,
        error: `تعذّر تحديث كاش المتجر: ${result.error || "خطأ غير معروف"}`,
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    status: result.status,
    timestamp: new Date().toISOString(),
    message: "تم تحديث كاش متجر Ace Gear Store بنجاح.",
  });
}
