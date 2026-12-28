import {
  callGoogleAI,
  callOpenAICompat,
  getModelConfig,
  getProviderKey,
  listOpenAICompatModels,
  type ProviderId,
} from "./providers";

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
  return callGoogleAI({ model, system, user, timeoutMs: 12000 });
}

export async function listGeminiModels(): Promise<string[]> {
  const apiKey = getProviderKey("gemini");
  if (!apiKey) return [];

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
      { signal: AbortSignal.timeout(8000) }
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
  system: string,
  user: string,
  timeoutMs = 12000,
  temperature = 0.3
): RouteStep {
  return {
    name: `${provider}:${model}`,
    provider,
    fn: async () => {
      const res = await callOpenAICompat({
        provider,
        model,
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
  system: string,
  user: string,
  timeoutMs = 12000,
  temperature = 0.25
): RouteStep {
  return {
    name: `google:${model}`,
    provider: "gemini",
    fn: () => callGoogleAI({ model, system, user, timeoutMs, temperature }),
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
  options?: { allowNonPrivateFallback?: boolean; timeoutMs?: number }
): Promise<AIResult> {
  const cfg = getModelConfig();
  const safeUser = user.length > 10000 ? user.slice(0, 10000) + "\n...[تم اختصار النص]" : user;
  const resolved = resolveRole(role);
  const t = options?.timeoutMs ?? 12000;

  const plans: Record<Exclude<ModelRole, ModelTier>, RouteStep[]> = {
    // 1) تصنيف سريع لنية العميل (سعر / شكوى / تتبع / استرجاع)
    classify: [
      makeGoogleStep(cfg.gemmaClassifier, system, safeUser, 7000, 0.05),
      makeOpenAIStep("nvidia", cfg.nvidiaFast, system, safeUser, 7000, 0.05),
      makeOpenAIStep("cerebras", cfg.cerebrasPrimary, system, safeUser, 7000, 0.05),
      makeGoogleStep(cfg.geminiVoice, system, safeUser, 7000, 0.05),
      makeOpenAIStep("groq", cfg.groqFast, system, safeUser, 7000, 0.05),
    ],

    // 2) المحرك الأساسي لـ 80% من الشغل اليومي (بدون Mistral حفاظاً على خصوصية العملاء)
    chat_primary: [
      makeOpenAIStep("cerebras", cfg.cerebrasPrimary, system, safeUser, t, 0.3),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, system, safeUser, t, 0.3),
      makeGoogleStep(cfg.geminiFast, system, safeUser, t, 0.3),
      makeOpenAIStep("groq", cfg.groqFast, system, safeUser, t, 0.3),
      makeGoogleStep(cfg.geminiVoice, system, safeUser, t, 0.3),
    ],

    // 3) العقل المتقدم: شكاوى صعبة، إقناع، تشخيص أخطاء، وأوامر 7oksha
    chat_complex: [
      makeOpenAIStep("nvidia", cfg.nvidiaDeepseek, system, safeUser, t, 0.35),
      makeOpenAIStep("cerebras", cfg.cerebrasSmart, system, safeUser, t, 0.35),
      makeOpenAIStep("cerebras", cfg.cerebrasPrimary, system, safeUser, t, 0.35),
      makeGoogleStep(cfg.geminiFast, system, safeUser, t, 0.35),
      makeOpenAIStep("groq", cfg.groqFast, system, safeUser, t, 0.35),
    ],

    // 4) استدعاء الأدوات والـ Agentic Workflows
    agent_tools: [
      makeOpenAIStep("cerebras", cfg.cerebrasPrimary, system, safeUser, t, 0.2),
      makeOpenAIStep("nvidia", cfg.nvidiaAgent, system, safeUser, t, 0.2),
      makeGoogleStep(cfg.geminiFast, system, safeUser, t, 0.2),
      makeOpenAIStep("groq", cfg.groqFast, system, safeUser, t, 0.2),
    ],

    // 5) التسويق والمحتوى والهوكس (بيانات عامة فقط — مسموح بـ Mistral كخط دفاع أخير)
    marketing: [
      makeOpenAIStep("nvidia", cfg.nvidiaDeepseek, system, safeUser, Math.max(t, 18000), 0.5),
      makeOpenAIStep("cerebras", cfg.cerebrasSmart, system, safeUser, Math.max(t, 15000), 0.5),
      makeOpenAIStep("cerebras", cfg.cerebrasPrimary, system, safeUser, Math.max(t, 15000), 0.5),
      makeGoogleStep(cfg.geminiPro, system, safeUser, Math.max(t, 18000), 0.5),
      makeGoogleStep(cfg.geminiFast, system, safeUser, Math.max(t, 15000), 0.5),
      makeOpenAIStep("mistral", cfg.mistralFallback, system, safeUser, 15000, 0.5),
      makeOpenAIStep("groq", cfg.groqFast, system, safeUser, 12000, 0.5),
    ],

    // 6) التحليل العميق والـ Logs الطويلة (مخصص لـ GitHub Actions والـ Async)
    heavy_analysis: [
      makeOpenAIStep("nvidia", cfg.nvidiaUltra, system, safeUser, Math.max(t, 35000), 0.25),
      makeOpenAIStep("nvidia", cfg.nvidiaDeepseek, system, safeUser, Math.max(t, 20000), 0.25),
      makeOpenAIStep("cerebras", cfg.cerebrasSmart, system, safeUser, 18000, 0.25),
      makeGoogleStep(cfg.geminiPro, system, safeUser, 20000, 0.25),
      ...(options?.allowNonPrivateFallback !== false
        ? [makeOpenAIStep("mistral", cfg.mistralFallback, system, safeUser, 15000, 0.25)]
        : []),
    ],
  };

  // تخطي المزودين اللي ملهمش API Key مضبوط عشان نوفر وقت المحاولة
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

/**
 * تفريغ وفهم الفويس نوتس عبر Gemini 3.5 Flash-Lite مباشرة، مع احتياطي Groq Whisper
 */
export async function transcribeVoice(audioBuffer: ArrayBuffer): Promise<string> {
  const cfg = getModelConfig();
  const geminiKey = getProviderKey("gemini");

  if (geminiKey) {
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
                {
                  text: "فرّغ هذه الرسالة الصوتية بالعامية المصرية بدقة تامة كما قيلت بدون إضافة أي تعليق أو شرح.",
                },
                {
                  inlineData: {
                    mimeType: "audio/ogg",
                    data: base64Audio,
                  },
                },
              ],
            },
          ],
          generationConfig: { temperature: 0 },
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
        if (text) return text;
      }
    } catch {
      // Fallback to Groq Whisper below
    }
  }

  const groqKey = getProviderKey("groq");
  if (!groqKey) throw new Error("Missing both GEMINI_API_KEY and GROQ_API_KEY for voice transcription");

  const form = new FormData();
  form.append("file", new Blob([audioBuffer], { type: "audio/ogg" }), "voice.ogg");
  form.append("model", "whisper-large-v3-turbo");
  form.append("language", "ar");

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${groqKey}` },
    body: form,
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) throw new Error(`Whisper HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.text?.trim() || "";
}

