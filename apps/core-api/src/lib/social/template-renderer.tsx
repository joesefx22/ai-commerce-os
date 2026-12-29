import React from "react";
import { ImageResponse } from "next/og";
import { getBrandConfig } from "../brands/registry";

export type CardTemplateRole = "cover" | "content" | "cta" | "product";

export interface TemplateRenderOptions {
  clientId?: string;
  brandName?: string;
  primaryHex?: string;
  bgHex?: string;
  role: CardTemplateRole;
  slideIndex?: number;
  totalSlides?: number;
  watermarkWord?: string;
  productHeaderBadge?: string;
  ctaFooterLabel?: string;
  photoUrl?: string;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 184;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export async function renderStudioTemplatePng(opts: TemplateRenderOptions): Promise<Buffer> {
  const width = 1080;
  const height = 1350;
  const brandTheme = getBrandConfig(opts.clientId).theme;
  const brandDisplayName = (opts.brandName || brandTheme.displayName).toUpperCase();
  const primary = `#${(opts.primaryHex || brandTheme.primaryHex).replace("#", "")}`;
  const bg = `#${(opts.bgHex || brandTheme.bgHex).replace("#", "")}`;
  const watermark = (opts.watermarkWord || brandTheme.watermarkWord).toUpperCase();
  const productHeaderBadge = (opts.productHeaderBadge || brandTheme.productHeaderBadge).toUpperCase();
  const ctaFooterLabel = (opts.ctaFooterLabel || brandTheme.ctaFooterLabel).toUpperCase();
  const slideNum = opts.slideIndex ?? 1;
  const total = opts.totalSlides ?? 5;
  const isCarousel = opts.role !== "product";

  const element = (
    <div
      style={{
        width,
        height,
        display: "flex",
        flexDirection: "column",
        position: "relative",
        backgroundColor: bg,
        overflow: "hidden",
        fontFamily: "sans-serif",
      }}
    >
      {/* 1) إضاءة الاستوديو المتدرجة (Dual Radial Spotlights) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          backgroundImage: `radial-gradient(circle at 86% 12%, ${hexToRgba(primary, opts.role === "cta" ? 0.34 : 0.26)} 0%, ${hexToRgba(primary, 0)} 52%), radial-gradient(circle at 14% 88%, ${hexToRgba(primary, 0.18)} 0%, ${hexToRgba(primary, 0)} 54%)`,
        }}
      />

      {/* 2) خطوط هندسية خفيفة للخلفية (Architectural Studio Grid) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          backgroundImage: `linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)`,
          backgroundSize: "90px 90px",
        }}
      />

      {/* 3) شريط الهيدر العلوي (البراند + رقم السلايد) */}
      <div
        style={{
          position: "absolute",
          top: 56,
          left: 68,
          right: 68,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            style={{
              width: 14,
              height: 14,
              borderRadius: 99,
              backgroundColor: primary,
              boxShadow: `0 0 18px ${primary}`,
            }}
          />
          <div
            style={{
              fontSize: 28,
              fontWeight: 900,
              letterSpacing: 4,
              color: "#F8FAFC",
            }}
          >
            {brandDisplayName}
          </div>
        </div>

        {isCarousel ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "10px 26px",
              borderRadius: 999,
              backgroundColor: "rgba(255,255,255,0.06)",
              border: `1.5px solid ${hexToRgba(primary, 0.45)}`,
              color: primary,
              fontSize: 24,
              fontWeight: 800,
              letterSpacing: 2,
            }}
          >
            {String(slideNum).padStart(2, "0")} / {String(total).padStart(2, "0")}
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              padding: "10px 24px",
              borderRadius: 999,
              backgroundColor: hexToRgba(primary, 0.14),
              border: `1.5px solid ${hexToRgba(primary, 0.55)}`,
              color: primary,
              fontSize: 22,
              fontWeight: 800,
              letterSpacing: 2,
            }}
          >
            {productHeaderBadge}
          </div>
        )}
      </div>

      {/* 4) تصميم المسرح المركزي حسب دور السلايد */}
      {opts.role === "cover" ? (
        <div style={{ position: "absolute", inset: 0, display: "flex" }}>
          {/* كلمة خلفية ضخمة خافتة للعمق */}
          <div
            style={{
              position: "absolute",
              top: 290,
              left: -30,
              right: -30,
              display: "flex",
              justifyContent: "center",
              fontSize: 210,
              fontWeight: 900,
              letterSpacing: 16,
              color: hexToRgba(primary, 0.06),
            }}
          >
            {watermark}
          </div>

          {/* إطار الغلاف السينمائي */}
          <div
            style={{
              position: "absolute",
              top: 190,
              left: 68,
              right: 68,
              bottom: 185,
              borderRadius: 48,
              backgroundColor: "rgba(12, 18, 30, 0.72)",
              border: `2px solid ${hexToRgba(primary, 0.35)}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            {/* شريط إضاءة علوي */}
            <div
              style={{
                width: 260,
                height: 6,
                borderRadius: 99,
                backgroundColor: primary,
                boxShadow: `0 0 28px ${primary}`,
                marginTop: -3,
              }}
            />
            {/* خط فاصل مضيء بين العنوان والسطر الفرعي */}
            <div
              style={{
                position: "absolute",
                top: 565,
                width: 180,
                height: 6,
                borderRadius: 99,
                backgroundImage: `linear-gradient(90deg, transparent, ${primary}, transparent)`,
              }}
            />
          </div>
        </div>
      ) : opts.role === "content" ? (
        <div style={{ position: "absolute", inset: 0, display: "flex" }}>
          {/* الكارت الزجاجي للمحتوى */}
          <div
            style={{
              position: "absolute",
              top: 190,
              left: 68,
              right: 68,
              bottom: 185,
              borderRadius: 48,
              backgroundColor: "rgba(11, 17, 29, 0.82)",
              border: `2px solid ${hexToRgba(primary, 0.32)}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: 220,
                height: 6,
                borderRadius: 99,
                backgroundColor: primary,
                boxShadow: `0 0 24px ${primary}`,
              }}
            />
            {/* رقم الخطوة العملاق بالخلفية */}
            <div
              style={{
                position: "absolute",
                top: 22,
                right: 48,
                fontSize: 185,
                fontWeight: 900,
                color: hexToRgba(primary, 0.1),
                lineHeight: 1,
              }}
            >
              {String(Math.max(1, slideNum - 1)).padStart(2, "0")}
            </div>

            {/* خط فاصل ناعم بين العنوان والشرح */}
            <div
              style={{
                position: "absolute",
                top: 485,
                left: 88,
                right: 88,
                height: 2,
                backgroundImage: `linear-gradient(90deg, transparent, ${hexToRgba(primary, 0.5)}, transparent)`,
              }}
            />
          </div>
        </div>
      ) : opts.role === "cta" ? (
        <div style={{ position: "absolute", inset: 0, display: "flex" }}>
          <div
            style={{
              position: "absolute",
              top: 190,
              left: 68,
              right: 68,
              bottom: 185,
              borderRadius: 48,
              backgroundImage: `linear-gradient(180deg, rgba(14,22,38,0.88) 0%, rgba(7,12,22,0.95) 100%)`,
              border: `2.5px solid ${hexToRgba(primary, 0.65)}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            <div
              style={{
                width: 300,
                height: 7,
                borderRadius: 99,
                backgroundColor: primary,
                boxShadow: `0 0 32px ${primary}`,
                marginTop: -3,
              }}
            />

            {/* زر CTA المتوهج الذي سيُكتب بداخله نص الـ CTA العربي */}
            <div
              style={{
                position: "absolute",
                top: 675,
                width: 640,
                height: 112,
                borderRadius: 999,
                backgroundColor: primary,
                boxShadow: `0 18px 50px ${hexToRgba(primary, 0.45)}`,
                display: "flex",
              }}
            />

            <div
              style={{
                position: "absolute",
                bottom: 52,
                fontSize: 22,
                fontWeight: 800,
                letterSpacing: 3,
                color: "#94A3B8",
              }}
            >
              {ctaFooterLabel}
            </div>
          </div>
        </div>
      ) : (
        /* تصميم كارت المنتج (/card) مع إطار صورة سينمائي + منطقة نص زجاجية */
        <div style={{ position: "absolute", inset: 0, display: "flex" }}>
          {opts.photoUrl ? (
            <div
              style={{
                position: "absolute",
                top: 150,
                left: 68,
                right: 68,
                height: 640,
                borderRadius: 42,
                overflow: "hidden",
                border: `2px solid ${hexToRgba(primary, 0.45)}`,
                display: "flex",
                backgroundColor: "#0B111D",
              }}
            >
              <img
                src={opts.photoUrl}
                width={944}
                height={640}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  backgroundImage: "linear-gradient(180deg, rgba(5,8,15,0) 55%, rgba(5,8,15,0.88) 100%)",
                }}
              />
            </div>
          ) : null}

          <div
            style={{
              position: "absolute",
              top: opts.photoUrl ? 820 : 210,
              left: 68,
              right: 68,
              bottom: 110,
              borderRadius: 42,
              backgroundColor: "rgba(11, 17, 29, 0.86)",
              border: `2px solid ${hexToRgba(primary, 0.38)}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            <div
              style={{
                width: 220,
                height: 6,
                borderRadius: 99,
                backgroundColor: primary,
                boxShadow: `0 0 24px ${primary}`,
                marginTop: -3,
              }}
            />
          </div>
        </div>
      )}

      {/* 5) شريط النقاط السفلي ومؤشر السحب للكاروسيل */}
      {isCarousel ? (
        <div
          style={{
            position: "absolute",
            bottom: 74,
            left: 68,
            right: 68,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {Array.from({ length: total }).map((_, idx) => {
              const active = idx + 1 === slideNum;
              return (
                <div
                  key={idx}
                  style={{
                    width: active ? 54 : 14,
                    height: 14,
                    borderRadius: 99,
                    backgroundColor: active ? primary : "rgba(255,255,255,0.22)",
                    boxShadow: active ? `0 0 18px ${primary}` : "none",
                  }}
                />
              );
            })}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 24px",
              borderRadius: 999,
              backgroundColor: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.14)",
              color: "#CBD5E1",
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: 2,
            }}
          >
            {opts.role === "cta" ? "SAVE & DM" : "SWIPE  →"}
          </div>
        </div>
      ) : null}
    </div>
  );

  const imgRes = new ImageResponse(element, { width, height });
  const arr = await imgRes.arrayBuffer();
  return Buffer.from(arr);
}
