export type BrandInventorySource = "supabase_ops" | "brand_profile";
export type BrandReelArchetype = "cinematic" | "dynamic" | "luxury";

export interface BrandPromptContext {
  clientId?: string;
  brandName: string;
  brandNameAr: string;
  domain: string;
  tone: string;
  shippingRule: string;
  trustProof: string;
  primaryCta: string;
  avoidWords: string[];
  language: string;
}

export interface BrandTheme {
  displayName: string;
  primaryHex: string;
  bgHex: string;
  textHex: string;
  watermarkWord: string;
  cloudinaryFont: string;
  cloudinaryFontEnvVar?: string;
  videoFontAr: string;
  productHeaderBadge: string;
  ctaFooterLabel: string;
  defaultCardBadge: string;
  defaultCtaButtonText: string;
}

export interface BrandCommentAutomation {
  priceReplies: string[];
  objectionReplies: string[];
  privateDmTemplate: string;
  sampleSimComment: string;
}

export interface BrandCommandExamples {
  cardCommand: string;
  carouselCommand: string;
  postCommand: string;
  campaignTopic: string;
  adsSpySuggestions: string;
}

export interface BrandProfileCatalog {
  summaryAr: string;
  pillars: string[];
  audienceNotes: string[];
  seasonalAngles: {
    winter: string;
    spring: string;
    summer: string;
    autumn: string;
  };
}

export interface BrandConfig {
  id: string;
  emoji: string;
  brandName: string;
  brandNameAr: string;
  domain: string;
  industry: string;
  language: string;
  tone: string;
  shippingRule: string;
  trustProof: string;
  primaryCta: string;
  avoidWords: string[];
  inventorySource: BrandInventorySource;
  storeUrlEnvVar: string;
  cloudinaryFolder: string;
  defaultHashtags: string[];
  defaultAdsSpyKeyword: string;
  defaultReelArchetype: BrandReelArchetype;
  theme: BrandTheme;
  commentAutomation: BrandCommentAutomation;
  examples: BrandCommandExamples;
  brandProfileCatalog?: BrandProfileCatalog;
}

export const DEFAULT_CLIENT_ID = "ace-gear" as const;

