import {
  callGoogleAI,
  callOpenAICompat,
  getModelConfig,
  getProviderKey,
  listOpenAICompatModels,
  stripThinkingTags,
  type ProviderId,
} from "./providers";
import { logAiUsage } from "./usage";

export type ModelTier = "tier1" | "tier2" | "tier3";
export type ModelRole =
  | ModelTier
  | "classify"
  | "chat_primary"
  | "chat_complex"
  | "agent_tools"
  | "marketing"
  | "heavy_analysis";

export interface AIResult {
  text: string;
  provider: string;
}

export interface FastJsonOptions {
  role?: string;
  temperature?: number;
  maxTotalMs?: number;
  fallbackRole?: ModelRole;
}

export interface FastJsonResult<T> {
  data: T;
  provider: string;
}

export interface FastTextOptions {
  role?: string;
  temperature?: number;
  maxTotalMs?: number;
  minLength?: number;
  fallbackRole?: ModelRole;
}

interface RouteStep {
  key: string;
  name: string;
  provider: ProviderId;
  timeoutMs: number;
  fn: (effectiveTimeoutMs: number) => Promise<string>;
}

interface GeminiModelItem {
  name?: string;
  supportedGenerationMethods?: string[];
}

const MAX_CHAIN_BUDGET_MS = 45000;
const MIN_STEP_TIMEOUT_MS = 3000;

