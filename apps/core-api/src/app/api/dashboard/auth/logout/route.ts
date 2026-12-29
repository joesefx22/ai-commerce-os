import { NextResponse } from "next/server";
import {
  DASHBOARD_COOKIE_NAME,
  getDashboardCookieOptions,
} from "@/lib/security/dashboard-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(): Promise<NextResponse> {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(DASHBOARD_COOKIE_NAME, "", getDashboardCookieOptions(true));
  return res;
}
