export interface BrandThemeV3 {
  brandName: string;
  brandNameAr: string;
  primaryColor: string;
  secondaryColor: string;
  surfaceColor: string;
  textColor: string;
  dangerColor: string;
  fontAr: string;
  pacing: "cinematic" | "dynamic" | "luxury";
}

export interface TimedWordV3 {
  word: string;
  startFrame: number;
  endFrame: number;
  isEmphasis: boolean;
}

export interface StudioSceneV3 {
  sceneId: string;
  role: "hook" | "product_reveal_specs" | "trust_and_craft" | "offer_and_cta" | string;
  displayText: string;
  displayMetrics: string[];
  oldPriceDisplay: string;
  ctaDisplay: string;
  subtitleText: string;
  mediaFile: string;
  mediaType: "image" | "video" | "none";
  identityLocked: boolean;
  durationInFrames: number;
  words: TimedWordV3[];
}

export interface StudioReelV3Props {
  projectId: string;
  brand: BrandThemeV3;
  audioFile: string;
  totalDurationInFrames: number;
  scenes: StudioSceneV3[];
}