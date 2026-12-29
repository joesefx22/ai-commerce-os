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
  speedGrade: "ممتاز" | "متوسط" | "بطيء";
  title: string;
  sizeKb: number;
  vercelCache: string;
  warnings: string[];
  error?: string;
}

const DEFAULT_ACE_GEAR_STORE_URL = "https://ace-gear-store-3vk1.vercel.app/ar";
const DEFAULT_AM_ELIXIR_URL = "https://a-m-elixir.vercel.app/";

export function getMonitoredSites(): MonitoredSite[] {
  const aceGearUrl = (process.env.ACE_GEAR_STORE_URL || "").trim() || DEFAULT_ACE_GEAR_STORE_URL;
  const amElixirUrl = (process.env.AM_ELIXIR_STORE_URL || "").trim() || DEFAULT_AM_ELIXIR_URL;

  return [
    {
      id: "ace-gear-store",
      name: "Ace Gear Store",
      url: aceGearUrl,
      stackHint: "Next.js + Payload CMS + Supabase on Vercel",
    },
    {
      id: "am-elixir",
      name: "A&M Elixir",
      url: amElixirUrl,
      stackHint: "Perfume Landing Page on Vercel",
    },
  ];
}

export const MONITORED_SITES: MonitoredSite[] = getMonitoredSites();

const CRASH_SIGNATURES = [
  "FUNCTION_INVOCATION_FAILED",
  "500: INTERNAL_SERVER_ERROR",
  "Application error: a server-side exception",
  "NEXT_HTTP_ERROR_FALLBACK;404",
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
    const sizeKb = Math.round((Buffer.byteLength(html, "utf8") / 1024) * 10) / 10;
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch
      ? titleMatch[1].replace(/\s+/g, " ").replace(/&amp;/g, "&").trim().slice(0, 60)
      : "بدون عنوان";
    const vercelCache = res.headers.get("x-vercel-cache") || "N/A";
    const matchedCrash = CRASH_SIGNATURES.find((sig) => html.includes(sig));

    const speedGrade: "ممتاز" | "متوسط" | "بطيء" =
      latencyMs < 800 ? "ممتاز" : latencyMs < 2000 ? "متوسط" : "بطيء";

    const warnings: string[] = [];
    if (latencyMs >= 2000) warnings.push(`استجابة بطيئة (${latencyMs}ms)`);
    if (vercelCache === "MISS" && latencyMs >= 1500) warnings.push("الصفحة غير مخبأة في الكاش (Cache MISS)");
    if (sizeKb < 1) warnings.push("حجم الصفحة صغير جداً بشكل غير طبيعي");
    if (html.includes("\uFFFD")) warnings.push("يوجد رموز ترميز مكسورة في النص العربي");

    if (!res.ok || matchedCrash) {
      return {
        site,
        ok: false,
        status: res.status,
        latencyMs,
        slow: true,
        speedGrade: "بطيء",
        title,
        sizeKb,
        vercelCache,
        warnings,
        error: matchedCrash ? `عطل في السيرفر: ${matchedCrash}` : `HTTP ${res.status} ${res.statusText}`,
      };
    }

    return {
      site,
      ok: true,
      status: res.status,
      latencyMs,
      slow: latencyMs >= 2000,
      speedGrade,
      title,
      sizeKb,
      vercelCache,
      warnings,
    };
  } catch (err) {
    return {
      site,
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      slow: true,
      speedGrade: "بطيء",
      title: "غير متاح",
      sizeKb: 0,
      vercelCache: "N/A",
      warnings: ["فشل الاتصال بالموقع"],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function checkAllSites(): Promise<SiteCheckResult[]> {
  return Promise.all(getMonitoredSites().map(checkSingleSite));
}
