import { SKILL_COMPETITIVE_INTEL } from "./competitive-intel";
import { SKILL_ECOMMERCE_CRO } from "./ecommerce-cro";
import { SKILL_HOOK_ARCHITECT } from "./hook-architect";
import { SKILL_HUMAN_PERSONA } from "./human-egyptian-persona";
import { SKILL_HUMANIZER_COPY } from "./humanizer-copy";
import { SKILL_OFFERS_AND_PRICING } from "./offers-and-pricing";
import { SKILL_PADEL_TENNIS_EXPERT } from "./padel-tennis-expert";
import { SKILL_PAID_SOCIAL_STRATEGIST } from "./paid-social-strategist";
import { SKILL_PROBLEM_SOLVING } from "./problem-solving";
import { SKILL_SALES_OBJECTIONS } from "./sales-and-objections";
import { SKILL_SOCIAL_MEDIA_STRATEGIST } from "./social-media-strategist";
import { SKILL_SUMMARIZATION_MEMORY } from "./summarization-memory";
import {
  ACE_GEAR_DEFAULT_CONTEXT,
  countWords,
  resolveBrandContext,
  type BrandPromptContext,
  type DistilledSkillId,
  type SkillDefinition,
  type SkillId,
  type SkillIntent,
} from "./types";

const CS_SKILL_DEFINITIONS: SkillDefinition[] = [
  {
    id: "human-egyptian-persona",
    labelAr: "شخصية خدمة العملاء المصرية (CS)",
    category: "cs",
    sources: ["humanizer"],
    approxWords: countWords(SKILL_HUMAN_PERSONA),
    commands: ["CS Agent", "/sim_customer"],
    build: () => SKILL_HUMAN_PERSONA,
  },
  {
    id: "padel-tennis-expert",
    labelAr: "الخبير الفني في البادل والتنس (CS)",
    category: "cs",
    sources: ["product-catalog"],
    approxWords: countWords(SKILL_PADEL_TENNIS_EXPERT),
    commands: ["CS Agent", "/sim_customer"],
    build: () => SKILL_PADEL_TENNIS_EXPERT,
  },
  {
    id: "sales-and-objections",
    labelAr: "الاعتراضات والفصال وإقفال البيعة (CS)",
    category: "cs",
    sources: ["sales-objections"],
    approxWords: countWords(SKILL_SALES_OBJECTIONS),
    commands: ["CS Agent", "/sim_customer"],
    build: () => SKILL_SALES_OBJECTIONS,
  },
  {
    id: "problem-solving",
    labelAr: "حل المشاكل وبوابة التصعيد (CS)",
    category: "cs",
    sources: ["support-escalation"],
    approxWords: countWords(SKILL_PROBLEM_SOLVING),
    commands: ["CS Agent", "/sim_customer"],
    build: () => SKILL_PROBLEM_SOLVING,
  },
  {
    id: "summarization-memory",
    labelAr: "الذاكرة الآمنة بدون PII (CS)",
    category: "cs",
    sources: ["memory-redaction"],
    approxWords: countWords(SKILL_SUMMARIZATION_MEMORY),
    commands: ["CS Memory"],
    build: () => SKILL_SUMMARIZATION_MEMORY,
  },
];

export {
  ACE_GEAR_DEFAULT_CONTEXT,
  AM_ELIXIR_DEFAULT_CONTEXT,
  getDefaultBrandContext,
  resolveBrandContext,
} from "./types";

export const GROWTH_SKILL_IDS: readonly DistilledSkillId[] = [
  "hook-architect",
  "humanizer-copy",
  "competitive-intel",
  "paid-social-strategist",
  "offers-and-pricing",
  "ecommerce-cro",
  "social-media-strategist",
];

export const SKILL_REGISTRY: Record<SkillId, SkillDefinition> = {
  "hook-architect": SKILL_HOOK_ARCHITECT,
  "humanizer-copy": SKILL_HUMANIZER_COPY,
  "competitive-intel": SKILL_COMPETITIVE_INTEL,
  "paid-social-strategist": SKILL_PAID_SOCIAL_STRATEGIST,
  "offers-and-pricing": SKILL_OFFERS_AND_PRICING,
  "ecommerce-cro": SKILL_ECOMMERCE_CRO,
  "social-media-strategist": SKILL_SOCIAL_MEDIA_STRATEGIST,
  "human-egyptian-persona": CS_SKILL_DEFINITIONS[0],
  "padel-tennis-expert": CS_SKILL_DEFINITIONS[1],
  "sales-and-objections": CS_SKILL_DEFINITIONS[2],
  "problem-solving": CS_SKILL_DEFINITIONS[3],
  "summarization-memory": CS_SKILL_DEFINITIONS[4],
};

