import React from "react";
import { Composition } from "remotion";
import { AceProductReel, type AceReelProps } from "./AceProductReel";

const defaultProps: AceReelProps = {
  title: "مضرب بادل بابولات Technical Viper 2026",
  subtitle: "كربون 12K أصلي 100% — شحن مجاني لكل مصر",
  priceEgp: "11,500",
  oldPriceEgp: "12,900",
  badge: "أصلي ومفحوص 100%",
  accentColor: "#00B8FF",
  imageUrl: "https://ace-gear-store-3vk1.vercel.app/images/cards/padel-card.webp",
  cta: "اطلب الآن من Ace Gear Store",
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="AceProductReel"
      component={AceProductReel as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={210}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={defaultProps as unknown as Record<string, unknown>}
    />
  );
};