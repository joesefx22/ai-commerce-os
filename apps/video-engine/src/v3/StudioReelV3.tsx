import React from "react";
import {
  AbsoluteFill,
  Audio,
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
  FloatingProduct,
  KaraokeCaptions,
  KineticTitle,
  PriceStrikeCTA,
  ScanOverlay,
  SpecCounterPill,
} from "./MotionPrimitives";
import type { BrandThemeV3, StudioReelV3Props, StudioSceneV3 } from "./types";

const SceneStageV3: React.FC<{
  scene: StudioSceneV3;
  sceneIndex: number;
  brand: BrandThemeV3;
}> = ({ scene, sceneIndex, brand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // انتقال WhipSlide سريع وومضة ضوئية ناعمة في بداية كل مشهد
  const whip = spring({ frame, fps, config: { damping: 16, stiffness: 160 } });
  const slideX = sceneIndex === 0 ? 0 : (1 - whip) * (sceneIndex % 2 === 0 ? -90 : 90);
  const flashOpacity = sceneIndex === 0 ? 0 : interpolate(frame, [0, 7], [0.32, 0], { extrapolateRight: "clamp" });

  const bgZoom = interpolate(frame, [0, Math.max(1, scene.durationInFrames)], [1.05, 1.16], {
    extrapolateRight: "clamp",
  });
  const orbPulse = 1 + Math.sin(frame / 18) * 0.08;

  return (
    <AbsoluteFill style={{ transform: `translateX(${slideX}px)` }}>
      {/* الخلفية السينمائية المملوءة (Full-Bleed 9:16 بدون فراغ ميت) */}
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
            opacity: scene.role === "hook" ? 0.55 : 0.22,
            filter: scene.role === "hook" ? "brightness(0.65) contrast(1.12)" : "blur(26px) brightness(0.55)",
            transform: `scale(${bgZoom})`,
          }}
        />
      ) : null}

      {/* تدرج سينمائي + إضاءة محيطية بألوان البراند */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(circle at 50% 35%, ${brand.primaryColor}2E 0%, rgba(6,8,13,0.78) 58%, ${brand.secondaryColor} 100%)`,
          transform: `scale(${orbPulse})`,
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `radial-gradient(${brand.primaryColor}1E 1.5px, transparent 1.5px)`,
          backgroundSize: "40px 40px",
          opacity: 0.45,
        }}
      />

      {/* تخطيط المشهد حسب دوره الدرامي (4 تخطيطات مميزة) */}
      {scene.role === "hook" ? (
        <AbsoluteFill
          style={{
            justifyContent: "center",
            alignItems: "center",
            paddingBottom: 240,
          }}
        >
          <div
            style={{
              backgroundColor: `${brand.primaryColor}22`,
              border: `2px solid ${brand.primaryColor}`,
              color: brand.primaryColor,
              padding: "10px 28px",
              borderRadius: 999,
              fontSize: 28,
              fontWeight: 900,
              marginBottom: 28,
              letterSpacing: 1,
            }}
          >
            {brand.brandName.toUpperCase()}
          </div>
          <KineticTitle
            text={scene.displayText}
            primaryColor={brand.primaryColor}
            textColor={brand.textColor}
            fontSize={92}
          />
        </AbsoluteFill>
      ) : scene.role === "product_reveal_specs" ? (
        <AbsoluteFill style={{ paddingTop: 195, alignItems: "center" }}>
          <div
            style={{
              fontSize: 42,
              fontWeight: 900,
              color: brand.textColor,
              marginBottom: 24,
              textAlign: "center",
              padding: "0 48px",
              direction: "ltr",
              textShadow: "0 6px 24px rgba(0,0,0,0.8)",
            }}
          >
            {scene.displayText}
          </div>

          <FloatingProduct
            mediaFile={scene.mediaFile}
            primaryColor={brand.primaryColor}
            surfaceColor={brand.surfaceColor}
            height={660}
            zoomRange={[1.0, 1.1]}
            durationInFrames={scene.durationInFrames}
          />

          <div
            style={{
              marginTop: 34,
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 18,
              padding: "0 64px",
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
        <AbsoluteFill style={{ paddingTop: 210, alignItems: "center" }}>
          <div
            style={{
              position: "relative",
              width: 840,
              height: 700,
              borderRadius: 42,
              border: `2px solid ${brand.primaryColor}99`,
              overflow: "hidden",
              backgroundColor: brand.surfaceColor,
              boxShadow: `0 28px 90px ${brand.primaryColor}33`,
            }}
          >
            {scene.mediaFile ? (
              <Img
                src={staticFile(scene.mediaFile)}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  transform: `scale(${interpolate(frame, [0, scene.durationInFrames], [1.14, 1.03], { extrapolateRight: "clamp" })})`,
                }}
              />
            ) : null}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "linear-gradient(180deg, rgba(6,9,14,0.12) 45%, rgba(6,9,14,0.92) 100%)",
              }}
            />
            <ScanOverlay primaryColor={brand.primaryColor} durationInFrames={scene.durationInFrames} />

            {/* شارة الأصالة والفحص المتحركة */}
            <div
              style={{
                position: "absolute",
                bottom: 36,
                left: 36,
                right: 36,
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
                  padding: "12px 32px",
                  borderRadius: 999,
                  fontSize: 34,
                  fontWeight: 900,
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
                      backgroundColor: "rgba(10,16,24,0.9)",
                      border: `1.5px solid ${brand.primaryColor}88`,
                      color: brand.textColor,
                      padding: "12px 24px",
                      borderRadius: 18,
                      fontSize: 28,
                      fontWeight: 800,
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
        <AbsoluteFill style={{ paddingTop: 210, alignItems: "center", gap: 38 }}>
          <FloatingProduct
            mediaFile={scene.mediaFile}
            primaryColor={brand.primaryColor}
            surfaceColor={brand.surfaceColor}
            height={480}
            zoomRange={[1.02, 1.08]}
            durationInFrames={scene.durationInFrames}
          />
          <PriceStrikeCTA
            priceText={scene.displayText}
            oldPriceText={scene.oldPriceDisplay}
            ctaText={scene.ctaDisplay}
            brand={brand}
          />
          <div style={{ fontSize: 28, fontWeight: 700, color: "#CBD5E1" }}>
            InstaPay • الدفع عند الاستلام • شحن مجاني فوق 6,000 ج.م
          </div>
        </AbsoluteFill>
      )}

      {/* كابشن Karaoke RTL جوه الـ Safe Zone */}
      <KaraokeCaptions
        words={scene.words}
        primaryColor={brand.primaryColor}
        textColor={brand.textColor}
      />

      {/* ومضة انتقال سريعة */}
      {flashOpacity > 0 ? (
        <AbsoluteFill
          style={{
            backgroundColor: brand.primaryColor,
            opacity: flashOpacity,
            pointerEvents: "none",
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

export const StudioReelV3: React.FC<StudioReelV3Props> = ({ brand, audioFile, scenes }) => {
  const frame = useCurrentFrame();

  let offset = 0;
  const positioned = scenes.map((sc, idx) => {
    const from = offset;
    offset += sc.durationInFrames;
    return { sc, idx, from };
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: brand.secondaryColor,
        color: brand.textColor,
        fontFamily: `'${brand.fontAr}', 'Cairo', 'Segoe UI', Tahoma, sans-serif`,
        direction: "rtl",
        overflow: "hidden",
      }}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@700;800;900&display=swap');`}</style>

      {audioFile ? <Audio src={staticFile(audioFile)} /> : null}

      {/* أشرطة التقدم العلوية داخل منطقة الأمان */}
      <div
        style={{
          position: "absolute",
          top: 58,
          left: 52,
          right: 52,
          display: "flex",
          gap: 10,
          zIndex: 50,
          direction: "ltr",
        }}
      >
        {positioned.map(({ sc, idx, from }) => {
          const pct = interpolate(frame, [from, from + sc.durationInFrames], [0, 100], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          return (
            <div
              key={idx}
              style={{
                flex: 1,
                height: 7,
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
                }}
              />
            </div>
          );
        })}
      </div>

      {/* هيدر البراند العلوي */}
      <div
        style={{
          position: "absolute",
          top: 90,
          left: 56,
          right: 56,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          zIndex: 50,
        }}
      >
        <div style={{ fontSize: 30, fontWeight: 900, color: "#E2E8F0" }}>{brand.brandNameAr}</div>
        <div
          style={{
            fontSize: 30,
            fontWeight: 900,
            letterSpacing: 2,
            color: brand.primaryColor,
            direction: "ltr",
          }}
        >
          {brand.brandName.toUpperCase()}
        </div>
      </div>

      {positioned.map(({ sc, idx, from }) => (
        <Sequence key={sc.sceneId} from={from} durationInFrames={sc.durationInFrames}>
          <SceneStageV3 scene={sc} sceneIndex={idx} brand={brand} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};