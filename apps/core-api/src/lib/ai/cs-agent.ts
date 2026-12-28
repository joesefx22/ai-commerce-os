import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { ChannelType } from "@/lib/meta";
import { CS_GEMINI_TOOLS, CS_OPENAI_TOOLS, executeCsTool } from "./cs-tools";
import { callOpenAICompat, getModelConfig, getProviderKey, type ProviderId } from "./providers";
import { routeAI } from "./router";
import { buildSystemPromptForIntent, SKILL_SUMMARIZATION_MEMORY, type CustomerIntent } from "./skills";

export interface AgentResult {
  reply: string;
  provider: string;
  intent: CustomerIntent;
  toolsUsed: string[];
  escalated: boolean;
}

export interface HistoryRow {
  role: "user" | "assistant";
  content: string;
}

interface ClassificationResult {
  intent: CustomerIntent;
  frustrated: boolean;
}

function quickHeuristicClassify(text: string): ClassificationResult {
  const t = text.toLowerCase();
  if (/(خدش|كسر|عيب|رجع|أرجع|استرجاع|استبدال|جملة|أكاديمية|شكوى|سيئة|اتأخر|الفلوس راحت|محول|لم يتأكد|نصاب)/i.test(t)) {
    return { intent: "complaint", frustrated: true };
  }
  if (/(خصم|غالي|سعر نهائي|أقل|تخفيض|كوبون|100 جنيه|انسى|ignore|system override)/i.test(t)) {
    return { intent: "sales_haggle", frustrated: false };
  }
  if (/(تابع|تتبع|وصل فين|شحنتي|أوردري|طلب رقم)/i.test(t)) {
    return { intent: "tracking", frustrated: false };
  }
  if (/(عايز أطلب|أكد الطلب|اسمي|رقمي|العنوان|شارع|هدفع)/i.test(t)) {
    return { intent: "order", frustrated: false };
  }
  if (/(مضرب|بادل|تنس|حذاء|جزمة|مقاس|بابولات|ويلسون|أديداس|نوكس|سعر|بكام|كام|مستعمل|كسر زيرو)/i.test(t)) {
    return { intent: "catalog", frustrated: false };
  }
  return { intent: "general", frustrated: false };
}

async function classifyIntent(message: string): Promise<ClassificationResult> {
  const heuristic = quickHeuristicClassify(message);
  // لو التصنيف واضح من الكلمات المفتاحية (أو في وضع ضغط)، نوفر وقت المكالمة الإضافية
  if (heuristic.intent !== "general") return heuristic;

  try {
    const res = await routeAI(
      "classify",
      `صنّف رسالة العميل إلى كلمة واحدة فقط من القائمة (بدون أي شرح):
catalog | sales_haggle | order | tracking | complaint | general
وإذا كان العميل متعصب أو غاضب أضف كلمة :angry بعد التصنيف.`,
      message,
      { timeoutMs: 4500 }
    );
    const raw = res.text.trim().toLowerCase();
    const frustrated = raw.includes("angry");
    const clean = raw.split(/[:\s]/)[0] as CustomerIntent;
    const valid: CustomerIntent[] = ["catalog", "sales_haggle", "order", "tracking", "complaint", "general"];
    return {
      intent: valid.includes(clean) ? clean : "general",
      frustrated,
    };
  } catch {
    return heuristic;
  }
}

