import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_CLIENT_ID, isValidBrandId, normalizeBrandId } from "@/lib/brands/registry";
import { loadDashboardOverview } from "@/lib/ops/dashboard-data";
import { requireDashboardSession } from "@/lib/security/dashboard-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireDashboardSession();
  if (!auth.ok) return auth.response;

  const rawBrand = req.nextUrl.searchParams.get("brand");
  const brandId = rawBrand ? normalizeBrandId(rawBrand) : DEFAULT_CLIENT_ID;
  if (rawBrand && !isValidBrandId(brandId)) {
    return NextResponse.json(
      { ok: false, error: `البراند "${rawBrand}" غير مسجّل في النظام.` },
      { status: 400 }
    );
  }

  const includeHealth = req.nextUrl.searchParams.get("includeHealth") === "1";

  try {
    const overview = await loadDashboardOverview(brandId, { includeHealth });
    return NextResponse.json(
      { ok: true, data: overview },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("GET /api/dashboard/overview failed:", err);
    return NextResponse.json(
      {
        ok: false,
        error: "تعذّر تحميل بيانات لوحة العمليات حالياً.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
