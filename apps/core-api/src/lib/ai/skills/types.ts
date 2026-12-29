import {
  BRAND_REGISTRY,
  getBrandConfig,
  toBrandPromptContext,
  type BrandPromptContext,
} from "../../brands/registry";

export type { BrandPromptContext } from "../../brands/registry";

export type DistilledSkillId =
  | "hook-architect"
  | "humanizer-copy"
  | "competitive-intel"
  | "paid-social-strategist"
  | "offers-and-pricing"
  | "ecommerce-cro"
  | "social-media-strategist";

export type CustomerServiceSkillId =
  | "human-egyptian-persona"
  | "padel-tennis-expert"
  | "sales-and-objections"
  | "problem-solving"
  | "summarization-memory";

export type SkillId = DistilledSkillId | CustomerServiceSkillId;

export type SkillIntent =
  | "social_post"
  | "social_carousel"
  | "content_ideas"
  | "campaign_pack"
  | "competitor_spy"
  | "ads_spy"
  | "page_audit";

export interface SkillDefinition {
  id: SkillId;
  labelAr: string;
  category: "growth" | "cs";
  sources: string[];
  approxWords: number;
  commands: string[];
  build: (ctx: BrandPromptContext) => string;
}

export const ACE_GEAR_DEFAULT_CONTEXT: BrandPromptContext = toBrandPromptContext(
  BRAND_REGISTRY["ace-gear"]
);

export const AM_ELIXIR_DEFAULT_CONTEXT: BrandPromptContext = toBrandPromptContext(
  BRAND_REGISTRY["am-elixir"]
);

export function getDefaultBrandContext(clientId?: string): BrandPromptContext {
  return toBrandPromptContext(getBrandConfig(clientId));
}

export function resolveBrandContext(brand?: Partial<BrandPromptContext>): BrandPromptContext {
  const base = getDefaultBrandContext(brand?.clientId);
  if (!brand) return base;
  return {
    ...base,
    ...brand,
    avoidWords: brand.avoidWords ? [...brand.avoidWords] : base.avoidWords,
  };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}
