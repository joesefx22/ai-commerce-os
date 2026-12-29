import { SKILL_HUMAN_PERSONA } from "./human-egyptian-persona";
import { SKILL_MARKETING_HOOKS } from "./marketing-hooks";
import { SKILL_PADEL_TENNIS_EXPERT } from "./padel-tennis-expert";
import { SKILL_PROBLEM_SOLVING } from "./problem-solving";
import { SKILL_SALES_OBJECTIONS } from "./sales-and-objections";
import { SKILL_SUMMARIZATION_MEMORY } from "./summarization-memory";

export type CustomerIntent =
  | "catalog"
  | "sales_haggle"
  | "order"
  | "tracking"
  | "complaint"
  | "general";

export function buildSystemPromptForIntent(params: {
  intent: CustomerIntent;
  frustrated: boolean;
  customerMemory?: string;
}): string {
  const sections: string[] = [SKILL_HUMAN_PERSONA];

  if (
    params.intent === "catalog" ||
    params.intent === "sales_haggle" ||
    params.intent === "order" ||
    params.intent === "general"
  ) {
    sections.push(SKILL_PADEL_TENNIS_EXPERT);
  }

  if (
    params.intent === "sales_haggle" ||
    params.intent === "order" ||
    params.intent === "catalog"
  ) {
    sections.push(SKILL_SALES_OBJECTIONS);
  }

  // مهارة التصعيد وحل المشاكل تبقى حاضرة دائماً في الشكاوى أو كقاعدة أمان مختصرة
  if (params.intent === "complaint" || params.frustrated) {
    sections.push(SKILL_PROBLEM_SOLVING);
  } else {
    sections.push(
      "تذكير تصعيد سريع: لو العميل اشتكى من عيب/خدش/تأخير/دفع أو طلب استرجاع أو شراء جملة، استدعِ escalate_to_human فوراً."
    );
  }

  if (params.customerMemory && params.customerMemory.trim()) {
    sections.push(
      `=== ذاكرة العميل من محادثات سابقة (استفد منها بلطف بدون ما تذكر إن عندك ملف ذاكرة) ===\n${params.customerMemory.trim()}`
    );
  }

  return sections.join("\n\n");
}

export { SKILL_MARKETING_HOOKS, SKILL_SUMMARIZATION_MEMORY };
export {
  composeSkillPrompt,
  getSkillById,
  getSkillRouterSummary,
  GROWTH_SKILL_IDS,
  INTENT_SKILL_MAP,
  listRegisteredSkills,
  SKILL_REGISTRY,
  type ComposedSkillPrompt,
} from "./router";
export {
  ACE_GEAR_DEFAULT_CONTEXT,
  AM_ELIXIR_DEFAULT_CONTEXT,
  countWords,
  getDefaultBrandContext,
  resolveBrandContext,
  type BrandPromptContext,
  type CustomerServiceSkillId,
  type DistilledSkillId,
  type SkillDefinition,
  type SkillId,
  type SkillIntent,
} from "./types";
