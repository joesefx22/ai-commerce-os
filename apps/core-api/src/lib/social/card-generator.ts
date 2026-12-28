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

// تشفير آمن للنصوص العربية والإنجليزية في روابط Cloudinary Transformations
function encodeOverlayText(text: string): string {
  return encodeURIComponent(text.trim())
    .replace(/%2C/g, "%252C")
    .replace(/%2F/g, "%252F")
    .replace(/%3F/g, "%253F")
    .replace(/%23/g, "%2523");
}

// 1x1 PNG داكن لتوليد كروت نصية أو سلايدات كاروسيل بدون صورة خلفية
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

  const basePublicId = input.sourcePublicId || (await ensureCanvasPublicId(theme.clientId));

  const layers: string[] = [
    // ضبط المقاس + تدرج سينمائي خفيف في الأسفل والأعلى عشان الكلام العربي يقرأ بوضوح
    `c_fill,g_auto,w_${width},h_${height},b_rgb:${theme.bgHex}`,
    input.sourcePublicId ? `e_brightness:-18,e_contrast:10` : `e_colorize:100,co_rgb:${theme.bgHex}`,
    // هيدر اسم البراند فوق
    `l_text:Arial_34_bold:${encodeOverlayText(theme.brandName)},co_rgb:${theme.primaryHex},g_north,y_${isStory ? 150 : 75}`,
  ];

  // رقم السلايد لو كاروسيل (مثلاً 1 / 5)
  if (input.slideIndicator) {
    layers.push(
      `l_text:Arial_28_bold:${encodeOverlayText(input.slideIndicator)},co_rgb:${theme.textHex},g_north_east,x_65,y_${isStory ? 150 : 75}`
    );
  }

  // شارة الثقة أو العرض
  if (input.badgeText) {
    layers.push(
      `l_text:Arial_32_bold:${encodeOverlayText(input.badgeText)},co_rgb:${theme.bgHex},b_rgb:${theme.primaryHex},bo_12px_solid_rgb:${theme.primaryHex},r_20,g_south,y_${isStory ? 560 : 340}`
    );
  }

  // العنوان الرئيسي (يدعم العربي بسلاسة عبر Pango داخل Cloudinary)
  layers.push(
    `l_text:Arial_62_bold:${encodeOverlayText(input.headline)},co_rgb:${theme.textHex},w_920,c_fit,g_south,y_${isStory ? 400 : 195}`
  );

  // السطر الفرعي أو السعر
  const bottomLine = [input.subline, input.priceBadge].filter(Boolean).join("  •  ");
  if (bottomLine) {
    layers.push(
      `l_text:Arial_44_bold:${encodeOverlayText(bottomLine)},co_rgb:${theme.primaryHex},w_920,c_fit,g_south,y_${isStory ? 280 : 95}`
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
  const total = input.slides.length;
  const results: Array<{ imageUrl: string; publicId: string; slideNumber: number }> = [];

  for (let i = 0; i < total; i++) {
    const s = input.slides[i];
    const card = await buildBrandedSocialCardUrl({
      clientId: input.clientId,
      format: "post_4_5",
      sourcePublicId: s.sourcePublicId,
      headline: s.headline,
      subline: s.subline,
      badgeText: s.badgeText,
      slideIndicator: `${i + 1} / ${total}`,
    });
    results.push({ imageUrl: card.imageUrl, publicId: card.publicId, slideNumber: i + 1 });
  }

  return results;
}