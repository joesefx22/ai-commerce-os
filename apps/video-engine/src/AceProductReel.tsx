import React from "react";
import { AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export interface AceReelProps {
  title: string;
  subtitle: string;
  priceEgp: string;
  oldPriceEgp: string;
  badge: string;
  accentColor: string;
  imageUrl: string;
  cta: string;
}

export const AceProductReel: React.FC<AceReelProps> = ({
  title,
  subtitle,
  priceEgp,
  oldPriceEgp,
  badge,
  accentColor,
  imageUrl,
  cta,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 14 } });
  const imgScale = interpolate(frame, [0, 210], [0.95, 1.08], { extrapolateRight: "clamp" });
  const cardIn = spring({ frame: Math.max(0, frame - 18), fps, config: { damping: 14 } });
  const ctaIn = spring({ frame: Math.max(0, frame - 42), fps, config: { damping: 12 } });
  const glowPulse = interpolate(Math.sin(frame / 14), [-1, 1], [0.22, 0.42]);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#07090D",
        color: "#F7F7F5",
        fontFamily: "'Cairo', 'Segoe UI', Tahoma, sans-serif",
        direction: "rtl",
        overflow: "hidden",
      }}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@600;800;900&display=swap');`}</style>

      {/* خلفية الإضاءة السينمائية */}
      <div
        style={{
          position: "absolute",
          top: 220,
          left: "50%",
          width: 780,
          height: 780,
          transform: "translateX(-50%)",
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accentColor} 0%, transparent 70%)`,
          opacity: glowPulse,
          filter: "blur(60px)",
        }}
      />

      {/* الهيدر والـ Badge */}
      <div
        style={{
          position: "absolute",
          top: 90,
          left: 64,
          right: 64,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          opacity: headerIn,
          transform: `translateY(${(1 - headerIn) * -30}px)`,
        }}
      >
        <div
          style={{
            backgroundColor: accentColor,
            color: "#07090D",
            fontWeight: 900,
            fontSize: 30,
            padding: "12px 28px",
            borderRadius: 999,
          }}
        >
          {badge}
        </div>
        <div style={{ fontSize: 34, fontWeight: 900, letterSpacing: 2, direction: "ltr" }}>
          ACE GEAR
        </div>
      </div>

      {/* صورة المنتج بـ Ken Burns Animation */}
      <div
        style={{
          position: "absolute",
          top: 240,
          left: 80,
          right: 80,
          height: 820,
          borderRadius: 44,
          border: `2px solid ${accentColor}55`,
          backgroundColor: "#0E131B",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          boxShadow: `0 30px 90px ${accentColor}33`,
        }}
      >
        {imageUrl ? (
          <Img
            src={imageUrl}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${imgScale})`,
            }}
          />
        ) : (
          <div style={{ fontSize: 56, fontWeight: 900, color: accentColor }}>ACE GEAR STORE</div>
        )}
      </div>

      {/* كارت الاسم والسعر */}
      <div
        style={{
          position: "absolute",
          bottom: 260,
          left: 64,
          right: 64,
          backgroundColor: "rgba(15, 20, 28, 0.92)",
          border: "1px solid rgba(255,255,255,0.12)",
          borderRadius: 36,
          padding: "42px 44px",
          opacity: cardIn,
          transform: `translateY(${(1 - cardIn) * 50}px)`,
        }}
      >
        <div style={{ fontSize: 52, fontWeight: 900, lineHeight: 1.25 }}>{title}</div>
        <div style={{ fontSize: 30, color: "#B8C1CE", marginTop: 14, fontWeight: 600 }}>
          {subtitle}
        </div>

        <div style={{ display: "flex", alignItems: "baseline", gap: 24, marginTop: 28 }}>
          <div style={{ fontSize: 64, fontWeight: 900, color: accentColor }}>
            {priceEgp} ج.م
          </div>
          {oldPriceEgp ? (
            <div
              style={{
                fontSize: 36,
                color: "#7C8798",
                textDecoration: "line-through",
                fontWeight: 700,
              }}
            >
              {oldPriceEgp} ج.م
            </div>
          ) : null}
        </div>
      </div>

      {/* شريط الـ CTA السفلي */}
      <div
        style={{
          position: "absolute",
          bottom: 90,
          left: 64,
          right: 64,
          backgroundColor: accentColor,
          color: "#07090D",
          borderRadius: 28,
          padding: "28px 36px",
          textAlign: "center",
          fontSize: 38,
          fontWeight: 900,
          opacity: ctaIn,
          transform: `scale(${0.92 + ctaIn * 0.08})`,
        }}
      >
        {cta}
      </div>
    </AbsoluteFill>
  );
};