export function getProvidersStatusSummary(): string {
  const flag = (p: ProviderId) => (getProviderKey(p) ? "✅" : "⏳");
  return `Cerebras ${flag("cerebras")} | NIM ${flag("nvidia")} | Google ${flag("gemini")} | Groq ${flag("groq")} | Mistral ${flag("mistral")}`;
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
      lines.push(`⏳ ${label}: مفتاح ${provider.toUpperCase()}_API_KEY غير مضاف بعد`);
      return;
    }
    const started = Date.now();
    try {
      const res = await callOpenAICompat({
        provider,
        model,
        messages: [{ role: "user", content: "اكتب كلمة واحدة فقط: شغال" }],
        temperature: 0,
        maxTokens: 20,
        timeoutMs: 10000,
      });
      lines.push(`✅ ${label} (${model}) — ${Date.now() - started}ms: ${res.text.slice(0, 40)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 120) : String(err);
      lines.push(`❌ ${label} (${model}): ${msg}`);
    }
  };

  const testGoogle = async (label: string, model: string) => {
    if (!getProviderKey("gemini")) {
      lines.push(`⏳ ${label}: مفتاح GEMINI_API_KEY غير مضاف`);
      return;
    }
    const started = Date.now();
    try {
      const text = await callGoogleAI({
        model,
        system: "رد بكلمة واحدة فقط.",
        user: "اكتب كلمة: شغال",
        temperature: 0,
        timeoutMs: 10000,
      });
      lines.push(`✅ ${label} (${model}) — ${Date.now() - started}ms: ${text.slice(0, 40)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 120) : String(err);
      lines.push(`❌ ${label} (${model}): ${msg}`);
    }
  };

  await Promise.all([
    testOpenAI("Cerebras Primary", "cerebras", cfg.cerebrasPrimary),
    testOpenAI("Cerebras Smart", "cerebras", cfg.cerebrasSmart),
    testOpenAI("NVIDIA DeepSeek", "nvidia", cfg.nvidiaDeepseek),
    testOpenAI("NVIDIA Agent VL", "nvidia", cfg.nvidiaAgent),
    testOpenAI("NVIDIA Lightning", "nvidia", cfg.nvidiaFast),
    testGoogle("Google Gemma 4", cfg.gemmaClassifier),
    testGoogle("Google Voice/Lite", cfg.geminiVoice),
    testGoogle("Google Fast", cfg.geminiFast),
    testOpenAI("Groq Fallback", "groq", cfg.groqFast),
    testOpenAI("Mistral Emergency", "mistral", cfg.mistralFallback),
  ]);

  const [cerebrasList, nimList] = await Promise.all([
    listOpenAICompatModels("cerebras"),
    listOpenAICompatModels("nvidia"),
  ]);

  let extra = "";
  if (cerebrasList.length > 0) {
    extra += `\n\n📋 موديلات Cerebras المتاحة على مفتاحك:\n• ${cerebrasList.slice(0, 10).join("\n• ")}`;
  }
  if (nimList.length > 0) {
    const filtered = nimList.filter((m) => /(deepseek|nemotron|qwen)/i.test(m));
    const show = (filtered.length > 0 ? filtered : nimList).slice(0, 10);
    extra += `\n\n📋 أبرز موديلات NVIDIA NIM على مفتاحك:\n• ${show.join("\n• ")}`;
  }

  return `🔬 فحص جميع مزوّدي وموديلات 7oksha:\n\n${lines.join("\n")}${extra}`;
}