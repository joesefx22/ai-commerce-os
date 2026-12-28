import React from "react";
import { Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { BrandThemeV3, TimedWordV3, VisualArchetype } from "./types";

export const KineticTitle: React.FC<{
  text: string;
  primaryColor: string;
  textColor: string;
  archetype: VisualArchetype;
  fontSize?: number;
}> = ({ text, primaryColor, textColor, archetype, fontSize = 96 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(/\s+/).filter(Boolean);

  const lineW = interpolate(frame, [8, 24], [0, 300], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 28 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "12px 22px",
          direction: "rtl",
          padding: "0 52px",
        }}
      >
        {words.map((w, idx) => {
          const delay = idx * (archetype === "luxury" ? 5 : 3);
          const s =
            archetype === "luxury"
              ? interpolate(frame, [delay, delay + 18], [0, 1], {
                  extrapolateLeft: "clamp",
                  extrapolateRight: "clamp",
                  easing: Easing.bezier(0.22, 1, 0.36, 1),
                })
              : spring({
                  frame: Math.max(0, frame - delay),
                  fps,
                  config: { damping: 12, stiffness: 185 },
                });

          const isLast = idx === words.length - 1;
          return (
            <span
              key={idx}
              style={{
                display: "inline-block",
                overflow: "hidden",
                padding: "4px 6px 14px 6px",
              }}
            >
              <span
                style={{
                  display: "inline-block",
                  fontSize,
                  fontWeight: 900,
                  lineHeight: 1.15,
                  color: isLast ? primaryColor : textColor,
                  opacity: interpolate(s, [0, 0.35, 1], [0, 1, 1]),
                  transform: `translateY(${(1 - s) * 115}%) scale(${0.92 + s * 0.08})`,
                  textShadow: isLast
                    ? `0 12px 42px ${primaryColor}88`
                    : "0 10px 30px rgba(0,0,0,0.92)",
                }}
              >
                {w}
              </span>
            </span>
          );
        })}
      </div>
      <div
        style={{
          width: lineW,
          height: 8,
          borderRadius: 99,
          background: `linear-gradient(90deg, transparent, ${primaryColor}, #FFFFFF, ${primaryColor}, transparent)`,
          boxShadow: `0 0 28px ${primaryColor}`,
        }}
      />
    </div>
  );
};

