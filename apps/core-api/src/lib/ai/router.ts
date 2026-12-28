import {
  callGoogleAI,
  callOpenAICompat,
  getModelConfig,
  getProviderKey,
  listOpenAICompatModels,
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

interface RouteStep {
  name: string;
  provider: ProviderId;
  fn: () => Promise<string>;
}

interface GeminiModelItem {
  name?: string;
  supportedGenerationMethods?: string[];
}

export async function callGemini(model: string, system: string, user: string): Promise<string> {
  return callGoogleAI({ model, role: "diagnostic", system, user, timeoutMs: 25000 });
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
  timeoutMs = 28000,
  temperature = 0.3
): RouteStep {
  return {
    name: `${provider}:${model}`,
    provider,
    fn: async () => {
      const res = await callOpenAICompat({
        provider,
        model,
        role,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature,
        timeoutMs,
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
  timeoutMs = 25000,
  temperature = 0.25
): RouteStep {
  return {
    name: `google:${model}`,
    provider: "gemini",
    fn: () => callGoogleAI({ model, role, system, user, timeoutMs, temperature }),
  };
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
  options?: { timeoutMs?: number }
): Promise<AIResult> {
  const cfg = getModelConfig();
  const safeUser = user.length > 10000 ? user.slice(0, 10000) + "\n...[تم اختصار النص]" : user;
  const resolved = resolveRole(role);
  const t = options?.timeoutMs ?? 28000;

  const plans: Record<Exclude<ModelRole, ModelTier>, RouteStep[]> = {
    // التصنيف السريع: Groq Qwen 3.8 (200ms) -> GPT-OSS 20B -> Google Flash-Lite
    classify: [
      makeOpenAIStep("groq", cfg.groqPrimary, "classify", system, safeUser, 8000, 0.05),
      makeOpenAIStep("groq", cfg.groqFast, "classify", system, safeUser, 8000, 0.05),
      makeGoogleStep(cfg.geminiFast, "classify", system, safeUser, 10000, 0.05),
    ],
    // الردود اليومية: أولوية الكفاءة العالية مع مهل مريحة
    chat_primary: [
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "chat_primary", system, safeUser, t, 0.3),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, "chat_primary", system, safeUser, 22000, 0.3),
      makeOpenAIStep("groq", cfg.groqPrimary, "chat_primary", system, safeUser, 18000, 0.3),
      makeGoogleStep(cfg.geminiFast, "chat_primary", system, safeUser, 18000, 0.3),
    ],
    // المهام المعقدة وأوامر 7oksha
    chat_complex: [
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "chat_complex", system, safeUser, Math.max(t, 32000), 0.35),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, "chat_complex", system, safeUser, 25000, 0.35),
      makeOpenAIStep("groq", cfg.groqSmart, "chat_complex", system, safeUser, 20000, 0.35),
      makeGoogleStep(cfg.geminiFast, "chat_complex", system, safeUser, 20000, 0.35),
    ],
    agent_tools: [
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "agent_tools", system, safeUser, t, 0.2),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, "agent_tools", system, safeUser, 24000, 0.2),
      makeOpenAIStep("groq", cfg.groqSmart, "agent_tools", system, safeUser, 18000, 0.2),
      makeGoogleStep(cfg.geminiFast, "agent_tools", system, safeUser, 18000, 0.2),
    ],
    // التسويق والهوكس والمنافسين (راحة كاملة في التفكير حتى 35 ثانية)
    marketing: [
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "marketing", system, safeUser, Math.max(t, 35000), 0.5),
      makeOpenAIStep("groq", cfg.groqSmart, "marketing", system, safeUser, 25000, 0.5),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, "marketing", system, safeUser, 25000, 0.5),
      makeOpenAIStep("groq", cfg.groqPrimary, "marketing", system, safeUser, 20000, 0.5),
      makeGoogleStep(cfg.geminiFast, "marketing", system, safeUser, 20000, 0.5),
    ],
    heavy_analysis: [
      makeOpenAIStep("nvidia", cfg.nvidiaUltra, "heavy_analysis", system, safeUser, Math.max(t, 45000), 0.25),
      makeOpenAIStep("nvidia", cfg.nvidiaQwen, "heavy_analysis", system, safeUser, 35000, 0.25),
      makeOpenAIStep("groq", cfg.groqSmart, "heavy_analysis", system, safeUser, 25000, 0.25),
      makeGoogleStep(cfg.geminiPro, "heavy_analysis", system, safeUser, 25000, 0.25),
    ],
  };

  const runnableSteps = plans[resolved].filter((step) => Boolean(getProviderKey(step.provider)));
  if (runnableSteps.length === 0) {
    throw new Error("No AI provider API keys are configured.");
  }

  const errors: string[] = [];
  for (const step of runnableSteps) {
    try {
      const text = await step.fn();
      if (text) return { text, provider: step.name };
    } catch (err) {
      errors.push(`${step.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`All AI providers failed (${resolved}):\n${errors.slice(0, 4).join("\n")}`);
}

export async function transcribeVoice(audioBuffer: ArrayBuffer): Promise<string> {
  const cfg = getModelConfig();
  const geminiKey = getProviderKey("gemini");

  if (geminiKey) {
    const started = Date.now();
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
        signal: AbortSignal.timeout(25000),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
        void logAiUsage({
          provider: "gemini",
          model: cfg.geminiVoice,
          role: "voice",
          latencyMs: Date.now() - started,
          ok: Boolean(text),
        });
        if (text) return text;
      }
    } catch {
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
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) throw new Error(`Whisper HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  void logAiUsage({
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
        timeoutMs: 40000,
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
        timeoutMs: 20000,
      });
      lines.push(`✅ ${label} (${model}) — ${Date.now() - started}ms: ${text.slice(0, 30)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 110) : String(err);
      lines.push(`❌ ${label} (${model}): ${msg}`);
    }
  };

  await Promise.all([
    testOpenAI("NVIDIA Qwen 4 (التسويق)", "nvidia", cfg.nvidiaQwen),
    testOpenAI("NVIDIA Agent VL 120B", "nvidia", cfg.nvidiaAgent),
    testOpenAI("Groq Qwen 3.8 (التصنيف)", "groq", cfg.groqPrimary),
    testOpenAI("Groq GPT-OSS 120B", "groq", cfg.groqSmart),
    testOpenAI("Groq GPT-OSS 20B", "groq", cfg.groqFast),
    testGoogle("Google Flash-Lite (Voice)", cfg.geminiVoice),
  ]);

  const [nimList, groqList] = await Promise.all([
    listOpenAICompatModels("nvidia"),
    listOpenAICompatModels("groq"),
  ]);

  return `🔬 فحص التشكيلة النهائية لـ 7oksha (بدون timeout متسرع):\n\n${lines.join("\n")}\n\n📋 المتاح: NVIDIA NIM (${nimList.length}) | Groq (${groqList.length})\nابعت /usage لمتابعة الحدود والاستهلاك اللحظي.`;
}