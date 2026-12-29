import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { safeSecretEqual } from "./auth";

export const DASHBOARD_COOKIE_NAME = "acos_dash_session";
export const DASHBOARD_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const SESSION_KEY_DOMAIN = "ai-commerce-os:dashboard-session:v1";

export interface DashboardSession {
  authenticated: true;
  role: "admin";
  expiresAt: string;
  expUnix: number;
}

export type DashboardApiAuthResult =
  | { ok: true; session: DashboardSession }
  | { ok: false; response: NextResponse };

function getDashboardSecret(): string {
  const dedicated = (process.env.DASHBOARD_SECRET || "").trim();
  if (dedicated) return dedicated;
  return (process.env.MONITORING_WEBHOOK_SECRET || "").trim();
}

function deriveSigningKey(secret: string): Buffer {
  return createHmac("sha256", secret).update(SESSION_KEY_DOMAIN, "utf8").digest();
}

function signPayload(payload: string, secret: string): string {
  return createHmac("sha256", deriveSigningKey(secret)).update(payload, "utf8").digest("hex");
}

export function isDashboardAuthConfigured(): boolean {
  return Boolean(getDashboardSecret());
}

export function verifyDashboardPasscode(input: string): { ok: boolean; error?: string; status?: number } {
  const secret = getDashboardSecret();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error:
        "بوابة الأمان غير مفعّلة: يرجى إعداد MONITORING_WEBHOOK_SECRET أو DASHBOARD_SECRET في متغيرات البيئة.",
    };
  }

  const candidate = input.trim();
  if (!candidate) {
    return { ok: false, status: 400, error: "يرجى إدخال رمز الدخول أولاً." };
  }

  if (!safeSecretEqual(secret, candidate)) {
    return { ok: false, status: 401, error: "رمز الدخول غير صحيح. حاول مرة أخرى." };
  }

  return { ok: true };
}

export function createDashboardSessionToken(
  nowMs: number = Date.now()
): { token: string; expiresAt: string; expUnix: number } | null {
  const secret = getDashboardSecret();
  if (!secret) return null;

  const expUnix = Math.floor(nowMs / 1000) + DASHBOARD_SESSION_TTL_SECONDS;
  const payload = `admin:${expUnix}`;
  const signature = signPayload(payload, secret);

  return {
    token: `${payload}.${signature}`,
    expiresAt: new Date(expUnix * 1000).toISOString(),
    expUnix,
  };
}

export function verifyDashboardSessionToken(
  token: string | null | undefined,
  nowMs: number = Date.now()
): DashboardSession | null {
  const secret = getDashboardSecret();
  // Fail closed whenever no dashboard secret is configured
  if (!secret) return null;

  const raw = (token || "").trim();
  if (!raw) return null;

  const parts = raw.split(".");
  if (parts.length !== 2) return null;

  const [payload, providedSig] = parts;
  if (!payload || !providedSig || !/^[a-f0-9]{64}$/i.test(providedSig)) {
    return null;
  }

  const match = /^admin:(\d+)$/.exec(payload);
  if (!match) return null;

  const expUnix = Number.parseInt(match[1], 10);
  const nowUnix = Math.floor(nowMs / 1000);
  if (!Number.isFinite(expUnix) || expUnix <= nowUnix) {
    return null;
  }

  const expectedSig = signPayload(payload, secret);
  if (!safeSecretEqual(expectedSig, providedSig.toLowerCase())) {
    return null;
  }

  return {
    authenticated: true,
    role: "admin",
    expUnix,
    expiresAt: new Date(expUnix * 1000).toISOString(),
  };
}

export function getDashboardCookieOptions(clear = false): {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: string;
  maxAge: number;
  expires?: Date;
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: clear ? 0 : DASHBOARD_SESSION_TTL_SECONDS,
    ...(clear ? { expires: new Date(0) } : {}),
  };
}

export async function getDashboardSession(): Promise<DashboardSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(DASHBOARD_COOKIE_NAME)?.value;
  return verifyDashboardSessionToken(token);
}

export async function requireDashboardSession(options: { mode: "redirect" }): Promise<DashboardSession>;
export async function requireDashboardSession(options?: {
  mode?: "api";
}): Promise<DashboardApiAuthResult>;
export async function requireDashboardSession(options?: {
  mode?: "api" | "redirect";
}): Promise<DashboardSession | DashboardApiAuthResult> {
  const session = await getDashboardSession();

  if (options?.mode === "redirect") {
    if (!session) {
      redirect("/dashboard/login");
    }
    return session;
  }

  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "غير مصرح — يرجى تسجيل الدخول للوحة العمليات." },
        { status: 401 }
      ),
    };
  }

  return { ok: true, session };
}
