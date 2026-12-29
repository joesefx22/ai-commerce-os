import React from "react";
import { Composition } from "remotion";
import { AceProductReel, type AceReelV2Props } from "./AceProductReel";
import { StudioReelV3 } from "./v3/StudioReelV3";
import type { StudioReelV3Props } from "./v3/types";

const defaultV2Props: AceReelV2Props = {
  title: "مضرب بادل بابولات Technical Viper 2026",
  priceEgp: "11,500",
  oldPriceEgp: "12,900",
  accentColor: "#00B8FF",
  badge: "أصلي ومفحوص 100%",
  audioFile: "",
  totalDurationInFrames: 420,
  scenes: [],
};

const defaultV3Props: StudioReelV3Props = {
  projectId: "golden-01-cinematic",
  brand: {
    clientId: "ace-gear",
    brandName: "Ace Gear Store",
    brandNameAr: "إيس جير ستور",
    primaryColor: "#00B8FF",
    secondaryColor: "#07090D",
    surfaceColor: "#101620",
    textColor: "#F7F7F5",
    dangerColor: "#FF4D5E",
    fontAr: "Cairo",
    archetype: "cinematic",
    ctaFooterText: "أصلي 100% • فحص فني كامل • شحن مجاني فوق 6,000 ج.م",
  },
  audioFile: "",
  totalDurationInFrames: 540,
  overlapFrames: 10,
  scenes: [
    {
      sceneId: "scene_01",
      role: "hook",
      displayText: "النقطة بتخلص هنا.",
      backdropWord: "POWER",
      displayMetrics: [],
      oldPriceDisplay: "",
      ctaDisplay: "",
      subtitleText: "لما الكورة تطلع عالية قدام النت، المضرب ده معمول عشان النقطة تخلص هنا.",
      mediaFile: "",
      mediaType: "none",
      hasAlpha: false,
      identityLocked: false,
      startFrame: 0,
      coreDurationInFrames: 120,
      words: [],
    },
  ],
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="StudioReelV3"
        component={StudioReelV3 as unknown as React.FC<Record<string, unknown>>}
        durationInFrames={540}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultV3Props as unknown as Record<string, unknown>}
        calculateMetadata={({ props }) => {
          const p = props as unknown as StudioReelV3Props;
          return {
            durationInFrames: Math.max(150, Number(p.totalDurationInFrames) || 540),
          };
        }}
      />
      <Composition
        id="AceProductReel"
        component={AceProductReel as unknown as React.FC<Record<string, unknown>>}
        durationInFrames={420}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultV2Props as unknown as Record<string, unknown>}
        calculateMetadata={({ props }) => {
          const p = props as unknown as AceReelV2Props;
          return {
            durationInFrames: Math.max(150, Number(p.totalDurationInFrames) || 420),
          };
        }}
      />
    </>
  );
};