export const INTENT_SKILL_MAP: Record<SkillIntent, DistilledSkillId[]> = {
  social_post: ["social-media-strategist", "humanizer-copy"],
  social_carousel: ["social-media-strategist", "hook-architect"],
  content_ideas: ["social-media-strategist", "offers-and-pricing"],
  campaign_pack: ["paid-social-strategist", "offers-and-pricing"],
  competitor_spy: ["competitive-intel", "ecommerce-cro"],
  ads_spy: ["competitive-intel", "paid-social-strategist"],
  page_audit: ["ecommerce-cro", "humanizer-copy"],
};

const INTENT_LABELS_AR: Record<SkillIntent, { label: string; commands: string }> = {
  social_post: { label: "كابشن بوست/كارت", commands: "/post, /card" },
  social_carousel: { label: "كاروسيل 5 سلايدات", commands: "/carousel" },
  content_ideas: { label: "أفكار المحتوى", commands: "/ideas" },
  campaign_pack: { label: "حزمة الحملة والإعلان", commands: "/campaign" },
  competitor_spy: { label: "تحليل موقع منافس", commands: "/spy" },
  ads_spy: { label: "رادار إعلانات ميتا", commands: "/ads_spy" },
  page_audit: { label: "مراجعة صفحة منتج", commands: "page_audit" },
};

export interface ComposedSkillPrompt {
  systemPrompt: string;
  skillIds: SkillId[];
  estimatedWords: number;
}

export function getSkillById(id: SkillId): SkillDefinition {
  return SKILL_REGISTRY[id];
}

export function listRegisteredSkills(category?: "growth" | "cs"): SkillDefinition[] {
  const all = Object.values(SKILL_REGISTRY);
  if (!category) return all;
  return all.filter((s) => s.category === category);
}

export function composeSkillPrompt(
  intent: SkillIntent,
  brand?: Partial<BrandPromptContext>
): ComposedSkillPrompt {
  const ctx = resolveBrandContext(brand);
  const skillIds = INTENT_SKILL_MAP[intent];
  const sections = skillIds.map((id) => SKILL_REGISTRY[id].build(ctx));
  const systemPrompt = sections.join("\n\n");
  const estimatedWords = countWords(systemPrompt);

  return {
    systemPrompt,
    skillIds: [...skillIds],
    estimatedWords,
  };
}

export function getSkillRouterSummary(brand?: Partial<BrandPromptContext>): string {
  const ctx = resolveBrandContext(brand ?? ACE_GEAR_DEFAULT_CONTEXT);
  const growthSkills = GROWTH_SKILL_IDS.map((id) => SKILL_REGISTRY[id]);
  const csSkills = listRegisteredSkills("cs");

  const skillLines = growthSkills.map((s, idx) => {
    const actualWords = countWords(s.build(ctx));
    const cmdList = s.commands.length > 0 ? s.commands.join("، ") : "داخلي";
    return `${idx + 1}) ${s.labelAr} (${s.id})\n   • المصادر: ${s.sources.length} مهارة (${s.sources.join(", ")})\n   • الميزانية: ${actualWords} / 400 كلمة | الأوامر: ${cmdList}`;
  });

  const intentLines = (Object.keys(INTENT_SKILL_MAP) as SkillIntent[]).map((intent) => {
    const composed = composeSkillPrompt(intent, ctx);
    const meta = INTENT_LABELS_AR[intent];
    return `• ${meta.commands} (${meta.label}): ${composed.skillIds.join(" + ")} (~${composed.estimatedWords} / 900 كلمة)`;
  });

  return [
    `🧠 راوتر مهارات 7oksha الذكي (Multi-Tenant Brand-Aware)`,
    `البراند النشط حالياً: ${ctx.brandName} (${ctx.brandNameAr}) — لتبديله استخدم /brand`,
    "",
    `📚 مهارات النمو والتسويق المقطّرة (${growthSkills.length} وحدات <= 400 كلمة):`,
    ...skillLines,
    "",
    "🎯 توزيع الحقن الديناميكي (حد أقصى مهارتين <= 900 كلمة لكل أمر):",
    ...intentLines,
    "",
    `🛡️ مهارات خدمة العملاء المعزولة (CS Agent — ${csSkills.length} مهارات ثابتة بدون تضخيم):`,
    csSkills.map((s) => `• ${s.id} (~${s.approxWords} كلمة)`).join("\n"),
    "",
    "✅ عزل البراندات مفعّل عبر Central Brand Registry بدون أي اعتماد على ملفات .agents وقت التشغيل.",
  ].join("\n");
}
