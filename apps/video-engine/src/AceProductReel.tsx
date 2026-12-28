import React from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  interpolate,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export interface ReelScene {
  type: "hook" | "specs" | "trust" | "cta";
  headline: string;
  caption: string;
  voiceText: string;
  bullets: string[];
  imageFile: string;
  durationInFrames: number;
}

export interface AceReelV2Props {
  title: string;
  priceEgp: string;
  oldPriceEgp: string;
  accentColor: string;
  badge: string;
  audioFile: string;
  totalDurationInFrames: number;
  scenes: ReelScene[];
}

const SceneVisual: React.FC<{
  scene: ReelScene;
  sceneIndex: number;
  accentColor: string;
  priceEgp: string;
  oldPriceEgp: string;
  badge: string;
}> = ({ scene, sceneIndex, accentColor, priceEgp, oldPriceEgp, badge }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 14, stiffness: 110 } });
  const exitOpacity = interpolate(
    frame,
    [Math.max(0, scene.durationInFrames - 8), scene.durationInFrames],
    [1, 0.25],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  // حركة زووم وطفو ناعمة ومختلفة لكل مشهد عشان الفيديو يفضل حي
  const zoomStart = sceneIndex % 2 === 0 ? 1.02 : 1.14;
  const zoomEnd = sceneIndex % 2 === 0 ? 1.15 : 1.03;
  const imgScale = interpolate(frame, [0, scene.durationInFrames], [zoomStart, zoomEnd], {
    extrapolateRight: "clamp",
  });
  const floatY = Math.sin(frame / 11) * 10;

  // تقسيم نص التعليق الصوتي إلى شريحتين زمنيتين لعرض ترجمة CapCut متزامنة بدون زحمة
  const words = scene.voiceText.split(/\s+/).filter(Boolean);
  const mid = Math.ceil(words.length / 2);
  const firstHalf = words.slice(0, mid).join(" ");
  const secondHalf = words.slice(mid).join(" ");
  const showSecondHalf = secondHalf.length > 0 && frame > scene.durationInFrames * 0.48;
  const activeSubtitle = showSecondHalf ? secondHalf : firstHalf;

  const subPop = spring({
    frame: showSecondHalf ? Math.max(0, frame - Math.floor(scene.durationInFrames * 0.48)) : frame,
    fps,
    config: { damping: 12 },
  });

  const strikeWidth = interpolate(frame, [12, 32], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ opacity: exitOpacity }}>
      {/* صورة خلفية سينمائية مموّهة تعطي عمق */}
      {scene.imageFile ? (
        <Img
          src={staticFile(scene.imageFile)}
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: 0.16,
            filter: "blur(26px)",
            transform: `scale(${imgScale * 1.1})`,
          }}
        />
      ) : null}

      {/* شبكة هندسية رياضية خفيفة في الخلفية */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `radial-gradient(${accentColor}22 1.5px, transparent 1.5px)`,
          backgroundSize: "44px 44px",
          opacity: 0.55,
        }}
      />

      {/* كارت صورة المنتج الرئيسي */}
      <div
        style={{
          position: "absolute",
          top: scene.type === "hook" ? 210 : 190,
          left: 64,
          right: 64,
          height: scene.type === "cta" ? 640 : 760,
          borderRadius: 42,
          border: `2px solid ${accentColor}77`,
          backgroundColor: "#0D131D",
          overflow: "hidden",
          boxShadow: `0 28px 90px ${accentColor}38`,
          transform: `translateY(${(1 - enter) * 45 + floatY}px) scale(${0.94 + enter * 0.06})`,
        }}
      >
        {scene.imageFile ? (
          <Img
            src={staticFile(scene.imageFile)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${imgScale})`,
            }}
          />
        ) : (
          <div
            style={{
              width: "100%",
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 64,
              fontWeight: 900,
              color: accentColor,
            }}
          >
            ACE GEAR
          </div>
        )}

        {/* تدرج غامق أسفل الصورة لإبراز النص */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "linear-gradient(180deg, rgba(7,9,13,0.08) 40%, rgba(7,9,13,0.88) 100%)",
          }}
        />

        {/* بادج المشهد فوق الصورة */}
        <div
          style={{
            position: "absolute",
            top: 28,
            right: 28,
            backgroundColor: accentColor,
            color: "#06090F",
            padding: "10px 26px",
            borderRadius: 999,
            fontSize: 28,
            fontWeight: 900,
          }}
        >
          {scene.type === "hook"
            ? "🔥 اعرف الفرق"
            : scene.type === "specs"
              ? "⚡ المواصفات الفنية"
              : scene.type === "trust"
                ? `🛡️ ${badge}`
                : "🏷️ عرض الآن"}
        </div>

        {/* العنوان الرئيسي للمشهد داخل الإطار */}
        <div
          style={{
            position: "absolute",
            bottom: 34,
            left: 34,
            right: 34,
          }}
        >
          {scene.type === "cta" ? (
            <div>
              {oldPriceEgp ? (
                <div
                  style={{
                    position: "relative",
                    display: "inline-block",
                    fontSize: 42,
                    color: "#9AA5B4",
                    fontWeight: 800,
                    marginBottom: 8,
                  }}
                >
                  {oldPriceEgp} ج.م
                  <div
                    style={{
                      position: "absolute",
                      top: "52%",
                      right: 0,
                      width: `${strikeWidth}%`,
                      height: 6,
                      backgroundColor: "#FF4D5E",
                      borderRadius: 4,
                    }}
                  />
                </div>
              ) : null}
              <div style={{ fontSize: 82, fontWeight: 900, color: accentColor, lineHeight: 1.1 }}>
                {priceEgp} ج.م
              </div>
              <div style={{ fontSize: 32, color: "#E9EEF5", fontWeight: 700, marginTop: 10 }}>
                {scene.caption}
              </div>
            </div>
          ) : (
            <div>
              <div style={{ fontSize: 54, fontWeight: 900, lineHeight: 1.25, color: "#FFFFFF" }}>
                {scene.headline}
              </div>
              {scene.caption ? (
                <div style={{ fontSize: 30, color: accentColor, fontWeight: 700, marginTop: 10 }}>
                  {scene.caption}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* كروت المواصفات / المميزات المتحركة (تظهر بالتتابع) */}
      <div
        style={{
          position: "absolute",
          top: scene.type === "cta" ? 875 : 995,
          left: 64,
          right: 64,
          display: "flex",
          flexWrap: "wrap",
          gap: 18,
          justifyContent: "center",
        }}
      >
        {scene.bullets.slice(0, 4).map((b, idx) => {
          const pillIn = spring({
            frame: Math.max(0, frame - (8 + idx * 7)),
            fps,
            config: { damping: 13 },
          });
          return (
            <div
              key={idx}
              style={{
                backgroundColor: scene.type === "cta" ? accentColor : "rgba(18, 25, 36, 0.92)",
                color: scene.type === "cta" ? "#06090F" : "#F5F7FA",
                border: `2px solid ${accentColor}88`,
                padding: scene.type === "cta" ? "24px 44px" : "18px 30px",
                borderRadius: 24,
                fontSize: scene.type === "cta" ? 40 : 32,
                fontWeight: 900,
                opacity: pillIn,
                transform: `translateY(${(1 - pillIn) * 28}px) scale(${0.92 + pillIn * 0.08})`,
                boxShadow: `0 12px 30px rgba(0,0,0,0.35)`,
              }}
            >
              {scene.type === "cta" ? b : `✦ ${b}`}
            </div>
          );
        })}
      </div>

      {/* ترجمة متزامنة ستايل CapCut في الثلث السفلي */}
      <div
        style={{
          position: "absolute",
          bottom: 145,
          left: 56,
          right: 56,
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            backgroundColor: "rgba(5, 8, 13, 0.88)",
            border: `2px solid ${accentColor}`,
            borderRadius: 28,
            padding: "24px 36px",
            textAlign: "center",
            fontSize: 40,
            fontWeight: 900,
            lineHeight: 1.4,
            color: "#FFFFFF",
            textShadow: "0 4px 14px rgba(0,0,0,0.8)",
            transform: `scale(${0.94 + subPop * 0.06})`,
          }}
        >
          {activeSubtitle}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const AceProductReel: React.FC<AceReelV2Props> = ({
  priceEgp,
  oldPriceEgp,
  accentColor,
  badge,
  audioFile,
  scenes,
}) => {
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
        backgroundColor: "#06080D",
        color: "#F7F7F5",
        fontFamily: "'Cairo', 'Segoe UI', Tahoma, sans-serif",
        direction: "rtl",
        overflow: "hidden",
      }}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@600;800;900&display=swap');`}</style>

      {/* مسار الصوت المدمج (التعليق المصري + الموسيقى الهادية + المؤثرات) */}
      {audioFile ? <Audio src={staticFile(audioFile)} /> : null}

      {/* أشرطة التقدم العلوية (ستايل Instagram Stories / Reels) */}
      <div
        style={{
          position: "absolute",
          top: 52,
          left: 48,
          right: 48,
          display: "flex",
          gap: 12,
          zIndex: 30,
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
                height: 8,
                borderRadius: 99,
                backgroundColor: "rgba(255,255,255,0.2)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: "100%",
                  backgroundColor: accentColor,
                  borderRadius: 99,
                }}
              />
            </div>
          );
        })}
      </div>

      {/* اللوجو العلوي الثابت */}
      <div
        style={{
          position: "absolute",
          top: 86,
          left: 64,
          right: 64,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          zIndex: 30,
        }}
      >
        <div style={{ fontSize: 32, fontWeight: 900, color: "#E2E8F0" }}>إيس جير ستور</div>
        <div style={{ fontSize: 34, fontWeight: 900, letterSpacing: 2, color: accentColor, direction: "ltr" }}>
          ACE GEAR
        </div>
      </div>

      {/* تسلسل المشاهد الأربعة بتوقيتها الدقيق مع الصوت */}
      {positioned.map(({ sc, idx, from }) => (
        <Sequence key={idx} from={from} durationInFrames={sc.durationInFrames}>
          <SceneVisual
            scene={sc}
            sceneIndex={idx}
            accentColor={accentColor}
            priceEgp={priceEgp}
            oldPriceEgp={oldPriceEgp}
            badge={badge}
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};