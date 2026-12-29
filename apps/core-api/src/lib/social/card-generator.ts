import {
  getBrandCloudinaryFont,
  getBrandConfig,
  type BrandConfig,
} from "../brands/registry";
import { deleteFromCloudinary, getCloudinaryConfig, uploadToCloudinary } from "../media/cloudinary";
import { renderStudioTemplatePng, type CardTemplateRole } from "./template-renderer";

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
  brand: BrandConfig;
  role: CardTemplateRole;
  slideIndex: number;
  totalSlides: number;
}): Promise<string> {
  const { cloudName } = getCloudinaryConfig();
  const folder = `studio-system/${input.brand.cloudinaryFolder}`;
  const publicIdName = `tpl-v2-${input.role}-${input.slideIndex}-of-${input.totalSlides}`;
  const fullPublicId = `${folder}/${publicIdName}`;

  try {
    const check = await fetch(`https://res.cloudinary.com/${cloudName}/image/upload/${fullPublicId}.png`, {
      method: "HEAD",
      signal: AbortSignal.timeout(4000),
    });
    if (check.ok) return fullPublicId;
  } catch {
    // generate below
  }

  const pngBuf = await renderStudioTemplatePng({
    clientId: input.brand.id,
    brandName: input.brand.theme.displayName,
    primaryHex: input.brand.theme.primaryHex,
    bgHex: input.brand.theme.bgHex,
    role: input.role,
    slideIndex: input.slideIndex,
    totalSlides: input.totalSlides,
    watermarkWord: input.brand.theme.watermarkWord,
    productHeaderBadge: input.brand.theme.productHeaderBadge,
    ctaFooterLabel: input.brand.theme.ctaFooterLabel,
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
  const brand = getBrandConfig(input.clientId);
  const { theme } = brand;
  const arabicFont = getBrandCloudinaryFont(brand);
  const width = 1080;
  const height = 1350;

  let basePublicId: string;
  const hasPhoto = Boolean(input.sourcePublicId);

  if (hasPhoto && input.sourcePublicId) {
    const rawSourcePublicId = input.sourcePublicId;
    try {
      const photoUrl = `https://res.cloudinary.com/${cloudName}/image/upload/c_fill,g_auto,w_944,h_640,f_jpg,q_auto/${rawSourcePublicId}.jpg`;
      const composedBuf = await renderStudioTemplatePng({
        clientId: brand.id,
        brandName: theme.displayName,
        primaryHex: theme.primaryHex,
        bgHex: theme.bgHex,
        role: "product",
        productHeaderBadge: theme.productHeaderBadge,
        ctaFooterLabel: theme.ctaFooterLabel,
        photoUrl,
      });
      const uploaded = await uploadToCloudinary({
        file: composedBuf,
        folder: `${brand.cloudinaryFolder}/social-cards`,
        resourceType: "image",
        filename: `card-${Date.now()}.png`,
      });
      basePublicId = uploaded.publicId;
    } finally {
      // Immediately clean up the raw intermediate photo upload so zero orphan images leak on Cloudinary.
      if (!rawSourcePublicId.startsWith("studio-system/")) {
        await deleteFromCloudinary(rawSourcePublicId, "image").catch(() => false);
      }
    }
  } else {
    basePublicId = await ensureDesignerTemplatePublicId({
      brand,
      role: "product",
      slideIndex: 1,
      totalSlides: 1,
    });
  }

  const layers: string[] = [];

  if (input.badgeText) {
    layers.push(
      `b_rgb:${theme.primaryHex},co_rgb:${theme.bgHex},l_text:${arabicFont}_28_center:${sanitizeOverlay(`  ${input.badgeText}  `)}`,
      `fl_layer_apply,g_north,y_${hasPhoto ? 850 : 285}`
    );
  }

  layers.push(
    `co_rgb:${theme.textHex},c_fit,w_840,l_text:${arabicFont}_${hasPhoto ? 54 : 66}_center:${sanitizeOverlay(input.headline)}`,
    `fl_layer_apply,g_north,y_${hasPhoto ? 935 : 460}`
  );

  const bottomLine = [input.subline, input.priceBadge].filter(Boolean).join("  -  ");
  if (bottomLine) {
    layers.push(
      `co_rgb:${theme.primaryHex},c_fit,w_820,l_text:${arabicFont}_44_center:${sanitizeOverlay(bottomLine)}`,
      `fl_layer_apply,g_north,y_${hasPhoto ? 1110 : 760}`
    );
  }

  layers.push("f_jpg,q_auto:good");

  const imageUrl = `https://res.cloudinary.com/${cloudName}/image/upload/${layers.join("/")}/${basePublicId}.jpg`;
  return { imageUrl, publicId: basePublicId, width, height };
}

export async function buildBrandedCarouselUrls(input: {
  clientId?: string;
  slides: Array<{ headline: string; subline?: string; sourcePublicId?: string; badgeText?: string }>;
}): Promise<Array<{ imageUrl: string; publicId: string; slideNumber: number }>> {
  const { cloudName } = getCloudinaryConfig();
  const brand = getBrandConfig(input.clientId);
  const { theme } = brand;
  const arabicFont = getBrandCloudinaryFont(brand);
  const total = input.slides.length;

  // توليد وتجهيز كل السلايدات بالتوازي لتجنب Timeout على Vercel
  const results = await Promise.all(
    input.slides.map(async (s, i) => {
      const slideNum = i + 1;
      const role: CardTemplateRole = i === 0 ? "cover" : i === total - 1 ? "cta" : "content";

      const basePublicId = await ensureDesignerTemplatePublicId({
        brand,
        role,
        slideIndex: slideNum,
        totalSlides: total,
      });

      const layers: string[] = [];

      if (role === "cover") {
        if (s.badgeText) {
          layers.push(
            `b_rgb:${theme.primaryHex},co_rgb:${theme.bgHex},l_text:${arabicFont}_30_center:${sanitizeOverlay(`   ${s.badgeText}   `)}`,
            "fl_layer_apply,g_north,y_285"
          );
        }
        layers.push(
          `co_rgb:${theme.textHex},c_fit,w_820,l_text:${arabicFont}_70_center:${sanitizeOverlay(s.headline)}`,
          "fl_layer_apply,g_north,y_440"
        );
        if (s.subline) {
          layers.push(
            `co_rgb:CBD5E1,c_fit,w_780,l_text:${arabicFont}_40_center:${sanitizeOverlay(s.subline)}`,
            "fl_layer_apply,g_north,y_825"
          );
        }
      } else if (role === "content") {
        if (s.badgeText) {
          layers.push(
            `b_rgb:${theme.primaryHex},co_rgb:${theme.bgHex},l_text:${arabicFont}_28_center:${sanitizeOverlay(`   ${s.badgeText}   `)}`,
            "fl_layer_apply,g_north,y_265"
          );
        }
        layers.push(
          `co_rgb:${theme.textHex},c_fit,w_800,l_text:${arabicFont}_62_center:${sanitizeOverlay(s.headline)}`,
          "fl_layer_apply,g_north,y_400"
        );
        if (s.subline) {
          layers.push(
            `co_rgb:CBD5E1,c_fit,w_780,l_text:${arabicFont}_40_center:${sanitizeOverlay(s.subline)}`,
            "fl_layer_apply,g_north,y_745"
          );
        }
      } else {
        layers.push(
          `co_rgb:${theme.textHex},c_fit,w_820,l_text:${arabicFont}_64_center:${sanitizeOverlay(s.headline)}`,
          "fl_layer_apply,g_north,y_340"
        );
        if (s.subline) {
          layers.push(
            `co_rgb:CBD5E1,c_fit,w_780,l_text:${arabicFont}_38_center:${sanitizeOverlay(s.subline)}`,
            "fl_layer_apply,g_north,y_600"
          );
        }
        const ctaLabel = (s.badgeText || theme.defaultCtaButtonText).slice(0, 28);
        layers.push(
          `co_rgb:${theme.bgHex},c_fit,w_580,l_text:${arabicFont}_38_center:${sanitizeOverlay(ctaLabel)}`,
          "fl_layer_apply,g_north,y_892"
        );
      }

      layers.push("f_jpg,q_auto:good");
      const imageUrl = `https://res.cloudinary.com/${cloudName}/image/upload/${layers.join("/")}/${basePublicId}.jpg`;
      return { imageUrl, publicId: basePublicId, slideNumber: slideNum };
    })
  );

  return results;
}