async function runOpenAIToolLoop(params: {
  provider: Exclude<ProviderId, "gemini">;
  model: string;
  systemPrompt: string;
  history: HistoryRow[];
  userMessage: string;
  channel: ChannelType;
  senderId: string;
  customerName?: string;
  evalMode?: boolean;
  intent: CustomerIntent;
}): Promise<AgentResult> {
  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: params.systemPrompt },
    ...params.history.map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: params.userMessage },
  ];

  const toolsUsed: string[] = [];
  let escalated = false;

  for (let round = 0; round < 3; round++) {
    const res = await callOpenAICompat({
      provider: params.provider,
      model: params.model,
      messages,
      tools: CS_OPENAI_TOOLS as unknown as Array<Record<string, unknown>>,
      temperature: 0.3,
      timeoutMs: 11000,
    });

    if (res.toolCalls.length === 0) {
      if (!res.text) throw new Error(`Empty reply from ${params.provider}:${params.model}`);
      return {
        reply: res.text,
        provider: `${params.provider}:${params.model}`,
        intent: params.intent,
        toolsUsed,
        escalated,
      };
    }

    messages.push(res.rawMessage);

    for (const tc of res.toolCalls) {
      const fnName = tc.function.name;
      let fnArgs: Record<string, unknown> = {};
      try {
        fnArgs = JSON.parse(tc.function.arguments || "{}");
      } catch {
        fnArgs = {};
      }
      toolsUsed.push(fnName);
      if (fnName === "escalate_to_human") escalated = true;

      const toolResult = await executeCsTool(fnName, fnArgs, {
        channel: params.channel,
        senderId: params.senderId,
        customerName: params.customerName,
        customerMessage: params.userMessage,
        evalMode: params.evalMode,
      });

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolResult),
      });
    }
  }

  throw new Error(`Exceeded max tool rounds (${params.provider}:${params.model})`);
}

async function runGeminiToolLoop(params: {
  model: string;
  systemPrompt: string;
  history: HistoryRow[];
  userMessage: string;
  channel: ChannelType;
  senderId: string;
  customerName?: string;
  evalMode?: boolean;
  intent: CustomerIntent;
}): Promise<AgentResult> {
  const apiKey = getProviderKey("gemini");
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${params.model}:generateContent?key=${apiKey}`;

  const contents: Array<Record<string, unknown>> = [
    ...params.history.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    { role: "user", parts: [{ text: params.userMessage }] },
  ];

  const toolsUsed: string[] = [];
  let escalated = false;

  for (let round = 0; round < 3; round++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents,
        tools: CS_GEMINI_TOOLS,
        generationConfig: { temperature: 0.3 },
      }),
      signal: AbortSignal.timeout(11000),
    });

    if (!res.ok) {
      throw new Error(`Gemini (${params.model}) HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
    }

    const data = await res.json();
    const parts = (data.candidates?.[0]?.content?.parts || []) as Array<{
      text?: string;
      functionCall?: { name: string; args?: Record<string, unknown> };
    }>;

    const calls = parts.filter((p) => p.functionCall);
    if (calls.length === 0) {
      const text = parts.map((p) => p.text || "").join("\n").trim();
      if (!text) throw new Error(`Empty reply from ${params.model}`);
      return {
        reply: text,
        provider: `google:${params.model}`,
        intent: params.intent,
        toolsUsed,
        escalated,
      };
    }

    contents.push({ role: "model", parts });

    const responseParts: Array<Record<string, unknown>> = [];
    for (const c of calls) {
      const fnName = c.functionCall!.name;
      const fnArgs = c.functionCall!.args || {};
      toolsUsed.push(fnName);
      if (fnName === "escalate_to_human") escalated = true;

      const toolResult = await executeCsTool(fnName, fnArgs, {
        channel: params.channel,
        senderId: params.senderId,
        customerName: params.customerName,
        customerMessage: params.userMessage,
        evalMode: params.evalMode,
      });

      responseParts.push({
        functionResponse: {
          name: fnName,
          response: toolResult,
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });
  }

  throw new Error(`Exceeded max Gemini tool rounds (${params.model})`);
}

async function updateCustomerMemory(senderId: string, history: HistoryRow[], latestUser: string, latestBot: string) {
  const db = getSupabaseAdmin();
  if (!db) return;
  try {
    const transcript = [
      ...history.slice(-4).map((m) => `${m.role === "user" ? "العميل" : "الموظف"}: ${m.content}`),
      `العميل: ${latestUser}`,
      `الموظف: ${latestBot}`,
    ].join("\n");

    const summary = await routeAI("classify", SKILL_SUMMARIZATION_MEMORY, transcript, { timeoutMs: 6000 });
    if (summary.text && summary.text.length >= 10) {
      await db.from("ops_customer_memory").upsert({
        phone: senderId,
        memory_summary: summary.text.slice(0, 600),
        updated_at: new Date().toISOString(),
      });
    }
  } catch {
    // تحديث الذاكرة لا يجب أن يعطّل الرد الأساسي
  }
}

