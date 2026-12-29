import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export function safeSecretEqual(expected: string, actual: string): boolean {
  const a = createHash("sha256").update(expected, "utf8").digest();
  const b = createHash("sha256").update(actual, "utf8").digest();
  return timingSafeEqual(a, b);
}

/**
 * Verifies internal monitoring/cron requests.
 * Fails closed when NODE_ENV === "production" and no secret is configured.
 */
export function isAuthorizedMonitoringRequest(
  req: NextRequest,
  options?: { allowQuerySecret?: boolean; extraEnvKeys?: string[] }
): boolean {
  const candidates: string[] = [];
  for (const key of options?.extraEnvKeys || []) {
    const val = (process.env[key] || "").trim();
    if (val) candidates.push(val);
  }
  const monSecret = (process.env.MONITORING_WEBHOOK_SECRET || "").trim();
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (monSecret) candidates.push(monSecret);
  if (cronSecret) candidates.push(cronSecret);

  if (candidates.length === 0) {
    return process.env.NODE_ENV !== "production";
  }

  const providedValues: string[] = [];
  const headerMon = (req.headers.get("x-monitoring-secret") || "").trim();
  const headerShip = (req.headers.get("x-shipping-secret") || "").trim();
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (headerMon) providedValues.push(headerMon);
  if (headerShip) providedValues.push(headerShip);
  if (bearer) providedValues.push(bearer);

  if (options?.allowQuerySecret) {
    const querySecret = (req.nextUrl.searchParams.get("secret") || "").trim();
    if (querySecret) providedValues.push(querySecret);
  }

  for (const expected of candidates) {
    for (const actual of providedValues) {
      if (safeSecretEqual(expected, actual)) return true;
    }
  }

  return false;
}