export const BRAND_REGISTRY: Record<string, BrandConfig> = {
  "ace-gear": {
    id: "ace-gear",
    emoji: "🎾",
    brandName: "Ace Gear Store",
    brandNameAr: "إيس جير ستور",
    domain: "معدات البادل والتنس وأحذية الملاعب الأصلية في مصر",
    industry: "Padel, Tennis & Court Footwear E-Commerce (Egypt)",
    language: "ar-EG",
    tone: "شبابي رياضي واثق، خبير عملي، صريح ومباشر بلهجة مصرية قاهرية بدون تصنّع أو مبالغة",
    shippingRule: "شحن مجاني فوق 6,000 ج.م | InstaPay أو عند الاستلام",
    trustProof:
      "منتجات أصلية 100% مع فحص فني كامل قبل الشحن (للجديد وكسر الزيرو)، وخيار الدفع بـ InstaPay أو عند الاستلام",
    primaryCta:
      'اكتب "تفاصيل" أو "السعر" في كومنت وهنبعتلك السعر والترشيح الأنسب لمستواك، أو اطلب مباشرة من Ace Gear Store',
    avoidWords: [
      "نقدم لكم اليوم",
      "هل تبحث عن",
      "تجربة استثنائية",
      "جودة لا تضاهى",
      "لا تفوت الفرصة الذهبية",
      "خيارك الأمثل",
      "أفضل منتج في العالم",
      "الموضوع مش مجرد",
    ],
    inventorySource: "supabase_ops",
    storeUrlEnvVar: "ACE_GEAR_STORE_URL",
    cloudinaryFolder: "ace-gear",
    defaultHashtags: ["#بادل_مصر", "#تنس_مصر", "#AceGearStore", "#PadelEgypt", "#بادل"],
    defaultAdsSpyKeyword: "بادل",
    defaultReelArchetype: "cinematic",
    theme: {
      displayName: "ACE GEAR STORE",
      primaryHex: "00B8FF",
      bgHex: "05080F",
      textHex: "F8FAFC",
      watermarkWord: "PRO GUIDE",
      cloudinaryFont: "Cairo-Bold.ttf",
      cloudinaryFontEnvVar: "CLOUDINARY_ARABIC_FONT",
      videoFontAr: "Cairo",
      productHeaderBadge: "ORIGINAL GEAR",
      ctaFooterLabel: "100% ORIGINAL  •  INSPECTED  •  EGYPT DELIVERY",
      defaultCardBadge: "أصلي ومفحوص 100%",
      defaultCtaButtonText: "اكتب تفاصيل في كومنت",
    },
    commentAutomation: {
      priceReplies: [
        "منورنا يا كابتن! بعتنالك السعر وكل التفاصيل في الرسايل دلوقتي 👌",
        "أهلاً بيك! التفاصيل والسعر وصلك في الخاص حالاً 📩",
        "تحت أمرك يا فندم، بعتنالك كل المواصفات والسعر على الخاص ⚡",
        "نورت الصفحة! شوف الخاص بعتنالك التفاصيل والترشيح الأنسب لمستواك 🎾",
      ],
      objectionReplies: [
        "حقك تسأل يا كابتن! كل قطعة عندنا أصلية 100% ومفحوصة فنياً قبل الشحن — بعتنالك تفاصيل الضمان في الخاص 👌",
        "سؤال مهم جداً، كل معداتنا أصلية ومفحوصة بالكامل وليك معاينة عند الاستلام. بعتنالك التفاصيل في الخاص 📩",
      ],
      privateDmTemplate:
        "أهلاً بيك في Ace Gear Store 🎾 كل معدات البادل والتنس عندنا أصلية 100% ومفحوصة فنياً قبل الشحن، والشحن مجاني فوق 6,000 ج.م (InstaPay أو عند الاستلام). قولّي بتدور على مضرب ولا حذاء ومستوى لعبك إيه عشان أرشّحلك الأنسب بالأسعار المتاحة حالياً!",
      sampleSimComment: "بكام مضرب بابولات Technical Viper؟",
    },
    examples: {
      cardCommand: "/card مضرب Babolat Viper 2026 | 11,500 ج.م | أصلي ومفحوص 100%",
      carouselCommand: "/carousel إزاي تختار أول مضرب بادل حسب مستواك",
      postCommand: "/post عرض جديد على مضرب بابولات 2026",
      campaignTopic: "مضرب بادل بابولات Technical Viper",
      adsSpySuggestions: '"padel" أو "مضرب بادل"',
    },
  },
  "am-elixir": {
    id: "am-elixir",
    emoji: "✨",
    brandName: "A&M Elixir",
    brandNameAr: "إيه آند إم إلكسير",
    domain: "العطور الفاخرة والمستوحاة من عطور النيش والهدايا الراقية في مصر",
    industry: "Luxury Fragrances & Perfumes (Egypt)",
    language: "ar-EG",
    tone: "هادي، راقي، حسي، جمل قصيرة فخمة بلهجة مصرية مهذبة بدون استعجال أو نبرة تخفيضات شعبية",
    shippingRule:
      "توصيل آمن ومجهز بتغليف هدايا فاخر لجميع محافظات مصر حسب سياسة الشحن المعلنة في المتجر",
    trustProof:
      "تركيبات عطرية مركزة مستوحاة من أرقى عطور النيش بثبات طويل وفوحان متوازن وتغليف فاخر يليق بالهدايا",
    primaryCta:
      "اكتشف مجموعتنا الآن عبر A&M Elixir أو اكتب اسم العطر أو ذوقك في كومنت عشان نرشحلك الأنسب",
    avoidWords: [
      "الحق العرض",
      "تحطيم أسعار",
      "بسرعة قبل ما يخلص",
      "هل تبحث عن",
      "نقدم لكم اليوم",
      "تجربة استثنائية",
      "جودة لا تضاهى",
      "الموضوع مش مجرد",
    ],
    inventorySource: "brand_profile",
    storeUrlEnvVar: "AM_ELIXIR_STORE_URL",
    cloudinaryFolder: "am-elixir",
    defaultHashtags: ["#عطور_فاخرة", "#عطور_مصر", "#AMElixir", "#LuxuryPerfumesEgypt", "#عطور_نيش"],
    defaultAdsSpyKeyword: "عطور",
    defaultReelArchetype: "luxury",
    theme: {
      displayName: "A&M ELIXIR",
      primaryHex: "D4AF37",
      bgHex: "090705",
      textHex: "FAF6EE",
      watermarkWord: "LUXURY",
      cloudinaryFont: "Cairo-Bold.ttf",
      cloudinaryFontEnvVar: "AM_ELIXIR_FONT",
      videoFontAr: "Amiri",
      productHeaderBadge: "LUXURY PERFUMES",
      ctaFooterLabel: "LUXURY SCENTS  •  LONG-LASTING  •  EGYPT DELIVERY",
      defaultCardBadge: "ثبات وفوحان فاخر",
      defaultCtaButtonText: "اكتب اسم العطر في كومنت",
    },
    commentAutomation: {
      priceReplies: [
        "نورتنا في A&M Elixir ✨ بعتنالك التفاصيل وترشيحات المجموعة في الرسايل دلوقتي 📩",
        "أهلاً بحضرتك! تفاصيل العطور والأسعار وصلتك في الخاص حالاً ✨",
        "تحت أمرك يا فندم، بعتنالك كل التفاصيل وخيارات التغليف الفاخر على الخاص 🖤",
      ],
      objectionReplies: [
        "حقك تماماً تتأكد قبل الاختيار ✨ تركيباتنا العطرية مركزة بثبات وفوحان متوازن وبعتنالك كل التفاصيل في الخاص 📩",
        "سؤال مهم جداً، بنستخدم خامات عطرية عالية النقاء مع تغليف فاخر وآمن للشحن. بعتنالك تفاصيل الثبات والاختيار في الخاص ✨",
      ],
      privateDmTemplate:
        "أهلاً بحضرتك في A&M Elixir ✨ متخصصون في العطور الفاخرة والمستوحاة من أرقى عطور النيش بتركيز عالٍ وثبات طويل وتغليف هدايا راقٍ لجميع محافظات مصر. قولّنا بتفضل النوتات الشرقية والدافئة ولا الفريش والمنعشة، أو المناسبة اللي بتختار لها، عشان نرشحلك العطر الأنسب لذوقك!",
      sampleSimComment: "بكام عطر العود الشرقي وثباته قد إيه؟",
    },
    examples: {
      cardCommand: "/card عطر العود والعنبر الملكي | اطلب السعر في كومنت | ثبات وفوحان فاخر",
      carouselCommand: "/carousel إزاي تختار العطر المناسب لشخصيتك وموسمك في مصر",
      postCommand: "/post إصدار جديد من مجموعة العطور الشرقية الفاخرة",
      campaignTopic: "عطر شرقي فاخر بالعود والعنبر للسهرات",
      adsSpySuggestions: '"عطور نيش" أو "perfumes egypt"',
    },
    brandProfileCatalog: {
      summaryAr:
        "براند عطور فاخرة ومستوحاة من عطور النيش في مصر — يركز على الثبات الطويل، الفوحان المتوازن، وتجربة تغليف الهدايا الراقية. لا يوجد ربط كتالوج أسعار مباشر بعد، لذا يُمنع تماماً اختراع أسعار بالجنيه أو خصومات أو كميات مخزون.",
      pillars: [
        "العطور الشرقية والدافئة (عود، عنبر، فانيليا، بخور وتوابل) — للسهرات والشتاء والحضور الفخم",
        "العطور الخشبية والأروماتيك المتوازنة (أخشاب الأرز، الصندل، الباتشولي، الجلود) — للعمل والاستخدام اليومي الراقي",
        "العطور الفريش والزهرية والحمضية (برجموت، ياسمين، مسك أبيض، نوتات بحرية) — للنهار والصيف والانتعاش الهادئ",
        "باقات وتغليف الهدايا الفاخر — اختيار جاهز وراقٍ للمناسبات مع ترشيح شخصي حسب الذوق",
      ],
      audienceNotes: [
        "محبو العطور الفاخرة في مصر الباحثون عن ثبات وفوحان حقيقي وتجربة فخمة بدون مبالغة دعائية",
        "المشترون الباحثون عن هدية راقية بتغليف فخم وجاهز للمناسبات",
        "العملاء المترددون في شراء عطر أونلاين بدون تجربة — يحتاجون وصفاً حسياً دقيقاً للنوتات ووقت الاستخدام",
      ],
      seasonalAngles: {
        winter:
          "الشتاء والسهرات في مصر — ذروة العطور الشرقية الدافئة (العود، العنبر، الفانيليا، التوابل) وهدايا نهاية وبداية العام",
        spring:
          "الربيع في مصر — توازن النوتات الزهرية والخشبية الناعمة والمسك الأبيض للخروجات النهارية والمسائية",
        summer:
          "الصيف والساحل في مصر — العطور الفريش والحمضية والبحرية المنعشة للنهار مع عطور السهر المسائية المتوازنة",
        autumn:
          "الخريف والعودة للعمل في مصر — العطور الخشبية والأروماتيك والجلود الدافئة لإطلالة عمل راقية",
      },
    },
  },
};