export const HeroProductStage: React.FC<{
  mediaFile: string;
  hasAlpha: boolean;
  primaryColor: string;
  archetype: VisualArchetype;
  height?: number;
  macroMode?: boolean;
  durationInFrames: number;
}> = ({
  mediaFile,
  hasAlpha,
  primaryColor,
  archetype,
  height = 680,
  macroMode = false,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter =
    archetype === "luxury"
      ? interpolate(frame, [0, 22], [0, 1], {
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        })
      : spring({ frame, fps, config: { damping: 13, stiffness: 135 } });

  const floatY = Math.sin(frame / (archetype === "luxury" ? 24 : 13)) * (archetype === "luxury" ? 7 : 12);
  const rotY = Math.sin(frame / 20) * (archetype === "luxury" ? 3 : 7);
  const rotX = Math.cos(frame / 26) * (archetype === "luxury" ? 1.5 : 3.5);
  const sheenX = interpolate(frame % 65, [0, 32, 65], [-380, 1100, 1100]);

  const zoom = macroMode
    ? interpolate(frame, [0, Math.max(1, durationInFrames)], [1.34, 1.48], { extrapolateRight: "clamp" })
    : interpolate(frame, [0, Math.max(1, durationInFrames)], [1.02, 1.12], { extrapolateRight: "clamp" });

  const panX = macroMode
    ? interpolate(frame, [0, Math.max(1, durationInFrames)], [-28, 28], { extrapolateRight: "clamp" })
    : 0;

  if (!mediaFile) return null;

  // وضع المنتج المفرّغ الحقيقي (Transparent Cutout PNG): يطير في 3D بلا أي إطار
  if (hasAlpha && !macroMode) {
    return (
      <div
        style={{
          position: "relative",
          width: "100%",
          height,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          perspective: 1200,
        }}
      >
        <div
          style={{
            position: "absolute",
            width: 560,
            height: 560,
            borderRadius: "50%",
            background: `radial-gradient(circle, ${primaryColor}5A 0%, ${primaryColor}16 48%, transparent 72%)`,
            filter: "blur(26px)",
            transform: `scale(${0.92 + Math.sin(frame / 16) * 0.08})`,
          }}
        />
        <Img
          src={staticFile(mediaFile)}
          style={{
            maxWidth: "82%",
            maxHeight: height,
            objectFit: "contain",
            opacity: enter,
            transform: `translateY(${(1 - enter) * 80 + floatY}px) rotateY(${rotY}deg) rotateX(${rotX}deg) scale(${0.86 + enter * 0.14})`,
            filter: `drop-shadow(0 36px 42px rgba(0,0,0,0.88)) drop-shadow(0 0 28px ${primaryColor}55)`,
          }}
        />
      </div>
    );
  }

  // وضع الصورة الكاملة بدون إطار مربع جامد: حواف مذابة سينمائياً + عمق 3D + لمعة زجاجية
  const maskStyle = macroMode
    ? "radial-gradient(ellipse 90% 88% at 50% 48%, #000 58%, transparent 100%)"
    : "radial-gradient(ellipse 86% 84% at 50% 48%, #000 56%, transparent 98%)";

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        perspective: 1300,
      }}
    >
      {/* هالة Rim Light خلف المنتج */}
      <div
        style={{
          position: "absolute",
          width: 680,
          height: height * 0.86,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${primaryColor}52 0%, ${primaryColor}12 52%, transparent 74%)`,
          filter: "blur(34px)",
        }}
      />

      <div
        style={{
          position: "relative",
          width: 920,
          height,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 70 + floatY}px) rotateY(${rotY * 0.65}deg) rotateX(${rotX * 0.65}deg) scale(${0.9 + enter * 0.1})`,
          WebkitMaskImage: maskStyle,
          maskImage: maskStyle,
          overflow: "hidden",
        }}
      >
        <Img
          src={staticFile(mediaFile)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: macroMode ? "50% 32%" : "50% 50%",
            transform: `translateX(${panX}px) scale(${zoom})`,
            filter: macroMode ? "contrast(1.12) saturate(1.12)" : "contrast(1.06)",
          }}
        />
        {/* لمعة ضوئية عابرة ناعمة */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `linear-gradient(110deg, transparent 35%, rgba(255,255,255,0.16) 50%, transparent 65%)`,
            transform: `translateX(${sheenX}px)`,
            pointerEvents: "none",
          }}
        />
      </div>

      {/* زوايا HUD رفيعة جداً في وضع الماكرو للفحص الفني */}
      {macroMode ? (
        <div
          style={{
            position: "absolute",
            width: 780,
            height: height - 60,
            pointerEvents: "none",
          }}
        >
          {[
            { top: 0, left: 0, borderTop: `3px solid ${primaryColor}`, borderLeft: `3px solid ${primaryColor}` },
            { top: 0, right: 0, borderTop: `3px solid ${primaryColor}`, borderRight: `3px solid ${primaryColor}` },
            { bottom: 0, left: 0, borderBottom: `3px solid ${primaryColor}`, borderLeft: `3px solid ${primaryColor}` },
            { bottom: 0, right: 0, borderBottom: `3px solid ${primaryColor}`, borderRight: `3px solid ${primaryColor}` },
          ].map((corner, i) => (
            <div
              key={i}
              style={{
                position: "absolute",
                width: 44,
                height: 44,
                ...corner,
                opacity: 0.85,
              }}
            />
          ))}
        </div>
      ) : null}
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

  const delay = 6 + index * 6;
  const enter = spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: { damping: 12, stiffness: 165 },
  });

  const numMatch = label.match(/(\d+(?:[.,]\d+)?)/);
  let animatedLabel = label;
  if (numMatch) {
    const rawNum = numMatch[1].replace(/,/g, "");
    const target = Number(rawNum);
    if (Number.isFinite(target) && target > 0) {
      const progress = interpolate(frame, [delay, delay + 18], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });
      const current = Math.round(target * progress);
      animatedLabel = label.replace(numMatch[1], String(current));
    }
  }

  return (
    <div
      style={{
        backgroundColor: "rgba(9, 15, 24, 0.86)",
        border: `1.5px solid ${primaryColor}88`,
        borderRadius: 22,
        padding: "16px 28px",
        display: "flex",
        alignItems: "center",
        gap: 14,
        opacity: enter,
        transform: `translateY(${(1 - enter) * 44}px) scale(${0.88 + enter * 0.12})`,
        boxShadow: `0 16px 36px rgba(0,0,0,0.55), 0 0 22px ${primaryColor}22`,
      }}
    >
      <div
        style={{
          width: 12,
          height: 12,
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
  const period = Math.max(42, Math.floor(durationInFrames * 0.72));
  const cycle = (frame % period) / period;
  const topPct = interpolate(cycle, [0, 0.5, 1], [12, 86, 12]);

  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          top: `${topPct}%`,
          left: 110,
          right: 110,
          height: 5,
          background: `linear-gradient(90deg, transparent, ${primaryColor}, #FFFFFF, ${primaryColor}, transparent)`,
          boxShadow: `0 0 34px 8px ${primaryColor}BB`,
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

  const strikePct = interpolate(frame, [6, 20], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const priceSpring = spring({
    frame: Math.max(0, frame - 10),
    fps,
    config: { damping: 10, stiffness: 170 },
  });
  const ctaSpring = spring({
    frame: Math.max(0, frame - 18),
    fps,
    config: { damping: 12, stiffness: 145 },
  });
  const sweepX = interpolate(frame % 48, [0, 30, 48], [-240, 880, 880]);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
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
          fontSize: 108,
          fontWeight: 900,
          lineHeight: 1.02,
          color: brand.primaryColor,
          transform: `scale(${0.65 + priceSpring * 0.35})`,
          opacity: priceSpring,
          textShadow: `0 12px 46px ${brand.primaryColor}77`,
        }}
      >
        {priceText}
      </div>

      <div
        style={{
          position: "relative",
          marginTop: 12,
          backgroundColor: brand.primaryColor,
          color: brand.secondaryColor,
          padding: "22px 54px",
          borderRadius: 999,
          fontSize: 38,
          fontWeight: 900,
          overflow: "hidden",
          opacity: ctaSpring,
          transform: `translateY(${(1 - ctaSpring) * 34}px) scale(${0.92 + ctaSpring * 0.08})`,
          boxShadow: `0 20px 55px ${brand.primaryColor}66`,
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
            background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.72), transparent)",
            transform: "skewX(-22deg)",
          }}
        />
      </div>
    </div>
  );
};

