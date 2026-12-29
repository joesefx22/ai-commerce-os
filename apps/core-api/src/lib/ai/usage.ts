import { getSupabaseAdmin } from "@/lib/db/supabase";

export interface UsageLogEntry {
  provider: string;
  model: string;
  role: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  latencyMs: number;
  ok: boolean;
  limitRequests?: number | null;
  remainingRequests?: number | null;
  limitTokens?: number | null;
  remainingTokens?: number | null;
}

interface QuotaSpec {
  roleAr: string;
  rpm?: number;
  rpd?: number;
  tpd?: number;
}

// الحدود التقديرية للباقات المجانية (تُستبدل تلقائياً بالأرقام الحية عند توفر Rate-Limit Headers مثل Groq)
const KNOWN_QUOTAS: Record<string, QuotaSpec> = {
  "qwen/qwen3.8-27b": { roleAr: "خدمة العملاء اليومية (الأساسي)", rpm: 30, rpd: 1000, tpd: 500000 },
  "openai/gpt-oss-120b": { roleAr: "الإقناع والتسويق (احتياطي ذكي)", rpm: 10, rpd: 1000, tpd: 200000 },
  "openai/gpt-oss-20b": { roleAr: "تصنيف سريع (احتياطي)", rpm: 30, rpd: 1000, tpd: 200000 },
  "whisper-large-v3": { roleAr: "تفريغ الفويس نوتس (احتياطي)", rpm: 20, rpd: 2000 },
  "qwen/qwen4-35b-a3b": { roleAr: "الشكاوى والتسويق وبديل خدمة العملاء", rpm: 40 },
  "nvidia/nemotron-3.5-super-vl-120b-a12b": { roleAr: "الأدوات المتقدمة وفحص الصور/الواجهة", rpm: 40 },
  "nvidia/nemotron-3.5-bolt-e4b": { roleAr: "تصنيف النية وذاكرة العملاء", rpm: 40 },
  "nvidia/nemotron-3.5-lightning-30b-a3b": { roleAr: "توجيه سريع (احتياطي)", rpm: 40 },
  "nvidia/nemotron-3-ultra-550b-a55b": { roleAr: "التحليل الثقيل والتقارير (Actions)", rpm: 40 },
  "gemini-3.5-flash-lite": { roleAr: "الفويس نوتس + احتياطي طوارئ", rpm: 15, rpd: 500 },
  "gemini-3.5-flash": { roleAr: "احتياطي إضافي", rpm: 10, rpd: 250 },
};

export function parseHeaderInt(val: string | null): number | null {
  if (!val) return null;
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : null;
}

export async function logAiUsage(entry: UsageLogEntry): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db) return;
  try {
    const prompt = entry.promptTokens ?? 0;
    const completion = entry.completionTokens ?? 0;
    const total = entry.totalTokens ?? prompt + completion;
    const { error } = await db.from("ops_ai_usage").insert({
      provider: entry.provider,
      model: entry.model,
      role: entry.role,
      prompt_tokens: prompt,
      completion_tokens: completion,
      total_tokens: total,
      latency_ms: Math.round(entry.latencyMs),
      ok: entry.ok,
      limit_requests: entry.limitRequests ?? null,
      remaining_requests: entry.remainingRequests ?? null,
      limit_tokens: entry.limitTokens ?? null,
      remaining_tokens: entry.remainingTokens ?? null,
    });
    if (error) {
      console.error("logAiUsage insert failed:", error.message);
    }
  } catch {
    // التسجيل لا يعطّل مسار العمل أبداً
  }
}

interface UsageRow {
  provider: string;
  model: string;
  role: string;
  total_tokens: number;
  latency_ms: number;
  ok: boolean;
  limit_requests: number | null;
  remaining_requests: number | null;
  limit_tokens: number | null;
  remaining_tokens: number | null;
  created_at: string;
}

