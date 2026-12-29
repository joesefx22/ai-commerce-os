import { NextRequest, NextResponse } from "next/server";
import {
  createDashboardSessionToken,
  DASHBOARD_COOKIE_NAME,
  getDashboardCookieOptions,
  verifyDashboardPasscode,
} from "@/lib/security/dashboard-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: { passcode?: unknown; secret?: unknown };
  try {
    body = (await req.json()) as { passcode?: unknown; secret?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "صيغة الطلب غير صالحة." }, { status: 400 });
  }

  const rawPasscode =
    typeof body.passcode === "string"
      ? body.passcode
      : typeof body.secret === "string"
        ? body.secret
        : "";

  const check = verifyDashboardPasscode(rawPasscode);
  if (!check.ok) {
    return NextResponse.json(
      { ok: false, error: check.error || "رمز الدخول غير صحيح." },
      { status: check.status || 401 }
    );
  }

  const session = createDashboardSessionToken();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "تعذّر إنشاء جلسة الدخول — راجع متغيرات البيئة." },
      { status: 503 }
    );
  }

  const res = NextResponse.json(
    {
      ok: true,
      expiresAt: session.expiresAt,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
  res.cookies.set(DASHBOARD_COOKIE_NAME, session.token, getDashboardCookieOptions(false));
  return res;
}