export function normalizeBrandId(clientId?: string | null): string {
  return String(clientId || "").trim().toLowerCase();
}

export function isValidBrandId(clientId?: string | null): boolean {
  const key = normalizeBrandId(clientId);
  return Boolean(key && Object.prototype.hasOwnProperty.call(BRAND_REGISTRY, key));
}

export function listBrands(): BrandConfig[] {
  return Object.values(BRAND_REGISTRY);
}

export function getBrandConfigOrNull(clientId?: string | null): BrandConfig | null {
  const key = normalizeBrandId(clientId);
  if (!key || !Object.prototype.hasOwnProperty.call(BRAND_REGISTRY, key)) {
    return null;
  }
  return BRAND_REGISTRY[key];
}

export function getBrandConfig(clientId?: string | null): BrandConfig {
  return getBrandConfigOrNull(clientId) || BRAND_REGISTRY[DEFAULT_CLIENT_ID];
}

export function toBrandPromptContext(brand: BrandConfig): BrandPromptContext {
  return {
    clientId: brand.id,
    brandName: brand.brandName,
    brandNameAr: brand.brandNameAr,
    domain: brand.domain,
    tone: brand.tone,
    shippingRule: brand.shippingRule,
    trustProof: brand.trustProof,
    primaryCta: brand.primaryCta,
    avoidWords: [...brand.avoidWords],
    language: brand.language,
  };
}