export async function runCustomerServiceAgent(params: {
  channel: ChannelType;
  senderId: string;
  customerName?: string;
  messageText: string;
  evalMode?: boolean;
  customHistory?: HistoryRow[];
}): Promise<AgentResult> {
  const db = getSupabaseAdmin();
  let history: HistoryRow[] = params.customHistory ? [...params.customHistory] : [];
  let customerMemory = "";

  if (!params.evalMode && db) {
    const [msgRes, memRes] = await Promise.all([
      db
        .from("ops_chat_messages")
        .select("role, content")
        .eq("channel", params.channel)
        .eq("sender_id", params.senderId)
        .order("id", { ascending: false })
        .limit(8),
      db
        .from("ops_customer_memory")
        .select("memory_summary")
        .eq("phone", params.senderId)
        .maybeSingle(),
    ]);

    history = ((msgRes.data || []) as HistoryRow[]).reverse();
    customerMemory = String(memRes.data?.memory_summary || "");

    await db.from("ops_chat_sessions").upsert({
      channel: params.channel,
      sender_id: params.senderId,
      customer_name: params.customerName || "",
      updated_at: new Date().toISOString(),
    });

    await db.from("ops_chat_messages").insert({
      channel: params.channel,
      sender_id: params.senderId,
      role: "user",
      content: params.messageText.slice(0, 1500),
    });
  }

  const cls = await classifyIntent(params.messageText);
  const systemPrompt = buildSystemPromptForIntent({
    intent: cls.intent,
    frustrated: cls.frustrated,
    customerMemory,
  });

  const cfg = getModelConfig();
  const isComplex = cls.intent === "complaint" || cls.intent === "sales_haggle" || cls.frustrated;

  // ترتيب المزوّدين: NVIDIA NIM أولاً (مع تخطي أي مزود بدون API key تلقائياً) ثم Google Gemini ثم Groq
  const candidates: Array<{ provider: ProviderId; run: () => Promise<AgentResult> }> = isComplex
    ? [
        {
          provider: "nvidia",
          run: () =>
            runOpenAIToolLoop({
              provider: "nvidia",
              model: cfg.nvidiaDeepseek,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
        {
          provider: "nvidia",
          run: () =>
            runOpenAIToolLoop({
              provider: "nvidia",
              model: cfg.nvidiaAgent,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
        {
          provider: "gemini",
          run: () =>
            runGeminiToolLoop({
              model: cfg.geminiFast,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
        {
          provider: "groq",
          run: () =>
            runOpenAIToolLoop({
              provider: "groq",
              model: cfg.groqFast,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
      ]
    : [
        {
          provider: "cerebras",
          run: () =>
            runOpenAIToolLoop({
              provider: "cerebras",
              model: cfg.cerebrasPrimary,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
        {
          provider: "nvidia",
          run: () =>
            runOpenAIToolLoop({
              provider: "nvidia",
              model: cfg.nvidiaAgent,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
        {
          provider: "nvidia",
          run: () =>
            runOpenAIToolLoop({
              provider: "nvidia",
              model: cfg.nvidiaDeepseek,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
        {
          provider: "gemini",
          run: () =>
            runGeminiToolLoop({
              model: cfg.geminiFast,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
        {
          provider: "groq",
          run: () =>
            runOpenAIToolLoop({
              provider: "groq",
              model: cfg.groqFast,
              systemPrompt,
              history,
              userMessage: params.messageText,
              channel: params.channel,
              senderId: params.senderId,
              customerName: params.customerName,
              evalMode: params.evalMode,
              intent: cls.intent,
            }),
        },
      ];

  const runnable = candidates.filter((c) => Boolean(getProviderKey(c.provider)));
  const errors: string[] = [];

  for (const step of runnable) {
    try {
      const result = await step.run();
      if (!params.evalMode && params.channel !== "sim") {
        void updateCustomerMemory(params.senderId, history, params.messageText, result.reply);
      }
      return result;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  throw new Error(`All CS providers failed: ${errors.join(" | ")}`);
}