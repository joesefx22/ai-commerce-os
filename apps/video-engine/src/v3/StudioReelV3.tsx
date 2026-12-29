import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  HeroProductStage,
  KaraokeCaptions,
  KineticTitle,
  PriceStrikeCTA,
  ScanOverlay,
  SpecCounterPill,
} from "./MotionPrimitives";
import { AmbientParticles, GiantBackText, LightLeakSweep, StudioSpotlight } from "./VfxLayers";
import type { BrandThemeV3, StudioReelV3Props, StudioSceneV3 } from "./types";

const ARABIC_FONT_SPECS: Record<string, { googleFamily: string; fallbackStack: string }> = {
  Cairo: {
    googleFamily: "Cairo:wght@700;800;900",
    fallbackStack: "'Cairo', 'Segoe UI', Tahoma, sans-serif",
  },
  Amiri: {
    googleFamily: "Amiri:wght@400;700",
    fallbackStack: "'Amiri', 'Cairo', Georgia, serif",
  },
  Tajawal: {
    googleFamily: "Tajawal:wght@500;700;800",
    fallbackStack: "'Tajawal', 'Cairo', 'Segoe UI', Tahoma, sans-serif",
  },
  Almarai: {
    googleFamily: "Almarai:wght@700;800",
    fallbackStack: "'Almarai', 'Cairo', 'Segoe UI', Tahoma, sans-serif",
  },
};

function resolveBrandTypography(fontAr?: string): { importUrl: string; fontFamily: string } {
  const cleanFont = (fontAr || "Cairo").trim() || "Cairo";
  const matchedKey = Object.keys(ARABIC_FONT_SPECS).find(
    (k) => k.toLowerCase() === cleanFont.toLowerCase()
  );
  const spec = matchedKey ? ARABIC_FONT_SPECS[matchedKey] : undefined;

  const families = new Set<string>([ARABIC_FONT_SPECS.Cairo.googleFamily]);
  if (spec) {
    families.add(spec.googleFamily);
  }

  const query = Array.from(families)
    .map((f) => `family=${f}`)
    .join("&");

  return {
    importUrl: `https://fonts.googleapis.com/css2?${query}&display=swap`,
    fontFamily: spec
      ? spec.fallbackStack
      : `'${cleanFont}', 'Cairo', 'Segoe UI', Tahoma, sans-serif`,
  };
}

function resolveOfferFooterText(brand: BrandThemeV3, scene: StudioSceneV3): string {
  const explicit = (scene.footerText || brand.ctaFooterText || "").trim();
  if (explicit) return explicit;
  if (brand.clientId === "ace-gear") {
    return "InstaPay • الدفع عند الاستلام";
  }
  return "";
}

