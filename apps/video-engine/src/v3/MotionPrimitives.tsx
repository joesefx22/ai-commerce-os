import React from "react";
import { Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { BrandThemeV3, TimedWordV3 } from "./types";

export const KineticTitle: React.FC<{
  text: string;
  primaryColor: string;
  textColor: string;
  fontSize?: number;
}> = ({ text, primaryColor, textColor, fontSize = 86 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(/\s+/).filter(Boolean);
  const barWidth = interpolate(frame, [10, 28], [0, 240], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 22 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "12px 18px",
          direction: "rtl",
          padding: "0 40px",
        }}
      >
        {words.map((w, idx) => {
          const s = spring({
            frame: Math.max(0, frame - idx * 4),
            fps,
            config: { damping: 13, stiffness: 150 },
          });
          const isLast = idx === words.length - 1;
          return (
            <span
              key={idx}
              style={{
                fontSize,
                fontWeight: 900,
                lineHeight: 1.2,
                color: isLast ? primaryColor : textColor,
                opacity: s,
                transform: `translateY(${(1 - s) * 48}px) scale(${0.86 + s * 0.14})`,
                textShadow: isLast
                  ? `0 8px 34px ${primaryColor}77`
                  : "0 8px 28px rgba(0,0,0,0.85)",
              }}
            >
              {w}
            </span>
          );
        })}
      </div>
      <div
        style={{
          width: barWidth,
          height: 8,
          borderRadius: 99,
          background: `linear-gradient(90deg, transparent, ${primaryColor}, transparent)`,
          boxShadow: `0 0 24px ${primaryColor}`,
        }}
      />
    </div>
  );
};

export const FloatingProduct: React.FC<{
  mediaFile: string;
  primaryColor: string;
  surfaceColor: string;
  height?: number;
  zoomRange?: [number, number];
  durationInFrames: number;
}> = ({ mediaFile, primaryColor, surfaceColor, height = 680, zoomRange = [1.0, 1.09], durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 15, stiffness: 115 } });
  const floatY = Math.sin(frame / 14) * 10;
  const tilt = Math.sin(frame / 22) * 1.4;
  const scale = interpolate(frame, [0, Math.max(1, durationInFrames)], zoomRange, {
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transform: `translateY(${(1 - enter) * 60 + floatY}px) rotate(${tilt}deg) scale(${0.92 + enter * 0.08})`,
        opacity: enter,
      }}
    >
      <div
        style={{
          position: "absolute",
          width: 580,
          height: 580,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${primaryColor}55 0%, ${primaryColor}14 48%, transparent 72%)`,
          filter: "blur(24px)",
        }}
      />
      <div
        style={{
          position: "relative",
          width: 820,
          height,
          borderRadius: 42,
          border: `2px solid ${primaryColor}66`,
          backgroundColor: surfaceColor,
          overflow: "hidden",
          boxShadow: `0 32px 90px rgba(0,0,0,0.75), 0 0 55px ${primaryColor}28`,
        }}
      >
        {mediaFile ? (
          <Img
            src={staticFile(mediaFile)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${scale})`,
            }}
          />
        ) : null}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "linear-gradient(180deg, rgba(5,8,13,0.05) 55%, rgba(5,8,13,0.75) 100%)",
          }}
        />
      </div>
    </div>
  );
};

export const SpecCounterPill: React.FC<{
  label: string;
  index: number;
  primaryColor: string;
  textColor: string;
}> = ({ label, index, primaryColor, textColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const delay = 8 + index * 7;
  const enter = spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: { damping: 14, stiffness: 135 },
  });

  // عداد رقمي تلقائي لو المواصفة فيها رقم زي 365g أو 12K
  const numMatch = label.match(/(\d+(?:[.,]\d+)?)/);
  let animatedLabel = label;
  if (numMatch) {
    const rawNum = numMatch[1].replace(/,/g, "");
    const target = Number(rawNum);
    if (Number.isFinite(target) && target > 0) {
      const progress = interpolate(frame, [delay, delay + 20], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const current = Math.round(target * progress);
      animatedLabel = label.replace(numMatch[1], String(current));
    }
  }

  return (
    <div
      style={{
        backgroundColor: "rgba(12, 18, 28, 0.88)",
        border: `2px solid ${primaryColor}88`,
        borderRadius: 24,
        padding: "18px 30px",
        display: "flex",
        alignItems: "center",
        gap: 14,
        opacity: enter,
        transform: `translateX(${(1 - enter) * 80}px) scale(${0.92 + enter * 0.08})`,
        boxShadow: `0 14px 36px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.12)`,
      }}
    >
      <div
        style={{
          width: 14,
          height: 14,
          borderRadius: "50%",
          backgroundColor: primaryColor,
          boxShadow: `0 0 14px ${primaryColor}`,
        }}
      />
      <span style={{ fontSize: 34, fontWeight: 900, color: textColor, direction: "ltr" }}>
        {animatedLabel}
      </span>
    </div>
  );
};

