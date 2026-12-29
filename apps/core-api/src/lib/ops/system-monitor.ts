import { checkAllSites } from "../sites";

export interface SiteHealth {
  name: string;
  url: string;
  ok: boolean;
  status: number;
  latencyMs: number;
  warnings: string[];
  error?: string;
}

export interface ResourceHealth {
  name: string;
  ok: boolean;
  usedLabel: string;
  percentUsed: number | null;
  alert: boolean;
  details: string;
}

export interface ModelProviderHealth {
  provider: string;
  configured: boolean;
  ok: boolean;
  status: number;
  latencyMs: number;
  modelsCount?: number;
  note: string;
}

export interface FullSystemStatusReport {
  checkedAt: string;
  hasAlerts: boolean;
  alerts: string[];
  sites: SiteHealth[];
  resources: ResourceHealth[];
  opsSummary: string;
}

export interface ModelsRadarReport {
  checkedAt: string;
  healthyCount: number;
  configuredCount: number;
  providers: ModelProviderHealth[];
  alerts: string[];
}

function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return { url, key };
}

async function checkVercelResource(): Promise<ResourceHealth> {
  const token = (process.env.VERCEL_TOKEN || "").trim();
  const teamId = (process.env.VERCEL_TEAM_ID || "").trim();
  const teamQuery = teamId ? `&teamId=${encodeURIComponent(teamId)}` : "";

  if (!token) {
    return {
      name: "Vercel Hosting",
      ok: true,
      usedLabel: "بدون VERCEL_TOKEN",
      percentUsed: null,
      alert: false,
      details: "أضف VERCEL_TOKEN في Vercel لتفعيل مراقبة كل مشاريعك وعمليات النشر والـ Builds",
    };
  }

  try {
    const headers = { Authorization: `Bearer ${token}` };
    const since24h = Date.now() - 24 * 60 * 60 * 1000;

    const [projRes, depRes] = await Promise.all([
      fetch(`https://api.vercel.com/v9/projects?limit=20${teamQuery}`, {
        headers,
        signal: AbortSignal.timeout(8000),
      }),
      fetch(`https://api.vercel.com/v6/deployments?limit=100&since=${since24h}${teamQuery}`, {
        headers,
        signal: AbortSignal.timeout(8000),
      }),
    ]);

    if (!projRes.ok) {
      return {
        name: "Vercel Hosting",
        ok: false,
        usedLabel: `HTTP ${projRes.status}`,
        percentUsed: null,
        alert: true,
        details: "تعذّر الاتصال بـ Vercel API — راجع صلاحية VERCEL_TOKEN",
      };
    }

    const projData = (await projRes.json()) as {
      projects?: Array<{
        name: string;
        targets?: { production?: { readyState?: string; url?: string } };
      }>;
    };
    const depData = depRes.ok
      ? ((await depRes.json()) as { deployments?: Array<{ state?: string; name?: string }> })
      : { deployments: [] };

    const projects = projData.projects || [];
    const dailyDeps = depData.deployments?.length ?? 0;
    const dailyLimit = 100; // Vercel Hobby limit: 100 deployments / 24h
    const pct = Math.round((dailyDeps / dailyLimit) * 1000) / 10;

    // فلترة لمشاريعك النشطة فقط (تجاهل المشاريع القديمة التجريبية مثل paddle-apps و mn-akher)
    const customFilter = (process.env.VERCEL_MONITORED_PROJECTS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const activeProjects = projects.filter((p) => {
      const n = p.name.toLowerCase();
      if (customFilter.length > 0) return customFilter.some((f) => n.includes(f));
      return /(core-api|ace-gear|elixir)/i.test(n);
    });
    const monitored = activeProjects.length > 0 ? activeProjects : projects;

    const failedProjects = monitored
      .filter((p) => p.targets?.production?.readyState === "ERROR")
      .map((p) => p.name);

    const projectSummary = monitored
      .slice(0, 5)
      .map((p) => {
        const st = p.targets?.production?.readyState || "UNKNOWN";
        const icon = st === "READY" ? "✅" : st === "ERROR" ? "🔴" : "🟡";
        return `${icon}${p.name}`;
      })
      .join(" | ");

    const hasAlert = failedProjects.length > 0 || pct >= 75;
    const details =
      failedProjects.length > 0
        ? `مشاريع بها Build فاشل: ${failedProjects.join(", ")} | ${projectSummary}`
        : `المشاريع (${projects.length}): ${projectSummary || "لا يوجد"}`;

    return {
      name: "Vercel Hosting",
      ok: failedProjects.length === 0,
      usedLabel: `${dailyDeps} / ${dailyLimit} نشر اليوم (${pct}%)`,
      percentUsed: pct,
      alert: hasAlert,
      details,
    };
  } catch (err) {
    return {
      name: "Vercel Hosting",
      ok: false,
      usedLabel: "خطأ اتصال",
      percentUsed: null,
      alert: true,
      details: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkSupabaseResource(): Promise<ResourceHealth> {
  const { url, key } = getSupabaseEnv();
  if (!url || !key) {
    return {
      name: "Supabase DB",
      ok: false,
      usedLabel: "غير مربوط",
      percentUsed: null,
      alert: true,
      details: "مفاتيح SUPABASE_URL أو SUPABASE_SERVICE_ROLE_KEY ناقصة",
    };
  }

  const start = Date.now();
  try {
    const rpcRes = await fetch(`${url}/rest/v1/rpc/get_db_health_stats`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(8000),
    });

    if (rpcRes.ok) {
      const data = (await rpcRes.json()) as {
        db_size_mb?: number;
        free_limit_mb?: number;
        social_posts_count?: number;
        social_comments_count?: number;
      };
      const usedMb = Number(data.db_size_mb ?? 0);
      const limitMb = Number(data.free_limit_mb ?? 500);
      const pct = Math.round((usedMb / limitMb) * 1000) / 10;
      const ms = Date.now() - start;
      return {
        name: "Supabase DB",
        ok: true,
        usedLabel: `${usedMb} / ${limitMb} MB (${pct}%)`,
        percentUsed: pct,
        alert: pct >= 75,
        details: `استجابة ${ms}ms | بوستات: ${data.social_posts_count ?? 0} | كومنتات: ${data.social_comments_count ?? 0}`,
      };
    }

    const ping = await fetch(`${url}/rest/v1/social_posts?select=id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    const ms = Date.now() - start;
    return {
      name: "Supabase DB",
      ok: ping.ok,
      usedLabel: ping.ok ? "متصل (شغّل 002_ops_monitoring_rpc.sql لقراءة الـ MB)" : `HTTP ${ping.status}`,
      percentUsed: null,
      alert: !ping.ok,
      details: `استجابة ${ms}ms`,
    };
  } catch (err) {
    return {
      name: "Supabase DB",
      ok: false,
      usedLabel: "فشل الاتصال",
      percentUsed: null,
      alert: true,
      details: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkCloudinaryResource(): Promise<ResourceHealth> {
  const cloud = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const key = (process.env.CLOUDINARY_API_KEY || "").trim();
  const secret = (process.env.CLOUDINARY_API_SECRET || "").trim();

  if (!cloud || !key || !secret) {
    return {
      name: "Cloudinary Media",
      ok: false,
      usedLabel: "غير مربوط على Vercel",
      percentUsed: null,
      alert: true,
      details: "أضف CLOUDINARY_CLOUD_NAME و API_KEY و API_SECRET في Vercel",
    };
  }

  try {
    const auth = "Basic " + Buffer.from(`${key}:${secret}`).toString("base64");
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/usage`, {
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        name: "Cloudinary Media",
        ok: false,
        usedLabel: `HTTP ${res.status}`,
        percentUsed: null,
        alert: true,
        details: "تعذّر قراءة الاستهلاك من Cloudinary",
      };
    }
    const u = (await res.json()) as {
      plan?: string;
      credits?: { usage?: number; limit?: number; used_percent?: number };
      storage?: { usage?: number };
      bandwidth?: { usage?: number };
      objects?: { usage?: number };
    };
    const used = Number(u.credits?.usage ?? 0);
    const limit = Number(u.credits?.limit ?? 25);
    const pct = Number(u.credits?.used_percent ?? Math.round((used / limit) * 1000) / 10);
    const storageMb = Math.round(((u.storage?.usage ?? 0) / (1024 * 1024)) * 10) / 10;
    const bwMb = Math.round(((u.bandwidth?.usage ?? 0) / (1024 * 1024)) * 10) / 10;
    return {
      name: "Cloudinary Media",
      ok: true,
      usedLabel: `${used.toFixed(2)} / ${limit} Credits (${pct}%)`,
      percentUsed: pct,
      alert: pct >= 75,
      details: `خطة ${u.plan || "Free"} | ملفات: ${u.objects?.usage ?? 0} | مساحة: ${storageMb}MB | ترافيك: ${bwMb}MB`,
    };
  } catch (err) {
    return {
      name: "Cloudinary Media",
      ok: false,
      usedLabel: "خطأ اتصال",
      percentUsed: null,
      alert: true,
      details: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkGithubActionsResource(): Promise<ResourceHealth> {
  const token = (process.env.GITHUB_TOKEN || "").trim();
  const repo = (process.env.GITHUB_REPO || "joesefx22/ai-commerce-os").trim();
  const owner = repo.split("/")[0];

  if (!token) {
    return {
      name: "GitHub Actions",
      ok: true,
      usedLabel: "بدون GITHUB_TOKEN",
      percentUsed: null,
      alert: false,
      details: "أضف GITHUB_TOKEN في Vercel لتفعيل عدّاد الدقائق وأمر /make_reel",
    };
  }

  try {
    const billRes = await fetch(`https://api.github.com/users/${owner}/settings/billing/actions`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(8000),
    });

    if (billRes.ok) {
      const b = (await billRes.json()) as { total_minutes_used?: number; included_minutes?: number };
      const used = Number(b.total_minutes_used ?? 0);
      const limit = Number(b.included_minutes ?? 2000);
      const pct = Math.round((used / Math.max(1, limit)) * 1000) / 10;
      return {
        name: "GitHub Actions",
        ok: true,
        usedLabel: `${used} / ${limit} دقيقة (${pct}%)`,
        percentUsed: pct,
        alert: pct >= 75,
        details: `الريبو: ${repo}`,
      };
    }

    const runsRes = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=5`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(8000),
    });
    if (runsRes.ok) {
      const r = (await runsRes.json()) as {
        total_count?: number;
        workflow_runs?: Array<{ name?: string; conclusion?: string; status?: string }>;
      };
      const last = r.workflow_runs?.[0];
      return {
        name: "GitHub Actions",
        ok: true,
        usedLabel: `متصل (${r.total_count ?? 0} تشغيل)`,
        percentUsed: null,
        alert: false,
        details: last ? `آخر تشغيل: ${last.name} (${last.conclusion || last.status})` : "لا توجد تشغيلات بعد",
      };
    }

    return {
      name: "GitHub Actions",
      ok: false,
      usedLabel: `HTTP ${runsRes.status}`,
      percentUsed: null,
      alert: true,
      details: "راجع صلاحيات GITHUB_TOKEN",
    };
  } catch (err) {
    return {
      name: "GitHub Actions",
      ok: false,
      usedLabel: "خطأ اتصال",
      percentUsed: null,
      alert: true,
      details: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runFullSystemStatus(): Promise<FullSystemStatusReport> {
  const [rawSites, vercelRes, supabaseRes, cloudinaryRes, githubRes] = await Promise.all([
    checkAllSites().catch(() => []),
    checkVercelResource(),
    checkSupabaseResource(),
    checkCloudinaryResource(),
    checkGithubActionsResource(),
  ]);

  const sites: SiteHealth[] = rawSites.map((r) => ({
    name: r.site.name,
    url: r.site.url,
    ok: r.ok,
    status: r.status,
    latencyMs: r.latencyMs,
    warnings: r.warnings || [],
    error: r.error,
  }));

  const resources = [vercelRes, supabaseRes, cloudinaryRes, githubRes];
  const alerts: string[] = [];

  for (const s of sites) {
    if (!s.ok) alerts.push(`🔴 السيرفر واقع: ${s.name} (HTTP ${s.status})`);
    else if (s.latencyMs > 3500) alerts.push(`🟡 بطء في ${s.name} (${s.latencyMs}ms)`);
  }
  for (const r of resources) {
    if (r.alert) alerts.push(`⚠️ تنبيه مورد ${r.name}: ${r.usedLabel}`);
  }

  const metaReady = Boolean((process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || "").trim());
  const bostaReady = Boolean((process.env.BOSTA_API_KEY || "").trim());
  const jtReady = Boolean((process.env.JT_API_KEY || "").trim());
  const csMode = process.env.CS_AGENT_MODE || "approval";
  const opsSummary = `Meta: ${metaReady ? "✅ متصل" : "⏳ مؤجّل"} | Bosta: ${bostaReady ? "✅" : "⏳"} | J&T: ${jtReady ? "✅" : "⏳"} | وضع الرد: ${csMode}`;

  return {
    checkedAt: new Date().toISOString(),
    hasAlerts: alerts.length > 0,
    alerts,
    sites,
    resources,
    opsSummary,
  };
}

async function probeOpenAiCompatible(
  provider: string,
  apiKey: string | undefined,
  modelsUrl: string
): Promise<ModelProviderHealth> {
  const key = (apiKey || "").trim();
  if (!key) {
    return { provider, configured: false, ok: false, status: 0, latencyMs: 0, note: "المفتاح غير مضاف" };
  }
  const start = Date.now();
  try {
    const res = await fetch(modelsUrl, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    const ms = Date.now() - start;
    if (!res.ok) {
      return {
        provider,
        configured: true,
        ok: false,
        status: res.status,
        latencyMs: ms,
        note: res.status === 429 ? "Rate Limit" : `HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as { data?: unknown[] };
    return {
      provider,
      configured: true,
      ok: true,
      status: res.status,
      latencyMs: ms,
      modelsCount: Array.isArray(data.data) ? data.data.length : undefined,
      note: `شغال (${ms}ms)`,
    };
  } catch (err) {
    return {
      provider,
      configured: true,
      ok: false,
      status: 0,
      latencyMs: Date.now() - start,
      note: err instanceof Error ? err.message : "Timeout",
    };
  }
}

async function probeGemini(): Promise<ModelProviderHealth> {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) {
    return { provider: "Google Gemini (LLM + TTS)", configured: false, ok: false, status: 0, latencyMs: 0, note: "المفتاح غير مضاف" };
  }
  const start = Date.now();
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}`, {
      signal: AbortSignal.timeout(8000),
    });
    const ms = Date.now() - start;
    if (!res.ok) {
      return {
        provider: "Google Gemini (LLM + TTS)",
        configured: true,
        ok: false,
        status: res.status,
        latencyMs: ms,
        note: res.status === 429 ? "Rate Limit" : `HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const ttsReady = (data.models || []).some((m) => /tts/i.test(String(m.name || "")));
    return {
      provider: "Google Gemini (LLM + TTS)",
      configured: true,
      ok: true,
      status: 200,
      latencyMs: ms,
      modelsCount: data.models?.length,
      note: `شغال (${ms}ms) | TTS: ${ttsReady ? "متاح ✅" : "غير ظاهر"}`,
    };
  } catch (err) {
    return {
      provider: "Google Gemini (LLM + TTS)",
      configured: true,
      ok: false,
      status: 0,
      latencyMs: Date.now() - start,
      note: err instanceof Error ? err.message : "Timeout",
    };
  }
}

export async function runModelsRadar(): Promise<ModelsRadarReport> {
  const providers = await Promise.all([
    probeGemini(),
    probeOpenAiCompatible("Groq (LLM + Whisper)", process.env.GROQ_API_KEY, "https://api.groq.com/openai/v1/models"),
    probeOpenAiCompatible("Cerebras", process.env.CEREBRAS_API_KEY, "https://api.cerebras.ai/v1/models"),
    probeOpenAiCompatible("NVIDIA NIM", process.env.NVIDIA_API_KEY, "https://integrate.api.nvidia.com/v1/models"),
    probeOpenAiCompatible("OpenRouter", process.env.OPENROUTER_API_KEY, "https://openrouter.ai/api/v1/models"),
    probeOpenAiCompatible("Mistral", process.env.MISTRAL_API_KEY, "https://api.mistral.ai/v1/models"),
  ]);

  const configured = providers.filter((p) => p.configured);
  const healthy = configured.filter((p) => p.ok);
  const alerts = configured
    .filter((p) => !p.ok)
    .map((p) => `🔴 مزوّد AI واقع: ${p.provider} (${p.note})`);

  return {
    checkedAt: new Date().toISOString(),
    healthyCount: healthy.length,
    configuredCount: configured.length,
    providers,
    alerts,
  };
}

export function formatSystemStatusTelegram(report: FullSystemStatusReport): string {
  const lines: string[] = [
    `🖥️ تقرير السيرفرات والمساحة — AI Commerce OS`,
    `الحالة العامة: ${report.hasAlerts ? "⚠️ فيه تنبيهات محتاجة انتباه" : "✅ كل الأنظمة مستقرة"}`,
    `⚙️ الربط: ${report.opsSummary}`,
    "",
    "🌐 السيرفرات والمواقع:",
  ];
  for (const s of report.sites) {
    lines.push(`${s.ok ? "✅" : "🔴"} ${s.name}: HTTP ${s.status} (${s.latencyMs}ms)`);
  }
  lines.push("", "💾 الموارد والمساحة المجانية:");
  for (const r of report.resources) {
    const icon = !r.ok ? "🔴" : r.alert ? "🟡" : "✅";
    lines.push(`${icon} ${r.name}: ${r.usedLabel}`);
    lines.push(`   ↳ ${r.details}`);
  }
  if (report.alerts.length > 0) {
    lines.push("", "🚨 تنبيهات فورية:", ...report.alerts);
  }
  return lines.join("\n");
}

export function formatModelsRadarTelegram(report: ModelsRadarReport): string {
  const lines: string[] = [
    `🤖 رادار موديلات الذكاء الاصطناعي (${report.healthyCount}/${report.configuredCount} شغالين)`,
    "",
  ];
  for (const p of report.providers) {
    if (!p.configured) {
      lines.push(`⚪ ${p.provider}: غير مفعّل`);
    } else {
      lines.push(`${p.ok ? "✅" : "🔴"} ${p.provider}: ${p.note}${p.modelsCount ? ` (${p.modelsCount} موديل)` : ""}`);
    }
  }
  lines.push("", "💡 استخدم /usage لمتابعة الاستهلاك اليومي و /test_models لاختبار سرعة الرد الفعلي.");
  return lines.join("\n");
}