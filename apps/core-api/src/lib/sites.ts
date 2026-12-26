export interface MonitoredSite {
  id: string;
  name: string;
  url: string;
  stackHint: string;
}

export interface SiteCheckResult {
  site: MonitoredSite;
  ok: boolean;
  status: number;
  latencyMs: number;
  slow: boolean;
  error?: string;
}

export const MONITORED_SITES: MonitoredSite[] = [
  {
    id: "ace-gear-store",
    name: "Ace Gear Store",
    url: "https://ace-gear-store-3vk1.vercel.app/ar",
    stackHint: "Next.js + Payload CMS + Supabase on Vercel",
  },
  {
    id: "am-elixir",
    name: "A&M Elixir",
    url: "https://a-m-elixir.vercel.app/",
    stackHint: "Perfume Landing Page on Vercel",
  },
];

const CRASH_SIGNATURES = [
  "FUNCTION_INVOCATION_FAILED",
  "500: INTERNAL_SERVER_ERROR",
  "Application error: a server-side exception",
];

export async function checkSingleSite(site: MonitoredSite): Promise<SiteCheckResult> {
  const started = Date.now();
  try {
    const res = await fetch(site.url, {
      method: "GET",
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
      headers: { "User-Agent": "AICommerceOS-SiteMonitor/1.0" },
    });

    const latencyMs = Date.now() - started;
    const html = await res.text();
    const matchedCrash = CRASH_SIGNATURES.find((sig) => html.includes(sig));

    if (!res.ok || matchedCrash) {
      return {
        site,
        ok: false,
        status: res.status,
        latencyMs,
        slow: latencyMs > 4000,
        error: matchedCrash
          ? `Detected crash signature: ${matchedCrash}`
          : `HTTP ${res.status} ${res.statusText}`,
      };
    }

    return {
      site,
      ok: true,
      status: res.status,
      latencyMs,
      slow: latencyMs > 4000,
    };
  } catch (err) {
    return {
      site,
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      slow: true,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function checkAllSites(): Promise<SiteCheckResult[]> {
  return Promise.all(MONITORED_SITES.map(checkSingleSite));
}
