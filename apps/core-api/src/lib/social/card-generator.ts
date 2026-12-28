import { getCloudinaryConfig, uploadToCloudinary } from "../media/cloudinary";
import { renderStudioTemplatePng, type CardTemplateRole } from "./template-renderer";

export interface BrandCardTheme {
  clientId: string;
  brandName: string;
  primaryHex: string;
  bgHex: string;
  textHex: string;
}

const BRAND_THEMES: Record<string, BrandCardTheme> = {
  "ace-gear": {
    clientId: "ace-gear",
    brandName: "ACE GEAR STORE",
    primaryHex: "00B8FF",
    bgHex: "05080F",
    textHex: "F8FAFC",
  },
  "am-elixir": {
    clientId: "am-elixir",
    brandName: "A&M ELIXIR",
    primaryHex: "D4AF37",
    bgHex: "090705",
    textHex: "FAF6EE",
  },
};

const ARABIC_FONT = (process.env.CLOUDINARY_ARABIC_FONT || "Cairo-Bold.ttf").trim();

function sanitizeOverlay(text: string): string {
  const cleaned = text
    .replace(/[\r\n]+/g, " ")
    .replace(/[\/\\?#%]/g, " ")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return encodeURIComponent(cleaned || " ");
}

async function ensureDesignerTemplatePublicId(input: {
  theme: BrandCardTheme;
  role: CardTemplateRole;
  slideIndex: number;
  totalSlides: number;
  watermarkWord?: string;
}): Promise<string> {
  const { cloudName } = getCloudinaryConfig();
  const folder = `studio-system/${input.theme.clientId}`;
  const publicIdName = `tpl-v2-${input.role}-${input.slideIndex}-of-${input.totalSlides}`;
  const fullPublicId = `${folder}/${publicIdName}`;

  // فحص سريع هل القالب متكيش على Cloudinary قبل ما نولّده (توفير وقت ومساحة)
  try {
    const check = await fetch(`https://res.cloudinary.com/${cloudName}/image/upload/${fullPublicId}.png`, {
      method: "HEAD",
      signal: AbortSignal.timeout(4000),
    });
    if (check.ok) return fullPublicId;
  } catch {
    // will generate below
  }

  const pngBuf = await renderStudioTemplatePng({
    brandName: input.theme.brandName,
    primaryHex: input.theme.primaryHex,
    bgHex: input.theme.bgHex,
    role: input.role,
    slideIndex: input.slideIndex,
    totalSlides: input.totalSlides,
    watermarkWord: input.watermarkWord,
  });

  const uploaded = await uploadToCloudinary({
    file: pngBuf,
    folder,
    publicId: publicIdName,
    resourceType: "image",
    filename: `${publicIdName}.png`,
  });
  return uploaded.publicId;
}

export interface BrandedCardInput {
  clientId?: string;
  format?: "post_4_5" | "story_9_16";
  sourcePublicId?: string;
  headline: string;
  subline?: string;
  priceBadge?: string;
  badgeText?: string;
}

export async function buildBrandedSocialCardUrl(input: BrandedCardInput): Promise<{
  imageUrl: string;
  publicId: string;
  width: number;
  height: number;
}> {
  const { cloudName } = getCloudinaryConfig();
  const theme = BRAND_THEMES[input.clientId || "ace-gear"] || BRAND_THEMES["ace-gear"];
  const width = 1080;
  const height = 1350;

  let basePublicId: string;
  const hasPhoto = Boolean(input.sourcePublicId);

  if (hasPhoto && input.sourcePublicId) {
    const photoUrl = `https://res.cloudinary.com/${cloudName}/image/upload/c_fill,g_auto,w_944,h_640,f_png,q_auto/${input.sourcePublicId}.png`;
    const composedBuf = await renderStudioTemplatePng({
      brandName: theme.brandName,
      primaryHex: theme.primaryHex,
      bgHex: theme.bgHex,
      role: "product",
      photoUrl,
    });
    const uploaded = await uploadToCloudinary({
      file: composedBuf,
      folder: `${theme.clientId}/social-cards`,
      resourceType: "image",
      filename: `card-${Date.now()}.png`,
    });
    basePublicId = uploaded.publicId;
  } else {
    basePublicId = await ensureDesignerTemplatePublicId({
      theme,
      role: "product",
      slideIndex: 1,
      totalSlides: 1,
    });
  }

  const layers: string[] = [];

  if (input.badgeText) {
    layers.push(
      `b_rgb:${theme.primaryHex},co_rgb:${theme.bgHex},l_text:${ARABIC_FONT}_28_center:${sanitizeOverlay(`  ${input.badgeText}  `)}`,
      `fl_layer_apply,g_north,y_${hasPhoto ? 850 : 285}`
    );
  }

  layers.push(
    `co_rgb:${theme.textHex},c_fit,w_840,l_text:${ARABIC_FONT}_${hasPhoto ? 54 : 68}_center_line_spacing_12:${sanitizeOverlay(input.headline)}`,
    `fl_layer_apply,g_north,y_${hasPhoto ? 935 : 460}`
  );

  const bottomLine = [input.subline, input.priceBadge].filter(Boolean).join("   •   ");
  if (bottomLine) {
    layers.push(
      `co_rgb:${theme.primaryHex},c_fit,w_820,l_text:${ARABIC_FONT}_${hasPhoto ? 44 : 46}_center_line_spacing_10:${sanitizeOverlay(bottomLine)}`,
      `fl_layer_apply,g_north,y_${hasPhoto ? 1110 : 760}`
    );
  }

  layers.push("f_png,q_auto:good");

  const imageUrl = `https://res.cloudinary.com/${cloudName}/image/upload/${layers.join("/")}/${basePublicId}.png`;
  return { imageUrl, publicId: basePublicId, width, height };
}

export async function buildBrandedCarouselUrls(input: {
  clientId?: string;
  slides: Array<{ headline: string; subline?: string; sourcePublicId?: string; badgeText?: string }>;
}): Promise<Array<{ imageUrl: string; publicId: string; slideNumber: number }>> {
  const { cloudName } = getCloudinaryConfig();
  const theme = BRAND_THEMES[input.clientId || "ace-gear"] || BRAND_THEMES["ace-gear"];
  const total = input.slides.length;
  const results: Array<{ imageUrl: string; publicId: string; slideNumber: number }> = [];

  for (let i = 0; i < total; i++) {
    const s = input.slides[i];
    const slideNum = i + 1;
    const role: CardTemplateRole = i === 0 ? "cover" : i === total - 1 ? "cta" : "content";

    const basePublicId = await ensureDesignerTemplatePublicId({
      theme,
      role,
      slideIndex: slideNum,
      totalSlides: total,
      watermarkWord: theme.clientId === "am-elixir" ? "LUXURY" : "PRO GUIDE",
    });

    const layers: string[] = [];

    if (role === "cover") {
      if (s.badgeText) {
        layers.push(
          `b_rgb:${theme.primaryHex},co_rgb:${theme.bgHex},l_text:${ARABIC_FONT}_30_center:${sanitizeOverlay(`   ${s.badgeText}   `)}`,
          "fl_layer_apply,g_north,y_285"
        );
      }
      layers.push(
        `co_rgb:${theme.textHex},c_fit,w_820,l_text:${ARABIC_FONT}_74_center_line_spacing_14:${sanitizeOverlay(s.headline)}`,
        "fl_layer_apply,g_north,y_435"
      );
      if (s.subline) {
        layers.push(
          `co_rgb:CBD5E1,c_fit,w_780,l_text:${ARABIC_FONT}_40_center_line_spacing_12:${sanitizeOverlay(s.subline)}`,
          "fl_layer_apply,g_north,y_825"
        );
      }
    } else if (role === "content") {
      if (s.badgeText) {
        layers.push(
          `b_rgb:${theme.primaryHex},co_rgb:${theme.bgHex},l_text:${ARABIC_FONT}_28_center:${sanitizeOverlay(`   ${s.badgeText}   `)}`,
          "fl_layer_apply,g_north,y_265"
        );
      }
      layers.push(
        `co_rgb:${theme.textHex},c_fit,w_800,l_text:${ARABIC_FONT}_64_center_line_spacing_14:${sanitizeOverlay(s.headline)}`,
        "fl_layer_apply,g_north,y_395"
      );
      if (s.subline) {
        layers.push(
          `co_rgb:CBD5E1,c_fit,w_780,l_text:${ARABIC_FONT}_40_center_line_spacing_14:${sanitizeOverlay(s.subline)}`,
          "fl_layer_apply,g_north,y_745"
        );
      }
    } else {
      // Slide الأخير (CTA) — نص الـ CTA ينزل جوه الزر السيان المتوهج بالظبط
      layers.push(
        `co_rgb:${theme.textHex},c_fit,w_820,l_text:${ARABIC_FONT}_68_center_line_spacing_14:${sanitizeOverlay(s.headline)}`,
        "fl_layer_apply,g_north,y_335"
      );
      if (s.subline) {
        layers.push(
          `co_rgb:CBD5E1,c_fit,w_780,l_text:${ARABIC_FONT}_38_center_line_spacing_12:${sanitizeOverlay(s.subline)}`,
          "fl_layer_apply,g_north,y_600"
        );
      }
      const ctaLabel = (s.badgeText || "اكتب تفاصيل في كومنت").slice(0, 28);
      layers.push(
        `co_rgb:${theme.bgHex},c_fit,w_580,l_text:${ARABIC_FONT}_38_center:${sanitizeOverlay(ctaLabel)}`,
        "fl_layer_apply,g_north,y_892"
      );
    }

    layers.push("f_png,q_auto:good");
    const imageUrl = `https://res.cloudinary.com/${cloudName}/image/upload/${layers.join("/")}/${basePublicId}.png`;
    results.push({ imageUrl, publicId: basePublicId, slideNumber: slideNum });
  }

  return results;
}