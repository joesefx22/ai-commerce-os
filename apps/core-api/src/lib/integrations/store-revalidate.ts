export interface RevalidateAceGearInput {
  event: string;
  tags?: string[];
  paths?: string[];
  productSlugs?: string[];
}

export interface RevalidateAceGearResult {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  error?: string;
}

/**
 * Extracts the clean origin (scheme + host + optional port) from ACE_GEAR_STORE_URL
 * even if the configured env var includes a locale path like `/ar` or `/en`.
 */
export function getAceGearStoreOrigin(): string {
  const raw = (process.env.ACE_GEAR_STORE_URL || "").trim();
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/(ar|en)\/?$/i, "").replace(/\/+$/, "");
  }
}

export function getAceGearAdminUrl(): string {
  const origin = getAceGearStoreOrigin();
  return origin ? `${origin}/admin` : "";
}

function uniqueNonEmpty(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const val = raw.trim();
    if (val && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

function sanitizeSlug(slug: string): string {
  return slug.trim().replace(/^\/+|\/+$/g, "");
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function revalidateAceGearStore(
  input: RevalidateAceGearInput
): Promise<RevalidateAceGearResult> {
  const origin = getAceGearStoreOrigin();
  const secret = (process.env.REVALIDATE_SECRET || "").trim();

  if (!origin || !secret) {
    console.warn(
      `[store-revalidate] Skipped (${input.event}): missing ${!origin ? "ACE_GEAR_STORE_URL" : ""}${
        !origin && !secret ? " and " : ""
      }${!secret ? "REVALIDATE_SECRET" : ""}`
    );
    return { ok: false, skipped: true };
  }

  const cleanSlugs = uniqueNonEmpty((input.productSlugs || []).map(sanitizeSlug));

  const tags = uniqueNonEmpty([
    "products-list",
    "bootstrap",
    ...cleanSlugs.map((slug) => `products-${slug}`),
    ...(input.tags || []),
  ]);

  const paths = uniqueNonEmpty([
    "/ar",
    "/en",
    ...cleanSlugs.map((slug) => `/ar/product/${slug}`),
    ...(input.paths || []),
  ]);

  const endpoint = `${origin}/api/revalidate`;
  const payload = JSON.stringify({
    event: input.event,
    tags,
    paths,
  });

  let lastError = "Unknown revalidation failure";
  let lastStatus: number | undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: payload,
        signal: AbortSignal.timeout(8000),
      });

      lastStatus = res.status;
      if (res.ok) {
        return { ok: true, status: res.status };
      }

      const bodyText = await res.text().catch(() => "");
      lastError = `HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 140)}` : ""}`;

      // Do not retry 4xx client/auth errors
      if (res.status >= 400 && res.status < 500) {
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt === 0) {
      await sleep(300);
    }
  }

  console.warn(`[store-revalidate] Failed (${input.event}): ${lastError}`);
  return { ok: false, status: lastStatus, error: lastError };
}
