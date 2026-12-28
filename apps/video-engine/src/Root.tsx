import React from "react";
import { Composition } from "remotion";
import { AceProductReel, type AceReelV2Props } from "./AceProductReel";

const defaultProps: AceReelV2Props = {
  title: "مضرب بادل بابولات Technical Viper 2026",
  priceEgp: "11,500",
  oldPriceEgp: "12,900",
  accentColor: "#00B8FF",
  badge: "أصلي ومفحوص 100%",
  audioFile: "",
  totalDurationInFrames: 420,
  scenes: [
    {
      type: "hook",
      headline: "بتضرب سماش والكرة مش بتخلص؟",
      caption: "الفرق في المضرب اللي في إيدك!",
      voiceText: "لو بتلعب بادل ومحتاج باور أعلى في السماش، شوف المضرب ده.",
      bullets: ["أداء احترافي", "أصلي 100%"],
      imageFile: "",
      durationInFrames: 105,
    },
    {
      type: "specs",
      headline: "مضرب بادل بابولات Technical Viper 2026",
      caption: "كربون 12K • وزن 365 جم • شكل ماسي",
      voiceText: "جاي بكربون 12K ووزن 365 جرام وشكل ماسي يديك أعلى باور في الملعب.",
      bullets: ["كربون 12K", "وزن 365 جم", "شكل ماسي"],
      imageFile: "",
      durationInFrames: 115,
    },
    {
      type: "trust",
      headline: "أصلي ومفحوص 100%",
      caption: "شحن مجاني فوق 6,000 ج.م",
      voiceText: "كل قطعة بتتفحص قبل الشحن، والدفع إنستاباي أو عند الاستلام.",
      bullets: ["فحص فني كامل", "شحن مجاني", "InstaPay أو COD"],
      imageFile: "",
      durationInFrames: 100,
    },
    {
      type: "cta",
      headline: "11,500 ج.م",
      caption: "بدل 12,900 ج.م — الكمية محدودة!",
      voiceText: "سعره دلوقتي 11,500 جنيه بدل 12,900. اطلبه من إيس جير ستور!",
      bullets: ["اطلب الآن من Ace Gear Store"],
      imageFile: "",
      durationInFrames: 100,
    },
  ],
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="AceProductReel"
      component={AceProductReel as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={420}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={defaultProps as unknown as Record<string, unknown>}
      calculateMetadata={({ props }) => {
        const p = props as unknown as AceReelV2Props;
        return {
          durationInFrames: Math.max(150, Number(p.totalDurationInFrames) || 420),
        };
      }}
    />
  );
};