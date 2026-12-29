import { formatEgpFromMinor, getSupabaseAdmin } from "../db/supabase";
import { SKILL_SOCIAL_STRATEGIST } from "../ai/skills/social-media-strategist";

interface InventoryRow {
  title_ar: string;
  label: string;
  price_minor: number;
  available: number;
  is_low_stock: boolean;
}

interface CommentRow {
  intent: string;
  comment_text: string;
  meta_comment_id: string;
}

interface ChatMsgRow {
  content: string;
}

async function callFastIdeasAI(prompt: string): Promise<{ text: string; provider: string } | null> {
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (geminiKey) {
    for (const model of ["gemini-2.5-flash", "gemini-2.0-flash"]) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: SKILL_SOCIAL_STRATEGIST }] },
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.7 },
            }),
            signal: AbortSignal.timeout(14000),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim() || "";
          if (text.length > 40) return { text, provider: `gemini:${model}` };
        }
      } catch {
        // try next model
      }
    }
  }

  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (groqKey) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          temperature: 0.7,
          messages: [
            { role: "system", content: SKILL_SOCIAL_STRATEGIST },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim() || "";
        if (text.length > 40) return { text, provider: "groq:llama-3.3-70b" };
      }
    } catch {
      // fall through
    }
  }

  return null;
}

export async function generateContentIdeasFromRealData(clientId = "ace-gear"): Promise<string> {
  const db = getSupabaseAdmin();
  if (!db) {
    return "⚠️ Supabase admin client غير مهيأ — راجع مفاتيح الداتابيز في Vercel.";
  }

  const [invRes, commentsRes, chatsRes] = await Promise.all([
    db
      .from("v_ops_inventory")
      .select("title_ar,label,price_minor,available,is_low_stock")
      .order("available", { ascending: true })
      .limit(12),
    db
      .from("social_comments")
      .select("intent,comment_text,meta_comment_id")
      .eq("client_id", clientId)
      .neq("intent", "spam")
      .order("created_at", { ascending: false })
      .limit(25),
    db
      .from("ops_chat_messages")
      .select("content")
      .eq("role", "user")
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const inventory = ((invRes.data || []) as InventoryRow[]).filter((r) => r.available > 0);
  const lowStock = inventory.filter((r) => r.is_low_stock || r.available <= 2);
  const comments = ((commentsRes.data || []) as CommentRow[]).filter(
    (c) => !String(c.meta_comment_id || "").startsWith("sim_")
  );
  const chats = (chatsRes.data || []) as ChatMsgRow[];

  const invSummary = inventory.length
    ? inventory
        .slice(0, 8)
        .map((r) => `- ${r.title_ar} (${r.label}) | متاح: ${r.available} | السعر: ${formatEgpFromMinor(r.price_minor)} ج.م`)
        .join("\n")
    : "لا توجد بيانات مخزون متاحة حالياً.";

  const commentsSummary = comments.length
    ? comments
        .slice(0, 12)
        .map((c) => `- [${c.intent}] ${c.comment_text.slice(0, 120)}`)
        .join("\n")
    : "لا توجد كومنتات فعلية بعد (لسه ربط Meta مؤجل).";

  const chatsSummary = chats.length
    ? chats
        .slice(0, 10)
        .map((m) => `- ${m.content.slice(0, 120)}`)
        .join("\n")
    : "لا توجد رسائل عملاء مسجلة بعد.";

  const prompt = `بناءً على البيانات الحقيقية دي من متجر Ace Gear Store (ممنوع تأليف أي سعر أو كمية غير موجودة تحت)، اقترح 3 أفكار محتوى جاهزة للتنفيذ دلوقتي:
1) فكرة Carousel تعليمي أو مقارنة.
2) فكرة Card أو Story لمنتج حقيقي (يفضل من الكميات القليلة لو موجودة).
3) فكرة Reel تجيب تفاعل وتكسر اعتراض شائع.

لكل فكرة اكتب بإيجاز بالعامية المصرية وبدون رموز ماركداون:
- النوع والمحور
- الهوك (أول جملة توقف السكرول)
- ليه الفكرة دي مناسبة دلوقتي بناءً على البيانات
- أمر تليجرام جاهز ينسخه الأدمن فوراً (/carousel ... أو /card ...)

بيانات المخزون المتاح فعلياً:
${invSummary}

أحدث الكومنتات الحقيقية:
${commentsSummary}

أحدث أسئلة العملاء في الشات:
${chatsSummary}`;

  const ai = await callFastIdeasAI(prompt);
  if (ai) {
    return [
      `💡 خطة أفكار المحتوى من بياناتك الحقيقية (${ai.provider})`,
      `المصادر: ${inventory.length} منتج متاح (${lowStock.length} قليل المخزون) | ${comments.length} كومنت | ${chats.length} رسالة`,
      "",
      ai.text,
    ].join("\n");
  }

  // Fallback حتمي مبني على المخزون الفعلي لو موديلات الـ AI وقعت
  const lines = [
    "💡 أفكار محتوى سريعة من المخزون الفعلي (بدون AI):",
    `المصادر: ${inventory.length} منتج متاح | ${lowStock.length} كمية محدودة`,
    "",
  ];
  if (lowStock[0]) {
    const p = lowStock[0];
    lines.push(
      `1) ستوري/بوست ندرة حقيقية (${p.available} قطعة متاحة فقط):`,
      `/card ${p.title_ar} | ${formatEgpFromMinor(p.price_minor)} ج.م | متاح ${p.available} فقط`,
      ""
    );
  }
  lines.push(
    "2) كاروسيل تعليمي (أعلى حفظ Save):",
    "/carousel 3 أخطاء وانت بتشتري مضرب بادل أو تنس مستعمل",
    "",
    "3) فكرة ريل:",
    "شرح خطوات الفحص الفني لأي قطعة قبل الشحن لضمان الأصالة 100%."
  );
  return lines.join("\n");
}