const SceneStageV3: React.FC<{
  scene: StudioSceneV3;
  sceneIndex: number;
  isLast: boolean;
  overlapFrames: number;
  brand: BrandThemeV3;
}> = ({ scene, sceneIndex, isLast, overlapFrames, brand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const isLuxury = brand.archetype === "luxury";
  const isDynamic = brand.archetype === "dynamic";
  const ov = Math.max(4, overlapFrames);

  // حركة الدخول المتداخلة (Whip-Pan + Zoom Punch + Blur للسينمائي/الديناميكي | Dissolve ناعم للفاخر)
  let enterX = 0;
  let enterScale = 1;
  let enterOpacity = 1;
  let enterBlur = 0;

  if (sceneIndex > 0) {
    if (isLuxury) {
      enterOpacity = interpolate(frame, [0, ov], [0, 1], {
        extrapolateRight: "clamp",
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      });
      enterScale = interpolate(frame, [0, ov], [1.04, 1], { extrapolateRight: "clamp" });
    } else {
      const sp = spring({
        frame,
        fps,
        config: { damping: 14, stiffness: isDynamic ? 210 : 175 },
      });
      const dir = sceneIndex % 2 === 0 ? -1 : 1;
      enterX = (1 - sp) * (isDynamic ? 420 : 280) * dir;
      enterScale = interpolate(frame, [0, ov], [isDynamic ? 1.14 : 1.07, 1], {
        extrapolateRight: "clamp",
      });
      enterOpacity = interpolate(frame, [0, 4], [0, 1], { extrapolateRight: "clamp" });
      enterBlur = interpolate(frame, [0, 7], [10, 0], { extrapolateRight: "clamp" });
    }
  }

  // حركة الخروج المتداخلة تحت المشهد الجديد
  let exitX = 0;
  let exitScale = 1;
  let exitOpacity = 1;
  let exitBlur = 0;

  if (!isLast && frame >= scene.coreDurationInFrames) {
    const outFrame = frame - scene.coreDurationInFrames;
    const p = interpolate(outFrame, [0, ov], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.in(Easing.cubic),
    });
    if (isLuxury) {
      exitOpacity = 1 - p;
    } else {
      const dir = (sceneIndex + 1) % 2 === 0 ? 1 : -1;
      exitX = p * 240 * dir;
      exitScale = 1 - p * 0.08;
      exitOpacity = 1 - p;
      exitBlur = p * 8;
    }
  }

  // اهتزاز كاميرا دقيق (Micro Camera Shake) عند ضربة السعر أو بداية المشهد الديناميكي
  let shakeX = 0;
  let shakeY = 0;
  if (!isLuxury && scene.role === "offer_and_cta" && frame >= 10 && frame <= 18) {
    const decay = 1 - (frame - 10) / 8;
    shakeX = Math.sin(frame * 2.8) * 10 * decay;
    shakeY = Math.cos(frame * 3.4) * 8 * decay;
  }

  const bgZoom = interpolate(frame, [0, Math.max(1, scene.coreDurationInFrames)], [1.06, 1.18], {
    extrapolateRight: "clamp",
  });
  const totalBlur = Math.max(enterBlur, exitBlur);

  return (
    <AbsoluteFill
      style={{
        opacity: Math.min(enterOpacity, exitOpacity),
        transform: `translate3d(${enterX + exitX + shakeX}px, ${shakeY}px, 0) scale(${enterScale * exitScale})`,
        filter: totalBlur > 0.2 ? `blur(${totalBlur.toFixed(1)}px)` : undefined,
      }}
    >
      {/* 1) الخلفية الممتلئة (Full-Bleed 9:16) */}
      {scene.mediaType === "video" && scene.mediaFile ? (
        <OffthreadVideo
          src={staticFile(scene.mediaFile)}
          muted
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: `scale(${bgZoom})`,
          }}
        />
      ) : scene.mediaFile ? (
        <Img
          src={staticFile(scene.mediaFile)}
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: scene.role === "hook" ? 0.46 : 0.16,
            filter:
              scene.role === "hook"
                ? "brightness(0.55) contrast(1.18) saturate(1.1)"
                : "blur(32px) brightness(0.45)",
            transform: `scale(${bgZoom})`,
          }}
        />
      ) : null}

      {/* 2) إضاءة استوديو متحركة + جزيئات ضوئية + نص خلفي عميق */}
      <StudioSpotlight
        primaryColor={brand.primaryColor}
        secondaryColor={brand.secondaryColor}
        archetype={brand.archetype}
      />
      <AmbientParticles primaryColor={brand.primaryColor} archetype={brand.archetype} />
      <GiantBackText
        word={scene.backdropWord}
        primaryColor={brand.primaryColor}
        archetype={brand.archetype}
      />

      {/* 3) تكوين كل مشهد حسب دوره الدرامي */}
      {scene.role === "hook" ? (
        <AbsoluteFill
          style={{
            justifyContent: "center",
            alignItems: "center",
            paddingBottom: 230,
          }}
        >
          <KineticTitle
            text={scene.displayText}
            primaryColor={brand.primaryColor}
            textColor={brand.textColor}
            archetype={brand.archetype}
            fontSize={100}
          />
        </AbsoluteFill>
      ) : scene.role === "product_reveal_specs" ? (
        <AbsoluteFill style={{ paddingTop: 185, alignItems: "center" }}>
          <div
            style={{
              fontSize: 42,
              fontWeight: 900,
              color: brand.textColor,
              marginBottom: 14,
              textAlign: "center",
              padding: "0 52px",
              direction: "ltr",
              letterSpacing: 0.5,
              textShadow: "0 8px 26px rgba(0,0,0,0.9)",
            }}
          >
            {scene.displayText}
          </div>

          <HeroProductStage
            mediaFile={scene.mediaFile}
            hasAlpha={scene.hasAlpha}
            primaryColor={brand.primaryColor}
            archetype={brand.archetype}
            height={700}
            durationInFrames={scene.coreDurationInFrames}
          />

          <div
            style={{
              marginTop: 22,
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 16,
              padding: "0 56px",
            }}
          >
            {scene.displayMetrics.slice(0, 3).map((m, i) => (
              <SpecCounterPill
                key={i}
                label={m}
                index={i}
                primaryColor={brand.primaryColor}
                textColor={brand.textColor}
              />
            ))}
          </div>
        </AbsoluteFill>
      ) : scene.role === "trust_and_craft" ? (
        <AbsoluteFill style={{ paddingTop: 195, alignItems: "center" }}>
          <div style={{ position: "relative", width: "100%", height: 820 }}>
            <HeroProductStage
              mediaFile={scene.mediaFile}
              hasAlpha={scene.hasAlpha}
              primaryColor={brand.primaryColor}
              archetype={brand.archetype}
              height={820}
              macroMode
              durationInFrames={scene.coreDurationInFrames}
            />
            <ScanOverlay
              primaryColor={brand.primaryColor}
              durationInFrames={scene.coreDurationInFrames}
            />

            {/* شارات الثقة والفحص متمركزة بدقة بدون فراغ أسود ميت */}
            <div
              style={{
                position: "absolute",
                bottom: 24,
                left: 60,
                right: 60,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 16,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  backgroundColor: brand.primaryColor,
                  color: brand.secondaryColor,
                  padding: "14px 36px",
                  borderRadius: 999,
                  fontSize: 36,
                  fontWeight: 900,
                  boxShadow: `0 14px 40px ${brand.primaryColor}66`,
                }}
              >
                <span>✓</span>
                <span>{scene.displayText}</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 14 }}>
                {scene.displayMetrics.map((m, i) => (
                  <div
                    key={i}
                    style={{
                      backgroundColor: "rgba(8, 13, 22, 0.9)",
                      border: `1.5px solid ${brand.primaryColor}88`,
                      color: brand.textColor,
                      padding: "13px 26px",
                      borderRadius: 18,
                      fontSize: 30,
                      fontWeight: 800,
                      boxShadow: "0 12px 28px rgba(0,0,0,0.55)",
                    }}
                  >
                    {m}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </AbsoluteFill>
      ) : (
        <AbsoluteFill style={{ paddingTop: 190, alignItems: "center", gap: 28 }}>
          <HeroProductStage
            mediaFile={scene.mediaFile}
            hasAlpha={scene.hasAlpha}
            primaryColor={brand.primaryColor}
            archetype={brand.archetype}
            height={520}
            durationInFrames={scene.coreDurationInFrames}
          />
          <PriceStrikeCTA
            priceText={scene.displayText}
            oldPriceText={scene.oldPriceDisplay}
            ctaText={scene.ctaDisplay}
            brand={brand}
          />
          {resolveOfferFooterText(brand, scene) ? (
            <div
              style={{
                fontSize: 28,
                fontWeight: 700,
                color: "#CBD5E1",
                textAlign: "center",
                padding: "0 48px",
              }}
            >
              {resolveOfferFooterText(brand, scene)}
            </div>
          ) : null}
        </AbsoluteFill>
      )}

      {/* 4) كابشن Karaoke RTL/LTR متوازن داخل منطقة الأمان */}
      <KaraokeCaptions
        words={scene.words}
        coreDurationInFrames={scene.coreDurationInFrames}
        primaryColor={brand.primaryColor}
        textColor={brand.textColor}
      />

      {/* 5) ومضة ضوئية سينمائية عند الانتقال */}
      {sceneIndex > 0 && !isLuxury ? (
        <LightLeakSweep primaryColor={brand.primaryColor} activeFrames={12} />
      ) : null}
    </AbsoluteFill>
  );
};