export function extractJsonObject<T extends Record<string, unknown>>(raw: string): T | null {
  const withoutThink = stripThinkingTags(raw);
  const cleaned = withoutThink
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

export async function callGemini(model: string, system: string, user: string): Promise<string> {
  return callGoogleAI({ model, role: "diagnostic", system, user, timeoutMs: 20000 });
}

export async function listGeminiModels(): Promise<string[]> {
  const apiKey = getProviderKey("gemini");
  if (!apiKey) return [];
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const items: GeminiModelItem[] = Array.isArray(data.models) ? data.models : [];
    return items
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent") && m.name)
      .map((m) => String(m.name).replace(/^models\//, ""))
      .filter((name) => name.startsWith("gemini-") || name.startsWith("gemma-"));
  } catch {
    return [];
  }
}

function makeOpenAIStep(
  provider: Exclude<ProviderId, "gemini">,
  model: string,
  role: string,
  system: string,
  user: string,
  timeoutMs = 16000,
  temperature = 0.3
): RouteStep {
  return {
    key: `${provider}:${model}`,
    name: `${provider}:${model}`,
    provider,
    timeoutMs,
    fn: async (effectiveTimeoutMs: number) => {
      const res = await callOpenAICompat({
        provider,
        model,
        role,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature,
        timeoutMs: effectiveTimeoutMs,
      });
      if (!res.text) throw new Error(`Empty response from ${provider}:${model}`);
      return res.text;
    },
  };
}

function makeGoogleStep(
  model: string,
  role: string,
  system: string,
  user: string,
  timeoutMs = 14000,
  temperature = 0.25
): RouteStep {
  return {
    key: `gemini:${model}`,
    name: `google:${model}`,
    provider: "gemini",
    timeoutMs,
    fn: (effectiveTimeoutMs: number) =>
      callGoogleAI({ model, role, system, user, timeoutMs: effectiveTimeoutMs, temperature }),
  };
}

function dedupeSteps(steps: RouteStep[]): RouteStep[] {
  const seen = new Set<string>();
  const out: RouteStep[] = [];
  for (const step of steps) {
    if (seen.has(step.key)) continue;
    seen.add(step.key);
    out.push(step);
  }
  return out;
}

function resolveRole(role: ModelRole): Exclude<ModelRole, ModelTier> {
  if (role === "tier1") return "chat_primary";
  if (role === "tier2") return "chat_complex";
  if (role === "tier3") return "marketing";
  return role;
}

export async function routeAI(
  role: ModelRole,
  system: string,
  user: string,
  options?: { timeoutMs?: number; maxTotalMs?: number }
): Promise<AIResult> {
  const cfg = getModelConfig();
  const safeUser = user.length > 10000 ? user.slice(0, 10000) + "\n...[تم اختصار النص]" : user;
  const resolved = resolveRole(role);
  const totalBudgetMs = Math.min(options?.maxTotalMs ?? MAX_CHAIN_BUDGET_MS, MAX_CHAIN_BUDGET_MS);
  const primaryCap = Math.min(options?.timeoutMs ?? 18000, Math.max(8000, totalBudgetMs - 10000));

  const plans: Record<Exclude<ModelRole, ModelTier>, RouteStep[]> = {
    // التصنيف السريع: Groq Qwen 3.8 -> GPT-OSS 20B -> Google Flash-Lite (<= 20s)
    classify: [
      makeOpenAIStep("groq", cfg.groqPrimary, "classify", system, safeUser, 6000, 0.05),
      makeOpenAIStep("groq", cfg.groqFast, "classify", system, safeUser, 6000, 0.05),
      makeGoogleStep(cfg.geminiFast, "classify", system, safeUser, 8000, 0.05),
    ],
    // الردود اليومية (<= 45s cumulative, deduplicated)
    chat_primary: [
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "chat_primary", system, safeUser, primaryCap, 0.3),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, "chat_primary", system, safeUser, 14000, 0.3),
      makeOpenAIStep("groq", cfg.groqPrimary, "chat_primary", system, safeUser, 12000, 0.3),
      makeGoogleStep(cfg.geminiFast, "chat_primary", system, safeUser, 12000, 0.3),
    ],
    // المهام المعقدة وأوامر 7oksha (<= 45s cumulative)
    chat_complex: [
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "chat_complex", system, safeUser, primaryCap, 0.35),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, "chat_complex", system, safeUser, 14000, 0.35),
      makeOpenAIStep("groq", cfg.groqSmart, "chat_complex", system, safeUser, 13000, 0.35),
      makeGoogleStep(cfg.geminiFast, "chat_complex", system, safeUser, 12000, 0.35),
    ],
    agent_tools: [
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "agent_tools", system, safeUser, primaryCap, 0.2),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, "agent_tools", system, safeUser, 14000, 0.2),
      makeOpenAIStep("groq", cfg.groqSmart, "agent_tools", system, safeUser, 12000, 0.2),
      makeGoogleStep(cfg.geminiFast, "agent_tools", system, safeUser, 12000, 0.2),
    ],
    // التسويق والهوكس والمنافسين (<= 45s cumulative)
    marketing: [
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "marketing", system, safeUser, primaryCap, 0.5),
      makeOpenAIStep("groq", cfg.groqSmart, "marketing", system, safeUser, 13000, 0.5),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, "marketing", system, safeUser, 12000, 0.5),
      makeOpenAIStep("groq", cfg.groqPrimary, "marketing", system, safeUser, 10000, 0.5),
      makeGoogleStep(cfg.geminiFast, "marketing", system, safeUser, 10000, 0.5),
    ],
    heavy_analysis: [
      makeOpenAIStep("nvidia", cfg.nvidiaUltra, "heavy_analysis", system, safeUser, Math.min(20000, primaryCap), 0.25),
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "heavy_analysis", system, safeUser, 14000, 0.25),
      makeOpenAIStep("groq", cfg.groqSmart, "heavy_analysis", system, safeUser, 12000, 0.25),
      makeGoogleStep(cfg.geminiPro, "heavy_analysis", system, safeUser, 12000, 0.25),
    ],
  };

  const runnableSteps = dedupeSteps(plans[resolved]).filter((step) => Boolean(getProviderKey(step.provider)));
  if (runnableSteps.length === 0) {
    throw new Error("No AI provider API keys are configured.");
  }

  const deadline = Date.now() + totalBudgetMs;
  const errors: string[] = [];

  for (const step of runnableSteps) {
    const remainingMs = deadline - Date.now();
    if (remainingMs < MIN_STEP_TIMEOUT_MS) {
      errors.push(`${step.name}: skipped (cumulative timeout budget exhausted)`);
      break;
    }

    const effectiveTimeout = Math.min(step.timeoutMs, remainingMs);
    try {
      const text = await step.fn(effectiveTimeout);
      if (text) return { text, provider: step.name };
    } catch (err) {
      errors.push(`${step.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`All AI providers failed (${resolved}):\n${errors.slice(0, 4).join("\n")}`);
}

/**
 * Unified Fast JSON Mode gateway:
 * Gemini Flash JSON mode -> Groq Llama 3.3 JSON mode -> routeAI fallback with `<think>` stripping.
 * Bounded strictly to <= 45s cumulative timeout with awaited telemetry via providers.ts.
 */
export async function routeFastJson<T extends Record<string, unknown>>(
  systemPrompt: string,
  userPrompt: string,
  options?: FastJsonOptions
): Promise<FastJsonResult<T> | null> {
  const cfg = getModelConfig();
  const role = options?.role || "fast_json";
  const temperature = options?.temperature ?? 0.7;
  const budgetMs = Math.min(options?.maxTotalMs ?? 38000, MAX_CHAIN_BUDGET_MS);
  const deadline = Date.now() + budgetMs;
  const safeUser = userPrompt.length > 10000 ? userPrompt.slice(0, 10000) + "\n...[تم اختصار النص]" : userPrompt;

  // 1) Gemini Flash JSON Mode (deduplicated)
  if (getProviderKey("gemini")) {
    const geminiModels = [...new Set([cfg.geminiJsonPrimary, cfg.geminiJsonFallback])];
    for (const model of geminiModels) {
      const remaining = deadline - Date.now();
      if (remaining < MIN_STEP_TIMEOUT_MS) break;
      try {
        const text = await callGoogleAI({
          model,
          role,
          system: systemPrompt,
          user: safeUser,
          temperature,
          responseMimeType: "application/json",
          timeoutMs: Math.min(13000, remaining),
        });
        const parsed = extractJsonObject<T>(text);
        if (parsed) return { data: parsed, provider: `gemini:${model}` };
      } catch {
        // try next model
      }
    }
  }

  // 2) Groq Llama 3.3 JSON Mode
  if (getProviderKey("groq")) {
    const remaining = deadline - Date.now();
    if (remaining >= MIN_STEP_TIMEOUT_MS) {
      try {
        const res = await callOpenAICompat({
          provider: "groq",
          model: cfg.groqJson,
          role,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: safeUser },
          ],
          temperature,
          responseFormat: { type: "json_object" },
          timeoutMs: Math.min(11000, remaining),
        });
        const parsed = extractJsonObject<T>(res.text);
        if (parsed) return { data: parsed, provider: `groq:${cfg.groqJson}` };
      } catch {
        // fall through to routeAI
      }
    }
  }

  // 3) Fallback via general routeAI within remaining budget
  const remaining = deadline - Date.now();
  if (remaining >= MIN_STEP_TIMEOUT_MS) {
    try {
      const ai = await routeAI(options?.fallbackRole || "chat_complex", systemPrompt, safeUser, {
        timeoutMs: Math.min(12000, remaining),
        maxTotalMs: remaining,
      });
      const parsed = extractJsonObject<T>(ai.text);
      if (parsed) return { data: parsed, provider: ai.provider };
    } catch {
      // caller handles null gracefully
    }
  }

  return null;
}

/**
 * Unified Fast Text gateway:
 * Gemini Flash -> Groq Llama 3.3 -> routeAI fallback with `<think>` stripping.
 * Bounded strictly to <= 45s cumulative timeout with awaited telemetry via providers.ts.
 */
export async function routeFastText(
  systemPrompt: string,
  userPrompt: string,
  options?: FastTextOptions
): Promise<AIResult | null> {
  const cfg = getModelConfig();
  const role = options?.role || "fast_text";
  const temperature = options?.temperature ?? 0.65;
  const minLength = options?.minLength ?? 1;
  const budgetMs = Math.min(options?.maxTotalMs ?? 38000, MAX_CHAIN_BUDGET_MS);
  const deadline = Date.now() + budgetMs;
  const safeUser = userPrompt.length > 10000 ? userPrompt.slice(0, 10000) + "\n...[تم اختصار النص]" : userPrompt;

  // 1) Gemini Flash
  if (getProviderKey("gemini")) {
    const geminiModels = [...new Set([cfg.geminiJsonPrimary, cfg.geminiJsonFallback])];
    for (const model of geminiModels) {
      const remaining = deadline - Date.now();
      if (remaining < MIN_STEP_TIMEOUT_MS) break;
      try {
        const text = stripThinkingTags(
          await callGoogleAI({
            model,
            role,
            system: systemPrompt,
            user: safeUser,
            temperature,
            timeoutMs: Math.min(13000, remaining),
          })
        );
        if (text.length >= minLength) {
          return { text, provider: `gemini:${model}` };
        }
      } catch {
        // try next model
      }
    }
  }

  // 2) Groq Llama 3.3
  if (getProviderKey("groq")) {
    const remaining = deadline - Date.now();
    if (remaining >= MIN_STEP_TIMEOUT_MS) {
      try {
        const res = await callOpenAICompat({
          provider: "groq",
          model: cfg.groqJson,
          role,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: safeUser },
          ],
          temperature,
          timeoutMs: Math.min(11000, remaining),
        });
        const text = stripThinkingTags(res.text);
        if (text.length >= minLength) {
          return { text, provider: `groq:${cfg.groqJson}` };
        }
      } catch {
        // fall through to routeAI
      }
    }
  }

  // 3) Fallback via general routeAI within remaining budget
  const remaining = deadline - Date.now();
  if (remaining >= MIN_STEP_TIMEOUT_MS) {
    try {
      const ai = await routeAI(options?.fallbackRole || "chat_complex", systemPrompt, safeUser, {
        timeoutMs: Math.min(12000, remaining),
        maxTotalMs: remaining,
      });
      const text = stripThinkingTags(ai.text);
      if (text.length >= minLength) {
        return { text, provider: ai.provider };
      }
    } catch {
      // caller handles null gracefully
    }
  }

  return null;
}

export async function transcribeVoice(audioBuffer: ArrayBuffer): Promise<string> {
  const cfg = getModelConfig();
  const geminiKey = getProviderKey("gemini");

  if (geminiKey) {
    const started = Date.now();
    let logged = false;
    try {
      const base64Audio = Buffer.from(audioBuffer).toString("base64");
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiVoice}:generateContent?key=${geminiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { text: "فرّغ هذه الرسالة الصوتية بالعامية المصرية بدقة تامة كما قيلت بدون إضافة أي تعليق." },
                { inlineData: { mimeType: "audio/ogg", data: base64Audio } },
              ],
            },
          ],
          generationConfig: { temperature: 0 },
        }),
        signal: AbortSignal.timeout(20000),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
        logged = true;
        await logAiUsage({
          provider: "gemini",
          model: cfg.geminiVoice,
          role: "voice",
          latencyMs: Date.now() - started,
          ok: Boolean(text),
        });
        if (text) return text;
      } else {
        logged = true;
        await logAiUsage({
          provider: "gemini",
          model: cfg.geminiVoice,
          role: "voice",
          latencyMs: Date.now() - started,
          ok: false,
        });
      }
    } catch {
      if (!logged) {
        await logAiUsage({
          provider: "gemini",
          model: cfg.geminiVoice,
          role: "voice",
          latencyMs: Date.now() - started,
          ok: false,
        });
      }
      // Fallback to Groq Whisper
    }
  }

  const groqKey = getProviderKey("groq");
  if (!groqKey) throw new Error("Missing both GEMINI_API_KEY and GROQ_API_KEY for voice transcription");

  const started = Date.now();
  const form = new FormData();
  form.append("file", new Blob([audioBuffer], { type: "audio/ogg" }), "voice.ogg");
  form.append("model", cfg.groqWhisper);
  form.append("language", "ar");

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${groqKey}` },
    body: form,
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    await logAiUsage({
      provider: "groq",
      model: cfg.groqWhisper,
      role: "voice",
      latencyMs: Date.now() - started,
      ok: false,
    });
    throw new Error(`Whisper HTTP ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  await logAiUsage({
    provider: "groq",
    model: cfg.groqWhisper,
    role: "voice",
    latencyMs: Date.now() - started,
    ok: true,
  });
  return data.text?.trim() || "";
}

export function getProvidersStatusSummary(): string {
  const flag = (p: ProviderId) => (getProviderKey(p) ? "✅" : "⏳");
  return `NIM ${flag("nvidia")} | Groq ${flag("groq")} | Google ${flag("gemini")}`;
}

export async function runModelsDiagnostic(): Promise<string> {
  const cfg = getModelConfig();
  const lines: string[] = [];

  const testOpenAI = async (
    label: string,
    provider: Exclude<ProviderId, "gemini">,
    model: string
  ) => {
    if (!getProviderKey(provider)) {
      lines.push(`⏳ ${label}: مفتاح غير مضاف`);
      return;
    }
    const started = Date.now();
    try {
      const res = await callOpenAICompat({
        provider,
        model,
        role: "diagnostic",
        messages: [{ role: "user", content: "اكتب كلمة واحدة فقط بدون شرح: شغال" }],
        temperature: 0,
        maxTokens: 400,
        timeoutMs: 25000,
      });
      lines.push(`✅ ${label} (${model}) — ${Date.now() - started}ms: ${res.text.slice(0, 30) || "(رد فارغ)"}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 110) : String(err);
      lines.push(`❌ ${label} (${model}): ${msg}`);
    }
  };

  const testGoogle = async (label: string, model: string) => {
    if (!getProviderKey("gemini")) {
      lines.push(`⏳ ${label}: مفتاح غير مضاف`);
      return;
    }
    const started = Date.now();
    try {
      const text = await callGoogleAI({
        model,
        role: "diagnostic",
        system: "رد بكلمة واحدة فقط.",
        user: "اكتب كلمة: شغال",
        temperature: 0,
        timeoutMs: 18000,
      });
      lines.push(`✅ ${label} (${model}) — ${Date.now() - started}ms: ${text.slice(0, 30)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 110) : String(err);
      lines.push(`❌ ${label} (${model}): ${msg}`);
    }
  };

  const tests: Array<Promise<void>> = [
    testOpenAI("NVIDIA Primary (التسويق/الأدوات)", "nvidia", cfg.nvidiaQwen),
  ];
  if (cfg.nvidiaAgent !== cfg.nvidiaQwen) {
    tests.push(testOpenAI("NVIDIA Agent", "nvidia", cfg.nvidiaAgent));
  }
  tests.push(
    testOpenAI("Groq Qwen 3.8 (التصنيف)", "groq", cfg.groqPrimary),
    testOpenAI("Groq GPT-OSS 120B", "groq", cfg.groqSmart),
    testOpenAI("Groq Llama 3.3 (Fast JSON)", "groq", cfg.groqJson),
    testGoogle("Google Flash (Fast JSON)", cfg.geminiJsonPrimary),
    testGoogle("Google Flash-Lite (Voice)", cfg.geminiVoice)
  );

  await Promise.all(tests);

  const [nimList, groqList] = await Promise.all([
    listOpenAICompatModels("nvidia"),
    listOpenAICompatModels("groq"),
  ]);

  return `🔬 فحص التشكيلة النهائية لـ 7oksha:\n\n${lines.join("\n")}\n\n📋 المتاح: NVIDIA NIM (${nimList.length}) | Groq (${groqList.length})\nابعت /usage لمتابعة الحدود والاستهلاك اللحظي.`;
}
