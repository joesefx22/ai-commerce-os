export type VisualArchetype = "cinematic" | "dynamic" | "luxury";

export interface BrandThemeV3 {
  clientId?: string;
  brandName: string;
  brandNameAr: string;
  primaryColor: string;
  secondaryColor: string;
  surfaceColor: string;
  textColor: string;
  dangerColor: string;
  fontAr: string;
  archetype: VisualArchetype;
  ctaFooterText?: string;
}

export interface TimedWordV3 {
  word: string;
  startFrame: number;
  endFrame: number;
  isEmphasis: boolean;
  isLtr: boolean;
  lineIndex: number;
}

export interface StudioSceneV3 {
  sceneId: string;
  role: "hook" | "product_reveal_specs" | "trust_and_craft" | "offer_and_cta" | string;
  displayText: string;
  backdropWord: string;
  displayMetrics: string[];
  oldPriceDisplay: string;
  ctaDisplay: string;
  footerText?: string;
  subtitleText: string;
  mediaFile: string;
  mediaType: "image" | "video" | "none";
  hasAlpha: boolean;
  identityLocked: boolean;
  startFrame: number;
  coreDurationInFrames: number;
  words: TimedWordV3[];
}

export interface StudioReelV3Props {
  projectId: string;
  brand: BrandThemeV3;
  audioFile: string;
  totalDurationInFrames: number;
  overlapFrames: number;
  scenes: StudioSceneV3[];
}