import { logAiUsage, parseHeaderInt } from "./usage";

export type ProviderId = "cerebras" | "nvidia" | "gemini" | "groq" | "mistral";

export interface OpenAIToolCall {
  id: string;
  function: { name: string; arguments: string };
}

export interface OpenAICompatResult {
  text: string;
  toolCalls: OpenAIToolCall[];
  rawMessage: Record<string, unknown>;
}

export const PROVIDER_ENDPOINTS = {
  cerebras: "https://api.cerebras.ai/v1",
  nvidia: "https://integrate.api.nvidia.com/v1",
  groq: "https://api.groq.com/openai/v1",
  mistral: "https://api.mistral.ai/v1",
} as const;

export function getModelConfig() {
  return {
    // Groq (مجاني وشغال: qwen3.8-27b + gpt-oss-120b + gpt-oss-20b + whisper-large-v3)
    groqPrimary: process.env.GROQ_PRIMARY_MODEL?.trim() || "qwen/qwen3.8-27b",
    groqSmart: process.env.GROQ_SMART_MODEL?.trim() || "openai/gpt-oss-120b",
    groqFast: process.env.GROQ_FAST_MODEL?.trim() || "openai/gpt-oss-20b",
    groqWhisper: process.env.GROQ_WHISPER_MODEL?.trim() || "whisper-large-v3",

    // NVIDIA NIM (مجاني وشغال: qwen4-35b-a3b + nemotron super-vl + bolt-e4b + lightning + ultra-550b)
    nvidiaQwen: process.env.NVIDIA_QWEN_MODEL?.trim() || "qwen/qwen4-35b-a3b",
    nvidiaAgent: process.env.NVIDIA_AGENT_MODEL?.trim() || "nvidia/nemotron-3.5-super-vl-120b-a12b",
    nvidiaClassifier: process.env.NVIDIA_CLASSIFIER_MODEL?.trim() || "nvidia/nemotron-3.5-bolt-e4b",
    nvidiaFast: process.env.NVIDIA_FAST_MODEL?.trim() || "nvidia/nemotron-3.5-lightning-30b-a3b",
    nvidiaUltra: process.env.NVIDIA_ULTRA_MODEL?.trim() || "nvidia/nemotron-3-ultra-550b-a55b",

    // Google AI Studio (مخصص للفويس نوتس + احتياطي طوارئ)
    geminiVoice: process.env.GEMINI_VOICE_MODEL?.trim() || "gemini-3.5-flash-lite",
    geminiFast: process.env.GEMINI_FAST_MODEL?.trim() || "gemini-3.5-flash-lite",
    geminiPro: process.env.GEMINI_PRO_MODEL?.trim() || "gemini-pro-latest",

    // Mistral (معطّل افتراضياً بسبب HTTP 402 إلا لو فعّلت MISTRAL_ENABLED=true)
    mistralFallback: process.env.MISTRAL_FALLBACK_MODEL?.trim() || "mistral-small-latest",
  };
}

export function getProviderKey(provider: ProviderId): string | null {
  if (provider === "mistral" && process.env.MISTRAL_ENABLED !== "true") return null;
  const map: Record<ProviderId, string | undefined> = {
    cerebras: process.env.CEREBRAS_API_KEY,
    nvidia: process.env.NVIDIA_API_KEY,
    gemini: process.env.GEMINI_API_KEY,
    groq: process.env.GROQ_API_KEY,
    mistral: process.env.MISTRAL_API_KEY,
  };
  const val = map[provider]?.trim();
  return val ? val : null;
}

export function stripThinkingTags(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/gi, "")
    .trim();
}