export function getBrandStoreUrl(brand: BrandConfig): string {
  const raw = (process.env[brand.storeUrlEnvVar] || "").trim();
  return raw.replace(/\/$/, "");
}

export function buildBrandUtmUrl(brand: BrandConfig, campaign: string): string {
  const base = getBrandStoreUrl(brand);
  if (!base) return "";
  return `${base}?utm_source=social&utm_medium=organic&utm_campaign=${encodeURIComponent(campaign)}`;
}

export function getBrandCloudinaryFont(brand: BrandConfig): string {
  const envSpecific = brand.theme.cloudinaryFontEnvVar
    ? (process.env[brand.theme.cloudinaryFontEnvVar] || "").trim()
    : "";
  if (envSpecific) return envSpecific;

  const sharedArabic = (process.env.CLOUDINARY_ARABIC_FONT || "").trim();
  if (sharedArabic) return sharedArabic;

  return brand.theme.cloudinaryFont || "Cairo-Bold.ttf";
}

export function getBrandFontFallbackChain(brand: BrandConfig): string[] {
  const configured = getBrandCloudinaryFont(brand);
  const ordered = [configured, "Cairo-Bold.ttf", "Arial"];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const font of ordered) {
    const clean = font.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      unique.push(clean);
    }
  }
  return unique;
}
