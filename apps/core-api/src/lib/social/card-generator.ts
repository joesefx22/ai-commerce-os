import { getCloudinaryConfig, uploadToCloudinary } from "../media/cloudinary";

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
    bgHex: "07090D",
    textHex: "F7F7F5",
  },
  "am-elixir": {
    clientId: "am-elixir",
    brandName: "A&M ELIXIR",
    primaryHex: "D4AF37",
    bgHex: "0B0907",
    textHex: "FAF6EE",
  },
};

function sanitizeAndEncodeOverlayText(text: string): string {
  const cleaned = text
    .replace(/[\r\n]+/g, " ")
    .replace(/[\/\\?#%]/g, " ")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return encodeURIComponent(cleaned || " ");
}

const DARK_PIXEL_PNG_BASE64 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function ensureCanvasPublicId(clientId: string): Promise<string> {
  const uploaded = await uploadToCloudinary({
    file: DARK_PIXEL_PNG_BASE64,
    folder: `studio-system/${clientId}`,
    publicId: "brand-canvas-v1",
    resourceType: "image",
  });
  return uploaded.publicId;
}

export interface BrandedCardInput {
  clientId?: string;
  format?: "post_4_5" | "story_9_16";
  sourcePublicId?: string;
  preResolvedCanvasId?: string;
  headline: string;
  subline?: string;
  priceBadge?: string;
  badgeText?: string;
  slideIndicator?: string;
}

export async function buildBrandedSocialCardUrl(input: BrandedCardInput): Promise<{
  imageUrl: string;
  publicId: string;
  width: number;
  height: number;
}> {
  const { cloudName } = getCloudinaryConfig();
  const theme = BRAND_THEMES[input.clientId || "ace-gear"] || BRAND_THEMES["ace-gear"];
  const isStory = input.format === "story_9_16";
  const width = 1080;
  const height = isStory ? 1920 : 1350;

  const hasPhoto = Boolean(input.sourcePublicId);
  const basePublicId =
    input.sourcePublicId || input.preResolvedCanvasId || (await ensureCanvasPublicId(theme.clientId));

  const layers: string[] = [];

  if (hasPhoto) {
    layers.push(`c_fill,g_auto,w_${width},h_${height},b_rgb:${theme.bgHex}`);
    layers.push("e_brightness:-25,e_contrast:12");
  } else {
    layers.push(`c_scale,w_${width},h_${height},e_colorize:100,co_rgb:${theme.bgHex}`);
  }

  // هيدر اسم البراند
  layers.push(
    `co_rgb:${theme.primaryHex},l_text:Arial_36_bold:${sanitizeAndEncodeOverlayText(theme.brandName)}`,
    `fl_layer_apply,g_north,y_${isStory ? 150 : 80}`
  );

  // رقم السلايد (مثلاً 1 - 5 بدون / عشان ميضربش رابط Cloudinary)
  if (input.slideIndicator) {
    layers.push(
      `co_rgb:${theme.textHex},l_text:Arial_30_bold:${sanitizeAndEncodeOverlayText(input.slideIndicator)}`,
      `fl_layer_apply,g_north_east,x_65,y_${isStory ? 150 : 80}`
    );
  }

  // شارة الثقة
  if (input.badgeText) {
    const paddedBadge = `  ${input.badgeText}  `;
    layers.push(
      `b_rgb:${theme.primaryHex},co_rgb:${theme.bgHex},l_text:Arial_32_bold:${sanitizeAndEncodeOverlayText(paddedBadge)}`,
      `fl_layer_apply,g_north,y_${isStory ? 340 : 210}`
    );
  }

  // العنوان الرئيسي
  layers.push(
    `co_rgb:${theme.textHex},c_fit,w_900,l_text:Arial_62_bold_center:${sanitizeAndEncodeOverlayText(input.headline)}`,
    `fl_layer_apply,g_center,y_${hasPhoto ? (isStory ? 160 : 140) : -40}`
  );

  // السطر الفرعي أو السعر
  const bottomLine = [input.subline, input.priceBadge].filter(Boolean).join("  -  ");
  if (bottomLine) {
    layers.push(
      `co_rgb:${theme.primaryHex},c_fit,w_880,l_text:Arial_40_bold_center:${sanitizeAndEncodeOverlayText(bottomLine)}`,
      `fl_layer_apply,g_south,y_${isStory ? 280 : 185}`
    );
  }

  layers.push("f_png,q_auto:good");

  const transformation = layers.join("/");
  const imageUrl = `https://res.cloudinary.com/${cloudName}/image/upload/${transformation}/${basePublicId}.png`;

  return {
    imageUrl,
    publicId: basePublicId,
    width,
    height,
  };
}

export async function buildBrandedCarouselUrls(input: {
  clientId?: string;
  slides: Array<{ headline: string; subline?: string; sourcePublicId?: string; badgeText?: string }>;
}): Promise<Array<{ imageUrl: string; publicId: string; slideNumber: number }>> {
  const clientId = input.clientId || "ace-gear";
  const needsCanvas = input.slides.some((s) => !s.sourcePublicId);
  const sharedCanvasId = needsCanvas ? await ensureCanvasPublicId(clientId) : undefined;

  const total = input.slides.length;
  const results: Array<{ imageUrl: string; publicId: string; slideNumber: number }> = [];

  for (let i = 0; i < total; i++) {
    const s = input.slides[i];
    const card = await buildBrandedSocialCardUrl({
      clientId,
      format: "post_4_5",
      sourcePublicId: s.sourcePublicId,
      preResolvedCanvasId: sharedCanvasId,
      headline: s.headline,
      subline: s.subline,
      badgeText: s.badgeText,
      slideIndicator: `${i + 1} - ${total}`,
    });
    results.push({ imageUrl: card.imageUrl, publicId: card.publicId, slideNumber: i + 1 });
  }

  return results;
}