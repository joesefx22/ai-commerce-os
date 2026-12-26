export type ModelTier = "tier1" | "tier2" | "tier3";

interface AIResult {
  text: string;
  provider: string;
}

interface GeminiModelItem {
  name?: string;
  supportedGenerationMethods?: string[];
}

async function callGroq(system: string, user: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("Missing GROQ_API_KEY");

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "openai/gpt-oss-120b",
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.3,
    }),
  });

  if (!res.ok) throw new Error(`Groq HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || "";
}

export async function callGemini(model: string, system: string, user: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini (${model}) HTTP ${res.status}: ${(await res.text()).slice(0, 250)}`);
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
  if (!text) throw new Error(`Gemini (${model}) returned empty response`);
  return text;
}

export async function listGeminiModels(): Promise<string[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return [];

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  const items: GeminiModelItem[] = Array.isArray(data.models) ? data.models : [];

  return items
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent") && m.name)
    .map((m) => String(m.name).replace(/^models\//, ""))
    .filter((name) => name.startsWith("gemini-"));
}

export async function routeAI(
  tier: ModelTier,
  system: string,
  user: string
): Promise<AIResult> {
  const safeUser = user.length > 8000 ? user.slice(0, 8000) + "\n...[تم اختصار النص]" : user;

  const plans: Record<ModelTier, Array<{ name: string; fn: () => Promise<string> }>> = {
    tier1: [
      { name: "Groq", fn: () => callGroq(system, safeUser) },
      { name: "Gemini-3.5-Flash-Lite", fn: () => callGemini("gemini-3.5-flash-lite", system, safeUser) },
    ],
    tier2: [
      { name: "Gemini-3.5-Flash", fn: () => callGemini("gemini-3.5-flash", system, safeUser) },
      { name: "Gemini-3.5-Flash-Lite", fn: () => callGemini("gemini-3.5-flash-lite", system, safeUser) },
      { name: "Groq", fn: () => callGroq(system, safeUser) },
    ],
    tier3: [
      { name: "Gemini-Pro-Latest", fn: () => callGemini("gemini-pro-latest", system, safeUser) },
      { name: "Gemini-3.5-Flash", fn: () => callGemini("gemini-3.5-flash", system, safeUser) },
      { name: "Gemini-3.5-Flash-Lite", fn: () => callGemini("gemini-3.5-flash-lite", system, safeUser) },
      { name: "Groq", fn: () => callGroq(system, safeUser) },
    ],
  };

  const errors: string[] = [];
  for (const step of plans[tier]) {
    try {
      const text = await step.fn();
      if (text) return { text, provider: step.name };
    } catch (err) {
      errors.push(`${step.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`All AI providers failed:\n${errors.join("\n")}`);
}

export async function transcribeVoice(audioBuffer: ArrayBuffer): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("Missing GROQ_API_KEY for Whisper");

  const form = new FormData();
  form.append("file", new Blob([audioBuffer], { type: "audio/ogg" }), "voice.ogg");
  form.append("model", "whisper-large-v3-turbo");
  form.append("language", "ar");

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) throw new Error(`Whisper HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.text?.trim() || "";
}