export async function callOpenAICompat(params: {
  provider: Exclude<ProviderId, "gemini">;
  model: string;
  role?: string;
  messages: Array<Record<string, unknown>>;
  tools?: Array<Record<string, unknown>>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<OpenAICompatResult> {
  const apiKey = getProviderKey(params.provider);
  if (!apiKey) {
    throw new Error(`Missing API key for ${params.provider}`);
  }

  const started = Date.now();
  const baseUrl = PROVIDER_ENDPOINTS[params.provider];
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    temperature: params.temperature ?? 0.3,
  };

  if (params.maxTokens) body.max_tokens = params.maxTokens;
  if (params.tools && params.tools.length > 0) {
    body.tools = params.tools;
    body.tool_choice = "auto";
  }

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(params.timeoutMs ?? 14000),
    });

    const limitReq = parseHeaderInt(res.headers.get("x-ratelimit-limit-requests"));
    const remReq = parseHeaderInt(res.headers.get("x-ratelimit-remaining-requests"));
    const limitTok = parseHeaderInt(res.headers.get("x-ratelimit-limit-tokens"));
    const remTok = parseHeaderInt(res.headers.get("x-ratelimit-remaining-tokens"));

    if (!res.ok) {
      const errText = (await res.text()).slice(0, 220);
      void logAiUsage({
        provider: params.provider,
        model: params.model,
        role: params.role || "general",
        latencyMs: Date.now() - started,
        ok: false,
        limitRequests: limitReq,
        remainingRequests: remReq,
        limitTokens: limitTok,
        remainingTokens: remTok,
      });
      throw new Error(`${params.provider} (${params.model}) HTTP ${res.status}: ${errText}`);
    }

    const data = await res.json();
    const usage = data.usage || {};
    void logAiUsage({
      provider: params.provider,
      model: params.model,
      role: params.role || "general",
      promptTokens: Number(usage.prompt_tokens || 0),
      completionTokens: Number(usage.completion_tokens || 0),
      totalTokens: Number(usage.total_tokens || 0),
      latencyMs: Date.now() - started,
      ok: true,
      limitRequests: limitReq,
      remainingRequests: remReq,
      limitTokens: limitTok,
      remainingTokens: remTok,
    });

    const rawMessage = (data.choices?.[0]?.message || {}) as Record<string, unknown>;
    const rawContent = typeof rawMessage.content === "string" ? rawMessage.content : "";
    const text = stripThinkingTags(rawContent);
    const toolCalls = Array.isArray(rawMessage.tool_calls)
      ? (rawMessage.tool_calls as OpenAIToolCall[])
      : [];

    return { text, toolCalls, rawMessage };
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      void logAiUsage({
        provider: params.provider,
        model: params.model,
        role: params.role || "general",
        latencyMs: Date.now() - started,
        ok: false,
      });
    }
    throw err;
  }
}

export async function callGoogleAI(params: {
  model: string;
  role?: string;
  system: string;
  user: string;
  temperature?: number;
  timeoutMs?: number;
}): Promise<string> {
  const apiKey = getProviderKey("gemini");
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY");

  const started = Date.now();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${params.model}:generateContent?key=${apiKey}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: params.system }] },
      contents: [{ role: "user", parts: [{ text: params.user }] }],
      generationConfig: { temperature: params.temperature ?? 0.25 },
    }),
    signal: AbortSignal.timeout(params.timeoutMs ?? 14000),
  });

  if (!res.ok) {
    void logAiUsage({
      provider: "gemini",
      model: params.model,
      role: params.role || "general",
      latencyMs: Date.now() - started,
      ok: false,
    });
    throw new Error(`GoogleAI (${params.model}) HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
  }

  const data = await res.json();
  const meta = data.usageMetadata || {};
  void logAiUsage({
    provider: "gemini",
    model: params.model,
    role: params.role || "general",
    promptTokens: Number(meta.promptTokenCount || 0),
    completionTokens: Number(meta.candidatesTokenCount || 0),
    totalTokens: Number(meta.totalTokenCount || 0),
    latencyMs: Date.now() - started,
    ok: true,
  });

  const parts = (data.candidates?.[0]?.content?.parts || []) as Array<{ text?: string }>;
  const text = parts.map((p) => p.text || "").join("\n").trim();
  if (!text) throw new Error(`GoogleAI (${params.model}) returned empty response`);
  return text;
}

export async function listOpenAICompatModels(
  provider: Exclude<ProviderId, "gemini">
): Promise<string[]> {
  const apiKey = getProviderKey(provider);
  if (!apiKey) return [];
  try {
    const res = await fetch(`${PROVIDER_ENDPOINTS[provider]}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data.data) ? data.data : [];
    return list.map((m: { id?: string }) => String(m.id || "")).filter(Boolean).sort();
  } catch {
    return [];
  }
}