export const ScanOverlay: React.FC<{
  primaryColor: string;
  durationInFrames: number;
}> = ({ primaryColor, durationInFrames }) => {
  const frame = useCurrentFrame();
  const cycle = (frame % Math.max(45, Math.floor(durationInFrames * 0.85))) / Math.max(45, Math.floor(durationInFrames * 0.85));
  const topPct = interpolate(cycle, [0, 0.5, 1], [6, 92, 6]);

  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          top: `${topPct}%`,
          left: 0,
          right: 0,
          height: 6,
          background: `linear-gradient(90deg, transparent, ${primaryColor}, #FFFFFF, ${primaryColor}, transparent)`,
          boxShadow: `0 0 36px 8px ${primaryColor}AA`,
        }}
      />
    </div>
  );
};

export const PriceStrikeCTA: React.FC<{
  priceText: string;
  oldPriceText: string;
  ctaText: string;
  brand: BrandThemeV3;
}> = ({ priceText, oldPriceText, ctaText, brand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const strikePct = interpolate(frame, [10, 26], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const priceSpring = spring({
    frame: Math.max(0, frame - 14),
    fps,
    config: { damping: 12, stiffness: 140 },
  });
  const ctaSpring = spring({
    frame: Math.max(0, frame - 24),
    fps,
    config: { damping: 13, stiffness: 130 },
  });
  const sweepX = interpolate(frame % 55, [0, 35, 55], [-260, 920, 920]);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
      {oldPriceText ? (
        <div
          style={{
            position: "relative",
            display: "inline-block",
            fontSize: 48,
            fontWeight: 800,
            color: "#94A3B8",
          }}
        >
          {oldPriceText}
          <div
            style={{
              position: "absolute",
              top: "52%",
              right: 0,
              width: `${strikePct}%`,
              height: 7,
              backgroundColor: brand.dangerColor,
              borderRadius: 6,
              transform: "rotate(-4deg)",
              boxShadow: `0 0 18px ${brand.dangerColor}`,
            }}
          />
        </div>
      ) : null}

      <div
        style={{
          fontSize: 102,
          fontWeight: 900,
          lineHeight: 1.05,
          color: brand.primaryColor,
          transform: `scale(${0.72 + priceSpring * 0.28})`,
          opacity: priceSpring,
          textShadow: `0 10px 44px ${brand.primaryColor}66`,
        }}
      >
        {priceText}
      </div>

      <div
        style={{
          position: "relative",
          marginTop: 14,
          backgroundColor: brand.primaryColor,
          color: brand.secondaryColor,
          padding: "24px 52px",
          borderRadius: 999,
          fontSize: 38,
          fontWeight: 900,
          overflow: "hidden",
          opacity: ctaSpring,
          transform: `translateY(${(1 - ctaSpring) * 32}px)`,
          boxShadow: `0 18px 50px ${brand.primaryColor}66`,
        }}
      >
        <span>{ctaText || `اطلب الآن — ${brand.brandName}`}</span>
        <div
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: sweepX,
            width: 140,
            background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.65), transparent)",
            transform: "skewX(-22deg)",
          }}
        />
      </div>
    </div>
  );
};

export const KaraokeCaptions: React.FC<{
  words: TimedWordV3[];
  primaryColor: string;
  textColor: string;
}> = ({ words, primaryColor, textColor }) => {
  const frame = useCurrentFrame();
  if (!words || words.length === 0) return null;

  // تجميع الكلمات في شرائح قصيرة (4 كلمات في السطر) مع إضاءة الكلمة المنطوقة حالياً
  const chunkSize = 4;
  let activeIdx = words.findIndex((w) => frame >= w.startFrame && frame <= w.endFrame);
  if (activeIdx === -1) {
    for (let i = words.length - 1; i >= 0; i--) {
      if (frame >= words[i].startFrame) {
        activeIdx = i;
        break;
      }
    }
    if (activeIdx === -1) activeIdx = 0;
  }

  const chunkIndex = Math.floor(activeIdx / chunkSize);
  const start = chunkIndex * chunkSize;
  const visibleWords = words.slice(start, start + chunkSize);

  return (
    <div
      style={{
        position: "absolute",
        bottom: 350,
        left: 64,
        right: 150,
        display: "flex",
        justifyContent: "center",
        zIndex: 40,
      }}
    >
      <div
        style={{
          backgroundColor: "rgba(5, 8, 14, 0.84)",
          border: `2px solid ${primaryColor}88`,
          borderRadius: 28,
          padding: "20px 34px",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: "8px 14px",
          direction: "rtl",
          boxShadow: "0 16px 42px rgba(0,0,0,0.65)",
        }}
      >
        {visibleWords.map((item, localIdx) => {
          const globalIdx = start + localIdx;
          const isCurrent = globalIdx === activeIdx;
          const isPast = globalIdx < activeIdx;
          const highlightColor = isCurrent
            ? primaryColor
            : item.isEmphasis && isPast
              ? "#FFFFFF"
              : textColor;

          return (
            <span
              key={globalIdx}
              style={{
                fontSize: 44,
                fontWeight: 900,
                lineHeight: 1.35,
                color: highlightColor,
                opacity: isCurrent ? 1 : isPast ? 0.92 : 0.7,
                transform: isCurrent ? "scale(1.1)" : "scale(1)",
                display: "inline-block",
                textShadow: isCurrent
                  ? `0 4px 20px ${primaryColor}99`
                  : "0 3px 10px rgba(0,0,0,0.85)",
              }}
            >
              {item.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};