import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import type { VisualArchetype } from "./types";

const PARTICLE_SEEDS = Array.from({ length: 22 }, (_, i) => ({
  id: i,
  x: ((i * 47 + 13) % 94) + 3,
  y: ((i * 71 + 19) % 88) + 6,
  size: 4 + (i % 5) * 3,
  speedY: 0.35 + (i % 4) * 0.22,
  driftX: (i % 2 === 0 ? 1 : -1) * (0.18 + (i % 3) * 0.12),
  phase: i * 1.15,
  depth: 0.25 + (i % 4) * 0.2,
}));

export const AmbientParticles: React.FC<{
  primaryColor: string;
  archetype: VisualArchetype;
}> = ({ primaryColor, archetype }) => {
  const frame = useCurrentFrame();
  const speedMult = archetype === "luxury" ? 0.5 : archetype === "dynamic" ? 1.35 : 1.0;

  return (
    <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
      {PARTICLE_SEEDS.map((p) => {
        const yPos = ((p.y - frame * p.speedY * speedMult * 0.14) % 106 + 106) % 106 - 3;
        const xPos = p.x + Math.sin(frame * 0.03 + p.phase) * 2.4 * p.driftX * 4;
        const alpha = (0.18 + 0.28 * Math.abs(Math.sin(frame * 0.04 + p.phase))) * p.depth;
        return (
          <div
            key={p.id}
            style={{
              position: "absolute",
              left: `${xPos}%`,
              top: `${yPos}%`,
              width: p.size,
              height: p.size,
              borderRadius: "50%",
              backgroundColor: p.id % 3 === 0 ? "#FFFFFF" : primaryColor,
              opacity: alpha,
              filter: `blur(${p.size > 10 ? 3 : 1}px)`,
              boxShadow: `0 0 ${p.size * 2.4}px ${primaryColor}`,
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};

export const StudioSpotlight: React.FC<{
  primaryColor: string;
  secondaryColor: string;
  archetype: VisualArchetype;
}> = ({ primaryColor, secondaryColor, archetype }) => {
  const frame = useCurrentFrame();
  const sweepAngle = Math.sin(frame * (archetype === "luxury" ? 0.018 : 0.035)) * 16;
  const glowShiftX = 50 + Math.sin(frame * 0.025) * 14;
  const glowShiftY = 34 + Math.cos(frame * 0.02) * 8;

  return (
    <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(circle at ${glowShiftX}% ${glowShiftY}%, ${primaryColor}38 0%, rgba(8,12,20,0.72) 52%, ${secondaryColor} 100%)`,
        }}
      />
      {/* مخروط إضاءة علوي متحرك يعطي إحساس الاستوديو الحقيقي */}
      <div
        style={{
          position: "absolute",
          top: -220,
          left: "10%",
          width: "80%",
          height: 1150,
          background: `conic-gradient(from 180deg at 50% 0%, transparent 152deg, ${primaryColor}24 180deg, transparent 208deg)`,
          transform: `rotate(${sweepAngle}deg)`,
          transformOrigin: "50% 0%",
          filter: "blur(26px)",
        }}
      />
      {/* Vignette سينمائي يركّز العين في المنتصف */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "radial-gradient(ellipse at center, transparent 48%, rgba(0,0,0,0.72) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};

export const GiantBackText: React.FC<{
  word: string;
  primaryColor: string;
  archetype: VisualArchetype;
}> = ({ word, primaryColor, archetype }) => {
  const frame = useCurrentFrame();
  if (!word) return null;

  const driftX = interpolate(frame, [0, 180], [-40, 40], { extrapolateRight: "clamp" });
  const opacity = archetype === "luxury" ? 0.08 : 0.14;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        pointerEvents: "none",
        overflow: "hidden",
        paddingBottom: 240,
      }}
    >
      <div
        style={{
          fontSize: 220,
          fontWeight: 900,
          letterSpacing: 16,
          lineHeight: 0.9,
          color: "transparent",
          WebkitTextStroke: `3px ${primaryColor}`,
          opacity,
          whiteSpace: "nowrap",
          direction: "ltr",
          transform: `translateX(${driftX}px) rotate(${archetype === "dynamic" ? -6 : -2}deg)`,
          userSelect: "none",
        }}
      >
        {word.toUpperCase()}
      </div>
    </AbsoluteFill>
  );
};

export const LightLeakSweep: React.FC<{
  primaryColor: string;
  activeFrames?: number;
}> = ({ primaryColor, activeFrames = 14 }) => {
  const frame = useCurrentFrame();
  if (frame > activeFrames) return null;

  const x = interpolate(frame, [0, activeFrames], [-600, 1400], {
    extrapolateRight: "clamp",
  });
  const op = interpolate(frame, [0, 3, activeFrames], [0, 0.45, 0], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden", zIndex: 60 }}>
      <div
        style={{
          position: "absolute",
          top: -120,
          bottom: -120,
          left: x,
          width: 340,
          background: `linear-gradient(90deg, transparent, ${primaryColor}AA, #FFFFFFCC, ${primaryColor}88, transparent)`,
          transform: "skewX(-24deg)",
          opacity: op,
          filter: "blur(18px)",
        }}
      />
    </AbsoluteFill>
  );
};