// تجميع أي كلمات إنجليزي/أرقام متتالية في كتلة LTR واحدة داخل السطر الـ RTL لمنع انقلاب الكلام تماماً
type CaptionSegment =
  | { kind: "ltr"; items: Array<{ item: TimedWordV3; globalIdx: number }> }
  | { kind: "rtl"; item: TimedWordV3; globalIdx: number };

export const KaraokeCaptions: React.FC<{
  words: TimedWordV3[];
  coreDurationInFrames: number;
  primaryColor: string;
  textColor: string;
}> = ({ words, coreDurationInFrames, primaryColor, textColor }) => {
  const frame = useCurrentFrame();
  if (!words || words.length === 0 || frame >= coreDurationInFrames) return null;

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

  const activeLine = words[activeIdx].lineIndex;
  const lineEntries = words
    .map((item, globalIdx) => ({ item, globalIdx }))
    .filter((entry) => entry.item.lineIndex === activeLine);

  const segments: CaptionSegment[] = [];
  for (const entry of lineEntries) {
    if (entry.item.isLtr) {
      const prev = segments[segments.length - 1];
      if (prev && prev.kind === "ltr") {
        prev.items.push(entry);
      } else {
        segments.push({ kind: "ltr", items: [entry] });
      }
    } else {
      segments.push({ kind: "rtl", item: entry.item, globalIdx: entry.globalIdx });
    }
  }

  const renderWord = (item: TimedWordV3, globalIdx: number) => {
    const isCurrent = globalIdx === activeIdx;
    const isPast = globalIdx < activeIdx;
    const color = isCurrent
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
          lineHeight: 1.32,
          color,
          opacity: isCurrent ? 1 : isPast ? 0.94 : 0.72,
          transform: isCurrent ? "scale(1.1)" : "scale(1)",
          display: "inline-block",
          padding: isCurrent ? "2px 10px" : "2px 2px",
          borderRadius: 12,
          backgroundColor: isCurrent ? `${primaryColor}24` : "transparent",
          textShadow: isCurrent
            ? `0 4px 22px ${primaryColor}AA`
            : "0 3px 10px rgba(0,0,0,0.9)",
        }}
      >
        {item.word}
      </span>
    );
  };

  return (
    <div
      style={{
        position: "absolute",
        bottom: 345,
        left: 56,
        right: 144,
        display: "flex",
        justifyContent: "center",
        zIndex: 45,
      }}
    >
      <div
        style={{
          backgroundColor: "rgba(5, 8, 15, 0.86)",
          border: `1.5px solid ${primaryColor}77`,
          borderRadius: 26,
          padding: "18px 32px",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: "8px 14px",
          direction: "rtl",
          boxShadow: "0 18px 46px rgba(0,0,0,0.7)",
        }}
      >
        {segments.map((seg, idx) =>
          seg.kind === "ltr" ? (
            <span
              key={`ltr-${idx}`}
              style={{
                display: "inline-flex",
                direction: "ltr",
                alignItems: "center",
                gap: 10,
              }}
            >
              {seg.items.map(({ item, globalIdx }) => renderWord(item, globalIdx))}
            </span>
          ) : (
            renderWord(seg.item, seg.globalIdx)
          )
        )}
      </div>
    </div>
  );
};