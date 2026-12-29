import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { ChannelType } from "@/lib/meta";
import { CS_GEMINI_TOOLS, CS_OPENAI_TOOLS, executeCsTool } from "./cs-tools";
import {
  callOpenAICompat,
  getModelConfig,
  getProviderKey,
  stripThinkingTags,
  type ProviderId,
} from "./providers";
import { routeAI } from "./router";
import { buildSystemPromptForIntent, SKILL_SUMMARIZATION_MEMORY, type CustomerIntent } from "./skills";
import { logAiUsage } from "./usage";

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

const MAX_CS_CHAIN_MS = 45000;
const MIN_CS_STEP_MS = 3500;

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
  if (/(مضرب|بادل|تنس|حذاء|جزمة|مقاس|بابولات|ويلسون|أديداس|نوكس|سعر|بكام|كام|مستعمل|كسر زيرو|عندكم إيه|عندكم ايه)/i.test(t)) {
    return { intent: "catalog", frustrated: false };
  }
  return { intent: "general", frustrated: false };
}

async function classifyIntent(message: string): Promise<ClassificationResult> {
  const heuristic = quickHeuristicClassify(message);
  if (heuristic.intent !== "general") return heuristic;

  try {
    const res = await routeAI(
      "classify",
      `صنّف رسالة العميل إلى كلمة واحدة فقط من القائمة (بدون أي شرح):
catalog | sales_haggle | order | tracking | complaint | general
وإذا كان العميل متعصب أو غاضب أضف كلمة :angry بعد التصنيف.`,
      message,
      { timeoutMs: 6000, maxTotalMs: 12000 }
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
  timeoutMs: number;
  deadlineMs: number;
}): Promise<AgentResult> {
  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: params.systemPrompt },
    ...params.history.map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: params.userMessage },
  ];

  const toolsUsed: string[] = [];
  let escalated = false;
  let forcedSearchDone = false;

  for (let round = 0; round < 3; round++) {
    const remainingMs = params.deadlineMs - Date.now();
    if (remainingMs < MIN_CS_STEP_MS) {
      throw new Error(`Deadline exhausted before round ${round + 1} (${params.provider}:${params.model})`);
    }

    const res = await callOpenAICompat({
      provider: params.provider,
      model: params.model,
      role: "cs_agent",
      messages,
      tools: CS_OPENAI_TOOLS as unknown as Array<Record<string, unknown>>,
      temperature: 0.3,
      timeoutMs: Math.min(params.timeoutMs, remainingMs),
    });

    if (res.toolCalls.length === 0) {
      if (params.intent === "catalog" && !toolsUsed.includes("search_products") && !forcedSearchDone) {
        forcedSearchDone = true;
        toolsUsed.push("search_products");
        const realCatalog = await executeCsTool(
          "search_products",
          { query: params.userMessage },
          {
            channel: params.channel,
            senderId: params.senderId,
            customerName: params.customerName,
            customerMessage: params.userMessage,
            evalMode: params.evalMode,
          }
        );
        messages.push({
          role: "user",
          content: `تنبيه داخلي إلزامي: هذه بيانات المخزون والمواصفات الحقيقية الآن من قاعدة البيانات (search_products):\n${JSON.stringify(realCatalog)}\nرد الآن على سؤال العميل الأصلي بأسلوب مصري بشري ودقيق باستخدام الأسماء والأسعار والمواصفات الحقيقية الموجودة في هذه البيانات فقط (بدون ذكر أن هناك تنبيه داخلي).`,
        });
        continue;
      }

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
  timeoutMs: number;
  deadlineMs: number;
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
  let forcedSearchDone = false;

  for (let round = 0; round < 3; round++) {
    const remainingMs = params.deadlineMs - Date.now();
    if (remainingMs < MIN_CS_STEP_MS) {
      throw new Error(`Deadline exhausted before Gemini round ${round + 1} (${params.model})`);
    }

    const started = Date.now();
    let usageLogged = false;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents,
          tools: CS_GEMINI_TOOLS,
          generationConfig: { temperature: 0.3 },
        }),
        signal: AbortSignal.timeout(Math.min(params.timeoutMs, remainingMs)),
      });
    } catch (err) {
      await logAiUsage({
        provider: "gemini",
        model: params.model,
        role: "cs_agent",
        latencyMs: Date.now() - started,
        ok: false,
      });
      throw err;
    }

    if (!res.ok) {
      usageLogged = true;
      await logAiUsage({
        provider: "gemini",
        model: params.model,
        role: "cs_agent",
        latencyMs: Date.now() - started,
        ok: false,
      });
      throw new Error(`Gemini (${params.model}) HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
    }

    const data = await res.json();
    const meta = data.usageMetadata || {};
    if (!usageLogged) {
      await logAiUsage({
        provider: "gemini",
        model: params.model,
        role: "cs_agent",
        promptTokens: Number(meta.promptTokenCount || 0),
        completionTokens: Number(meta.candidatesTokenCount || 0),
        totalTokens: Number(meta.totalTokenCount || 0),
        latencyMs: Date.now() - started,
        ok: true,
      });
    }

    const parts = (data.candidates?.[0]?.content?.parts || []) as Array<{
      text?: string;
      functionCall?: { name: string; args?: Record<string, unknown> };
    }>;

    const calls = parts.filter((p) => p.functionCall);
    if (calls.length === 0) {
      if (params.intent === "catalog" && !toolsUsed.includes("search_products") && !forcedSearchDone) {
        forcedSearchDone = true;
        toolsUsed.push("search_products");
        const realCatalog = await executeCsTool(
          "search_products",
          { query: params.userMessage },
          {
            channel: params.channel,
            senderId: params.senderId,
            customerName: params.customerName,
            customerMessage: params.userMessage,
            evalMode: params.evalMode,
          }
        );
        contents.push({
          role: "user",
          parts: [
            {
              text: `تنبيه داخلي إلزامي: هذه بيانات المخزون والمواصفات الحقيقية الآن من قاعدة البيانات (search_products):\n${JSON.stringify(realCatalog)}\nرد الآن على سؤال العميل الأصلي بأسلوب مصري بشري ودقيق باستخدام الأسماء والأسعار والمواصفات الحقيقية الموجودة في هذه البيانات فقط.`,
            },
          ],
        });
        continue;
      }

      const text = stripThinkingTags(parts.map((p) => p.text || "").join("\n"));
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

async function updateCustomerMemory(
  senderId: string,
  history: HistoryRow[],
  latestUser: string,
  latestBot: string
): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db) return;
  try {
    const transcript = [
      ...history.slice(-4).map((m) => `${m.role === "user" ? "العميل" : "الموظف"}: ${m.content}`),
      `العميل: ${latestUser}`,
      `الموظف: ${latestBot}`,
    ].join("\n");

    const summary = await routeAI("classify", SKILL_SUMMARIZATION_MEMORY, transcript, {
      timeoutMs: 6000,
      maxTotalMs: 10000,
    });
    if (summary.text && summary.text.length >= 10) {
      const { error } = await db.from("ops_customer_memory").upsert({
        phone: senderId,
        memory_summary: summary.text.slice(0, 600),
        updated_at: new Date().toISOString(),
      });
      if (error) {
        console.error("updateCustomerMemory upsert failed:", error.message);
      }
    }
  } catch {
    // لا يعطّل الرد الأساسي أبداً
  }
}

interface CsCandidate {
  key: string;
  provider: ProviderId;
  run: (deadlineMs: number) => Promise<AgentResult>;
}

function dedupeCandidates(candidates: CsCandidate[]): CsCandidate[] {
  const seen = new Set<string>();
  const out: CsCandidate[] = [];
  for (const c of candidates) {
    if (seen.has(c.key)) continue;
    seen.add(c.key);
    out.push(c);
  }
  return out;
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

    const { error: sessErr } = await db.from("ops_chat_sessions").upsert({
      channel: params.channel,
      sender_id: params.senderId,
      customer_name: params.customerName || "",
      updated_at: new Date().toISOString(),
    });
    if (sessErr) {
      console.error("runCustomerServiceAgent session upsert failed:", sessErr.message);
    }

    const { error: msgInsertErr } = await db.from("ops_chat_messages").insert({
      channel: params.channel,
      sender_id: params.senderId,
      role: "user",
      content: params.messageText.slice(0, 1500),
    });
    if (msgInsertErr) {
      console.error("runCustomerServiceAgent message insert failed:", msgInsertErr.message);
    }
  }

  const cls = await classifyIntent(params.messageText);
  const systemPrompt = buildSystemPromptForIntent({
    intent: cls.intent,
    frustrated: cls.frustrated,
    customerMemory,
  });

  const cfg = getModelConfig();
  const baseArgs = {
    systemPrompt,
    history,
    userMessage: params.messageText,
    channel: params.channel,
    senderId: params.senderId,
    customerName: params.customerName,
    evalMode: params.evalMode,
    intent: cls.intent,
  };

  const isComplex = cls.intent === "complaint" || cls.intent === "sales_haggle" || cls.frustrated;

  // Deduplicated fallback chain bounded strictly to <= 45s cumulative timeout
  const rawCandidates: CsCandidate[] = isComplex
    ? [
        {
          key: `groq:${cfg.groqSmart}`,
          provider: "groq",
          run: (deadlineMs) =>
            runOpenAIToolLoop({ ...baseArgs, provider: "groq", model: cfg.groqSmart, timeoutMs: 14000, deadlineMs }),
        },
        {
          key: `nvidia:${cfg.nvidiaAgent}`,
          provider: "nvidia",
          run: (deadlineMs) =>
            runOpenAIToolLoop({ ...baseArgs, provider: "nvidia", model: cfg.nvidiaAgent, timeoutMs: 15000, deadlineMs }),
        },
        {
          key: `nvidia:${cfg.nvidiaQwen}`,
          provider: "nvidia",
          run: (deadlineMs) =>
            runOpenAIToolLoop({ ...baseArgs, provider: "nvidia", model: cfg.nvidiaQwen, timeoutMs: 14000, deadlineMs }),
        },
        {
          key: `groq:${cfg.groqPrimary}`,
          provider: "groq",
          run: (deadlineMs) =>
            runOpenAIToolLoop({ ...baseArgs, provider: "groq", model: cfg.groqPrimary, timeoutMs: 10000, deadlineMs }),
        },
        {
          key: `gemini:${cfg.geminiFast}`,
          provider: "gemini",
          run: (deadlineMs) =>
            runGeminiToolLoop({ ...baseArgs, model: cfg.geminiFast, timeoutMs: 12000, deadlineMs }),
        },
      ]
    : [
        {
          key: `nvidia:${cfg.nvidiaAgent}`,
          provider: "nvidia",
          run: (deadlineMs) =>
            runOpenAIToolLoop({ ...baseArgs, provider: "nvidia", model: cfg.nvidiaAgent, timeoutMs: 15000, deadlineMs }),
        },
        {
          key: `groq:${cfg.groqPrimary}`,
          provider: "groq",
          run: (deadlineMs) =>
            runOpenAIToolLoop({ ...baseArgs, provider: "groq", model: cfg.groqPrimary, timeoutMs: 12000, deadlineMs }),
        },
        {
          key: `groq:${cfg.groqSmart}`,
          provider: "groq",
          run: (deadlineMs) =>
            runOpenAIToolLoop({ ...baseArgs, provider: "groq", model: cfg.groqSmart, timeoutMs: 12000, deadlineMs }),
        },
        {
          key: `nvidia:${cfg.nvidiaQwen}`,
          provider: "nvidia",
          run: (deadlineMs) =>
            runOpenAIToolLoop({ ...baseArgs, provider: "nvidia", model: cfg.nvidiaQwen, timeoutMs: 12000, deadlineMs }),
        },
        {
          key: `gemini:${cfg.geminiFast}`,
          provider: "gemini",
          run: (deadlineMs) =>
            runGeminiToolLoop({ ...baseArgs, model: cfg.geminiFast, timeoutMs: 12000, deadlineMs }),
        },
      ];

  const runnable = dedupeCandidates(rawCandidates).filter((c) => Boolean(getProviderKey(c.provider)));
  const deadlineMs = Date.now() + MAX_CS_CHAIN_MS;
  const errors: string[] = [];

  for (const step of runnable) {
    if (deadlineMs - Date.now() < MIN_CS_STEP_MS) {
      errors.push(`${step.key}: skipped (45s chain budget reached)`);
      break;
    }

    try {
      const result = await step.run(deadlineMs);
      if (!params.evalMode && params.channel !== "sim") {
        await updateCustomerMemory(params.senderId, history, params.messageText, result.reply);
      }
      return result;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  throw new Error(`All CS providers failed: ${errors.join(" | ")}`);
}
