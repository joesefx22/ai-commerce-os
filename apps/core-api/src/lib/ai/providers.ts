export type ProviderId = "cerebras" | "nvidia" | "gemini" | "groq" | "mistral";

export interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
}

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
    // Cerebras (80% daily ops + smart fallback)
    cerebrasPrimary: process.env.CEREBRAS_PRIMARY_MODEL?.trim() || "qwen-3.8-27b",
    cerebrasSmart: process.env.CEREBRAS_SMART_MODEL?.trim() || "gpt-oss-120b",

    // NVIDIA NIM (escalation, tools/vision, fast routing, async heavy analysis)
    nvidiaDeepseek: process.env.NVIDIA_DEEPSEEK_MODEL?.trim() || "deepseek-ai/deepseek-v4.1-flash",
    nvidiaAgent: process.env.NVIDIA_AGENT_MODEL?.trim() || "nvidia/nemotron-3.5-super-vl-120b-a12b",
    nvidiaFast: process.env.NVIDIA_FAST_MODEL?.trim() || "nvidia/nemotron-3.5-lightning-30b-a3b",
    nvidiaUltra: process.env.NVIDIA_ULTRA_MODEL?.trim() || "nvidia/nemotron-3-ultra-550b-a55b",

    // Google AI Studio (classifier, native voice, fast & pro fallbacks)
    gemmaClassifier: process.env.GEMMA_CLASSIFIER_MODEL?.trim() || "gemma-4-31b-it",
    geminiVoice: process.env.GEMINI_VOICE_MODEL?.trim() || "gemini-3.5-flash-lite",
    geminiFast: process.env.GEMINI_FAST_MODEL?.trim() || "gemini-2.5-flash",
    geminiPro: process.env.GEMINI_PRO_MODEL?.trim() || "gemini-pro-latest",

    // Groq fallback
    groqFast: process.env.GROQ_FAST_MODEL?.trim() || "llama-3.3-70b-versatile",
    groqSmart: process.env.GROQ_SMART_MODEL?.trim() || "openai/gpt-oss-120b",

    // Mistral (non-PII emergency fallback only)
    mistralFallback: process.env.MISTRAL_FALLBACK_MODEL?.trim() || "mistral-small-latest",
  };
}

export function getProviderKey(provider: ProviderId): string | null {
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

export async function callOpenAICompat(params: {
  provider: Exclude<ProviderId, "gemini">;
  model: string;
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

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(params.timeoutMs ?? 12000),
  });

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 220);
    throw new Error(`${params.provider} (${params.model}) HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const rawMessage = (data.choices?.[0]?.message || {}) as Record<string, unknown>;
  const rawContent = rawMessage.content;
  const text =
    typeof rawContent === "string"
      ? rawContent.replace(/<think>[\s\S]*?<\/think>/gi, "").trim()
      : "";
  const toolCalls = Array.isArray(rawMessage.tool_calls)
    ? (rawMessage.tool_calls as OpenAIToolCall[])
    : [];

  return { text, toolCalls, rawMessage };
}

export async function callGoogleAI(params: {
  model: string;
  system: string;
  user: string;
  temperature?: number;
  timeoutMs?: number;
}): Promise<string> {
  const apiKey = getProviderKey("gemini");
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${params.model}:generateContent?key=${apiKey}`;
  const isGemma = params.model.toLowerCase().startsWith("gemma-");

  // موديلات Gemma على AI Studio أحياناً ترفض systemInstruction، فندمج التعليمات بأمان داخل أول رسالة
  const payload: Record<string, unknown> = isGemma
    ? {
        contents: [
          {
            role: "user",
            parts: [{ text: `${params.system}\n\n---\n${params.user}` }],
          },
        ],
        generationConfig: { temperature: params.temperature ?? 0.25 },
      }
    : {
        systemInstruction: { parts: [{ text: params.system }] },
        contents: [{ role: "user", parts: [{ text: params.user }] }],
        generationConfig: { temperature: params.temperature ?? 0.25 },
      };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(params.timeoutMs ?? 12000),
  });

  if (!res.ok) {
    throw new Error(`GoogleAI (${params.model}) HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
  }

  const data = await res.json();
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