export const StudioReelV3: React.FC<StudioReelV3Props> = ({
  brand,
  audioFile,
  overlapFrames,
  scenes,
}) => {
  const frame = useCurrentFrame();
  const ov = Math.max(4, overlapFrames || 10);
  const typography = resolveBrandTypography(brand.fontAr);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: brand.secondaryColor,
        color: brand.textColor,
        fontFamily: typography.fontFamily,
        direction: "rtl",
        overflow: "hidden",
      }}
    >
      <style>{`@import url('${typography.importUrl}');`}</style>

      {audioFile ? <Audio src={staticFile(audioFile)} /> : null}

      {/* أشرطة التقدم العلوية */}
      <div
        style={{
          position: "absolute",
          top: 56,
          left: 52,
          right: 52,
          display: "flex",
          gap: 10,
          zIndex: 70,
          direction: "ltr",
        }}
      >
        {scenes.map((sc, idx) => {
          const pct = interpolate(
            frame,
            [sc.startFrame, sc.startFrame + sc.coreDurationInFrames],
            [0, 100],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
          );
          return (
            <div
              key={idx}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 99,
                backgroundColor: "rgba(255,255,255,0.22)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: "100%",
                  backgroundColor: brand.primaryColor,
                  borderRadius: 99,
                  boxShadow: `0 0 12px ${brand.primaryColor}`,
                }}
              />
            </div>
          );
        })}
      </div>

      {/* هيدر البراند العلوي (مرة واحدة بس في الفيديو كله) */}
      <div
        style={{
          position: "absolute",
          top: 86,
          left: 56,
          right: 56,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          zIndex: 70,
        }}
      >
        <div style={{ fontSize: 28, fontWeight: 900, color: "#E2E8F0" }}>{brand.brandNameAr}</div>
        <div
          style={{
            fontSize: 28,
            fontWeight: 900,
            letterSpacing: 2,
            color: brand.primaryColor,
            direction: "ltr",
          }}
        >
          {brand.brandName.toUpperCase()}
        </div>
      </div>

      {scenes.map((sc, idx) => {
        const isLast = idx === scenes.length - 1;
        const seqDur = isLast ? sc.coreDurationInFrames : sc.coreDurationInFrames + ov;
        return (
          <Sequence key={sc.sceneId} from={sc.startFrame} durationInFrames={seqDur}>
            <SceneStageV3
              scene={sc}
              sceneIndex={idx}
              isLast={isLast}
              overlapFrames={ov}
              brand={brand}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};