export async function buildUsageReport(): Promise<string> {
  const db = getSupabaseAdmin();
  const roleMap = [
    "🗺️ توزيع الموديلات الحالي في 7oksha:",
    "• الردود اليومية والأدوات: nemotron-3.5-super-vl-120b (NIM) -> qwen/qwen3.8-27b (Groq) -> openai/gpt-oss-120b (Groq)",
    "• الشكاوى والإقناع: openai/gpt-oss-120b (Groq) -> nemotron-3.5-super-vl-120b (NIM) -> gemini-3.5-flash-lite (Google)",
    "• التصنيف والذاكرة: qwen/qwen3.8-27b (Groq) -> openai/gpt-oss-20b (Groq)",
    "• الفويس نوتس: gemini-3.5-flash-lite (Google) -> whisper-large-v3 (Groq)",
    "• التسويق والمحتوى: nemotron-3.5-super-vl-120b (NIM) -> openai/gpt-oss-120b (Groq)\n• التحليل الثقيل (Actions): nvidia/nemotron-3-ultra-550b-a55b (NIM)",
  ].join("\n");

  if (!db) {
    return `${roleMap}\n\n❌ قاعدة البيانات غير متصلة لعرض إحصائيات الاستهلاك.`;
  }

  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const since1m = Date.now() - 60 * 1000;

  const { data, error } = await db
    .from("ops_ai_usage")
    .select(
      "provider, model, role, total_tokens, latency_ms, ok, limit_requests, remaining_requests, limit_tokens, remaining_tokens, created_at"
    )
    .gte("created_at", since24h)
    .order("created_at", { ascending: false })
    .limit(1000);

  if (error) {
    return `${roleMap}\n\n❌ تعذّر قراءة جدول ops_ai_usage (تأكد من تشغيل SQL الجدول أولاً):\n${error.message}`;
  }

  const rows = (data || []) as UsageRow[];
  if (rows.length === 0) {
    return `${roleMap}\n\n📊 الاستهلاك خلال آخر 24 ساعة: 0 طلبات مسجلة حتى الآن.\nجرّب /sim_customer أو /campaign وبعدها ابعت /usage تاني.`;
  }

  type Agg = {
    provider: string;
    model: string;
    calls24h: number;
    calls1m: number;
    errors: number;
    tokens24h: number;
    latencySum: number;
    roles: Set<string>;
    latestLimitReq: number | null;
    latestRemReq: number | null;
    latestLimitTok: number | null;
    latestRemTok: number | null;
  };

  const map = new Map<string, Agg>();
  for (const r of rows) {
    const key = `${r.provider}:${r.model}`;
    let agg = map.get(key);
    if (!agg) {
      agg = {
        provider: r.provider,
        model: r.model,
        calls24h: 0,
        calls1m: 0,
        errors: 0,
        tokens24h: 0,
        latencySum: 0,
        roles: new Set<string>(),
        latestLimitReq: r.limit_requests,
        latestRemReq: r.remaining_requests,
        latestLimitTok: r.limit_tokens,
        latestRemTok: r.remaining_tokens,
      };
      map.set(key, agg);
    }
    agg.calls24h += 1;
    if (new Date(r.created_at).getTime() >= since1m) agg.calls1m += 1;
    if (!r.ok) agg.errors += 1;
    agg.tokens24h += Number(r.total_tokens || 0);
    agg.latencySum += Number(r.latency_ms || 0);
    agg.roles.add(r.role);
  }

  const lines: string[] = [];
  for (const a of map.values()) {
    const spec = KNOWN_QUOTAS[a.model];
    const avgMs = Math.round(a.latencySum / Math.max(1, a.calls24h));

    let quotaLine = "";
    if (a.latestLimitReq && a.latestRemReq !== null) {
      const used = Math.max(0, a.latestLimitReq - a.latestRemReq);
      const pct = ((used / a.latestLimitReq) * 100).toFixed(1);
      quotaLine = `الحد الحي من المنصة: استهلاك ${pct}% (${used}/${a.latestLimitReq} طلب)`;
      if (a.latestLimitTok && a.latestRemTok !== null) {
        const usedT = Math.max(0, a.latestLimitTok - a.latestRemTok);
        const pctT = ((usedT / a.latestLimitTok) * 100).toFixed(1);
        quotaLine += ` | توكنز: ${pctT}%`;
      }
    } else if (spec?.rpd) {
      const pct = ((a.calls24h / spec.rpd) * 100).toFixed(1);
      quotaLine = `تقدير الحد اليومي: ${pct}% (${a.calls24h}/${spec.rpd} طلب | سقف ${spec.rpm ?? "-"} طلب/دقيقة)`;
    } else if (spec?.rpm) {
      const pctMin = ((a.calls1m / spec.rpm) * 100).toFixed(1);
      quotaLine = `بدون سقف يومي ثابت (حد الدقيقة: ${a.calls1m}/${spec.rpm} = ${pctMin}%)`;
    } else {
      quotaLine = `طلبات آخر 24 ساعة: ${a.calls24h}`;
    }

    const errTag = a.errors > 0 ? ` | أخطاء: ${a.errors}` : "";
    lines.push(
      `• ${a.provider}:${a.model}\n  الدور: ${spec?.roleAr || [...a.roles].join(", ")}\n  آخر 24س: ${a.calls24h} طلب | ${a.tokens24h.toLocaleString("en-US")} توكن | سرعة ${avgMs}ms${errTag}\n  ${quotaLine}`
    );
  }

  return `${roleMap}\n\n📊 استهلاك آخر 24 ساعة (إجمالي ${rows.length} طلب):\n\n${lines.join("\n\n")}`;
}