import { routeFastText } from "../ai/router";
import { composeSkillPrompt, resolveBrandContext } from "../ai/skills/router";
import type { BrandPromptContext } from "../ai/skills/types";
import { getBrandConfig } from "../brands/registry";
import { getSupabaseAdmin } from "../db/supabase";
import { getCairoHour } from "../time";
import { getMetaCredentials } from "./meta-publisher";

const GRAPH_VERSION = "v21.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export async function checkMetaConnectionReport(): Promise<string> {
  const { pageId, igAccountId, pageAccessToken, appId } = getMetaCredentials();
  const lines: string[] = ["🔗 فحص ربط Meta (Facebook + Instagram)", ""];

  if (!pageAccessToken) {
    return [
      "⏳ تطبيق Meta غير مربوط بعد.",
      "",
      "المفاتيح المطلوبة في Vercel:",
      "• META_PAGE_ACCESS_TOKEN: ❌ ناقص",
      `• META_PAGE_ID: ${pageId ? "✅ موجود" : "❌ ناقص"}`,
      `• META_IG_ACCOUNT_ID: ${igAccountId ? "✅ موجود" : "❌ ناقص"}`,
      `• META_APP_ID: ${appId ? "✅ موجود" : "⚪ اختياري"}`,
      "",
      "💡 شغّل على جهازك: node studio/tools/meta-token-helper.mjs عشان يستخرج توكن دائم ويجيب الـ IDs ويرفعهم على Vercel أوتوماتيك.",
    ].join("\n");
  }

  // 1) فحص صفحة الفيسبوك
  if (pageId) {
    try {
      const res = await fetch(
        `${GRAPH_BASE}/${pageId}?fields=id,name,fan_count,followers_count,instagram_business_account{id,username,followers_count}&access_token=${encodeURIComponent(pageAccessToken)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      const data = (await res.json()) as {
        name?: string;
        fan_count?: number;
        followers_count?: number;
        instagram_business_account?: { id?: string; username?: string; followers_count?: number };
        error?: { message?: string };
      };
      if (res.ok && data.name) {
        lines.push(`✅ Facebook Page: ${data.name}`);
        lines.push(`   ↳ متابعين: ${data.followers_count ?? data.fan_count ?? 0}`);
        if (data.instagram_business_account?.username) {
          lines.push(
            `✅ Instagram Linked: @${data.instagram_business_account.username} (${data.instagram_business_account.followers_count ?? 0} متابع)`
          );
        }
      } else {
        lines.push(`🔴 Facebook Page: خطأ (${data.error?.message || `HTTP ${res.status}`})`);
      }
    } catch (err) {
      lines.push(`🔴 Facebook Page: ${err instanceof Error ? err.message : "Timeout"}`);
    }
  } else {
    lines.push("⚠️ META_PAGE_ID غير مضاف.");
  }

  // 2) فحص حساب إنستجرام مباشرة لو مضاف
  if (igAccountId) {
    try {
      const igRes = await fetch(
        `${GRAPH_BASE}/${igAccountId}?fields=id,username,followers_count,media_count&access_token=${encodeURIComponent(pageAccessToken)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      const ig = (await igRes.json()) as {
        username?: string;
        followers_count?: number;
        media_count?: number;
        error?: { message?: string };
      };
      if (igRes.ok && ig.username) {
        lines.push(
          `✅ IG Business API: @${ig.username} | بوستات: ${ig.media_count ?? 0} | متابعين: ${ig.followers_count ?? 0}`
        );
      } else {
        lines.push(`🔴 IG Business API: ${ig.error?.message || `HTTP ${igRes.status}`}`);
      }
    } catch (err) {
      lines.push(`🔴 IG Business API: ${err instanceof Error ? err.message : "Timeout"}`);
    }
  } else {
    lines.push("⚪ META_IG_ACCOUNT_ID غير مضاف (سيُكتشف أوتوماتيك بأداة meta-token-helper.mjs).");
  }

  lines.push(
    "",
    "🌐 Webhook URL لـ Meta Dashboard:",
    "https://ai-commerce-os-core-api.vercel.app/api/webhooks/meta"
  );
  return lines.join("\n");
}

export async function fetchMetaInsightsReport(clientId?: string): Promise<string> {
  const brand = getBrandConfig(clientId);
  const { pageId, igAccountId, pageAccessToken } = getMetaCredentials();
  const db = getSupabaseAdmin();

  if (!pageAccessToken || (!pageId && !igAccountId)) {
    return `⏳ ربط Meta Insights لبراند ${brand.brandName} غير مفعّل بعد — أضف مفاتيح Meta الأول وجرّب /meta_check.`;
  }

  const lines: string[] = [`📊 تقرير أداء السوشيال ميديا — ${brand.brandName} (Meta Insights)`, ""];

  // 1) إحصائيات إنستجرام (آخر 8 بوستات + الوصول والتفاعل)
  if (igAccountId) {
    try {
      const mediaRes = await fetch(
        `${GRAPH_BASE}/${igAccountId}/media?fields=id,caption,media_type,like_count,comments_count,timestamp,permalink&limit=8&access_token=${encodeURIComponent(pageAccessToken)}`,
        { signal: AbortSignal.timeout(12000) }
      );
      const mediaData = (await mediaRes.json()) as {
        data?: Array<{
          id: string;
          caption?: string;
          media_type?: string;
          like_count?: number;
          comments_count?: number;
          timestamp?: string;
        }>;
        error?: { message?: string };
      };

      if (mediaRes.ok && Array.isArray(mediaData.data) && mediaData.data.length > 0) {
        let totalLikes = 0;
        let totalComments = 0;
        let totalReach = 0;
        let totalSaves = 0;
        let bestPost: { label: string; score: number } | null = null;
        const hourBuckets: Record<number, { count: number; score: number }> = {};

        for (const item of mediaData.data) {
          const likes = Number(item.like_count || 0);
          const comments = Number(item.comments_count || 0);
          totalLikes += likes;
          totalComments += comments;

          // سحب reach و saved للبوست لو متاحين
          let reach = 0;
          let saves = 0;
          try {
            const insRes = await fetch(
              `${GRAPH_BASE}/${item.id}/insights?metric=reach,saved&access_token=${encodeURIComponent(pageAccessToken)}`,
              { signal: AbortSignal.timeout(6000) }
            );
            if (insRes.ok) {
              const ins = (await insRes.json()) as {
                data?: Array<{ name?: string; values?: Array<{ value?: number }> }>;
              };
              for (const m of ins.data || []) {
                const v = Number(m.values?.[0]?.value || 0);
                if (m.name === "reach") reach = v;
                if (m.name === "saved") saves = v;
              }
            }
          } catch {
            // بعض البوستات الجديدة جداً قد لا تحتوي insights بعد
          }

          totalReach += reach;
          totalSaves += saves;
          const score = likes + comments * 3 + saves * 5;

          if (!bestPost || score > bestPost.score) {
            bestPost = {
              label: `[${item.media_type || "POST"}] ${(item.caption || "بدون وصف").slice(0, 48)}`,
              score,
            };
          }

          if (item.timestamp) {
            const ts = new Date(item.timestamp);
            if (!Number.isNaN(ts.getTime())) {
              const hr = getCairoHour(ts);
              if (!hourBuckets[hr]) hourBuckets[hr] = { count: 0, score: 0 };
              hourBuckets[hr].count += 1;
              hourBuckets[hr].score += score;
            }
          }
        }

        const bestHourEntry = Object.entries(hourBuckets).sort(
          (a, b) => b[1].score / b[1].count - a[1].score / a[1].count
        )[0];

        lines.push(`📸 Instagram (آخر ${mediaData.data.length} بوستات):`);
        lines.push(`• إجمالي الوصول (Reach): ${totalReach.toLocaleString("en-US")}`);
        lines.push(`• لايكات: ${totalLikes} | كومنتات: ${totalComments} | حفظ (Saves): ${totalSaves}`);
        if (bestPost) lines.push(`• 🏆 الأقوى تفاعلاً: ${bestPost.label}`);
        if (bestHourEntry) lines.push(`• ⏰ أفضل ساعة نشر من بياناتك: ${bestHourEntry[0]}:00 بتوقيت القاهرة`);

        if (db) {
          const { error: igInsErr } = await db.from("social_insights").insert({
            client_id: brand.id,
            platform: "instagram",
            reach: totalReach,
            likes: totalLikes,
            comments_count: totalComments,
            saves: totalSaves,
          });
          if (igInsErr) {
            console.error("Failed inserting Instagram social_insights:", igInsErr.message);
          }
        }
      } else {
        lines.push(`📸 Instagram: ${mediaData.error?.message || "لا توجد بوستات منشورة بعد."}`);
      }
    } catch (err) {
      lines.push(`📸 Instagram: خطأ (${err instanceof Error ? err.message : "Timeout"})`);
    }
  }

  // 2) إحصائيات صفحة فيسبوك
  if (pageId) {
    try {
      const fbRes = await fetch(
        `${GRAPH_BASE}/${pageId}/insights?metric=page_impressions_unique,page_post_engagements&period=days_28&access_token=${encodeURIComponent(pageAccessToken)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      const fbData = (await fbRes.json()) as {
        data?: Array<{ name?: string; values?: Array<{ value?: number }> }>;
        error?: { message?: string };
      };
      if (fbRes.ok && Array.isArray(fbData.data)) {
        const vals: Record<string, number> = {};
        for (const m of fbData.data) {
          const lastVal = m.values?.[m.values.length - 1]?.value;
          if (m.name) vals[m.name] = Number(lastVal || 0);
        }
        lines.push(
          "",
          "📘 Facebook Page (آخر 28 يوم):",
          `• الوصول (Reach): ${(vals.page_impressions_unique || 0).toLocaleString("en-US")}`,
          `• التفاعل (Engagements): ${(vals.page_post_engagements || 0).toLocaleString("en-US")}`
        );
        if (db) {
          const { error: fbInsErr } = await db.from("social_insights").insert({
            client_id: brand.id,
            platform: "facebook",
            reach: vals.page_impressions_unique || 0,
            likes: vals.page_post_engagements || 0,
          });
          if (fbInsErr) {
            console.error("Failed inserting Facebook social_insights:", fbInsErr.message);
          }
        }
      } else if (fbData.error?.message) {
        lines.push("", `📘 Facebook Insights: ${fbData.error.message}`);
      }
    } catch (err) {
      lines.push("", `📘 Facebook: خطأ (${err instanceof Error ? err.message : "Timeout"})`);
    }
  }

  // 3) ملخص أسئلة واعتراضات الكومنتات المتخزنة عندنا
  if (db) {
    const { data: comments } = await db
      .from("social_comments")
      .select("intent, comment_text")
      .eq("client_id", brand.id)
      .order("created_at", { ascending: false })
      .limit(40);
    if (comments && comments.length > 0) {
      const counts: Record<string, number> = {};
      for (const c of comments) counts[c.intent] = (counts[c.intent] || 0) + 1;
      lines.push(
        "",
        `💬 نبض الكومنتات (آخر ${comments.length} كومنت):`,
        ...Object.entries(counts).map(([k, v]) => `• ${k}: ${v}`)
      );
    }
  }

  return lines.join("\n");
}

async function analyzeAdsWithFastAI(
  keyword: string,
  adsSummary: string,
  brand?: Partial<BrandPromptContext>
): Promise<string | null> {
  const brandCtx = resolveBrandContext(brand);
  const composed = composeSkillPrompt("ads_spy", brandCtx);

  const userPrompt = `حلّل إعلانات المنافسين النشطة في مصر لكلمة "${keyword}" لصالح براند ${brandCtx.brandName} (${brandCtx.brandNameAr} — ${brandCtx.domain}).
استخرج باختصار شديد بدون أي رموز ماركداون (** أو #):
1) الموثّق من الإعلانات (Observed): أقوى 3 زوايا بيع (Hooks) وعروض ظاهرة فعلاً في الإعلانات الأطول عمراً (+14 يوم).
2) الثغرة التنافسية (Inferred Gap): نقطة الضعف اللي نقدر نكسبهم فيها بدليلنا الحقيقي (${brandCtx.trustProof} | ${brandCtx.shippingRule}).
3) رد الفعل الفوري (Counter-Move): فكرة إعلان/ريل مضادة + 3 هوكات مصرية وفرضية اختبار (CTR أو تكلفة الرسالة) جاهزة الأسبوع ده.

بيانات الإعلانات الخام (للتحليل فقط):
${adsSummary.slice(0, 3500)}`;

  const ai = await routeFastText(composed.systemPrompt, userPrompt, {
    role: "ads_spy",
    temperature: 0.6,
    minLength: 20,
  });
  return ai ? ai.text : null;
}

export async function searchMetaAdLibraryReport(
  keyword: string,
  clientId?: string,
  brand?: Partial<BrandPromptContext>
): Promise<string> {
  const brandConfig = getBrandConfig(clientId || brand?.clientId);
  const { adLibraryToken } = getMetaCredentials();
  const cleanKw = keyword.trim() || brandConfig.defaultAdsSpyKeyword;
  const webLink = `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=EG&q=${encodeURIComponent(cleanKw)}`;

  if (!adLibraryToken) {
    return [
      `🕵️ رادار إعلانات السوق في مصر — ${brandConfig.brandName} ("${cleanKw}")`,
      "⏳ مفاتيح Meta مش مضافة بعد لجلب الإعلانات عبر API.",
      `🔗 تقدر تفتح إعلانات المنافسين النشطة دلوقتي من هنا:\n${webLink}`,
    ].join("\n\n");
  }

  try {
    const params = new URLSearchParams({
      access_token: adLibraryToken,
      ad_active_status: "ACTIVE",
      ad_type: "ALL",
      ad_reached_countries: JSON.stringify(["EG"]),
      search_terms: cleanKw,
      fields: "id,page_name,ad_delivery_start_time,ad_creative_bodies,ad_creative_link_titles,ad_snapshot_url",
      limit: "15",
    });

    const res = await fetch(`${GRAPH_BASE}/ads_archive?${params.toString()}`, {
      signal: AbortSignal.timeout(15000),
    });
    const data = (await res.json()) as {
      data?: Array<{
        page_name?: string;
        ad_delivery_start_time?: string;
        ad_creative_bodies?: string[];
        ad_creative_link_titles?: string[];
      }>;
      error?: { message?: string; code?: number };
    };

    if (!res.ok || data.error) {
      return [
        `🕵️ رادار Meta Ad Library ("${cleanKw}")`,
        `⚠️ Meta API رجّع: ${data.error?.message || `HTTP ${res.status}`}`,
        "💡 ملحوظة: واجهة ads_archive في Meta بتحتاج تفعيل الهوية مرة واحدة على facebook.com/ads/library/api (مجاني).",
        `🔗 في الوقت الحالي تقدر تشوف الإعلانات النشطة في مصر مباشرة من هنا:\n${webLink}`,
      ].join("\n\n");
    }

    const ads = data.data || [];
    if (ads.length === 0) {
      return `🕵️ لم يتم العثور على إعلانات نشطة في مصر للكلمة "${cleanKw}". جرّب كلمة تانية زي ${brandConfig.examples.adsSpySuggestions}.\n🔗 ${webLink}`;
    }

    const nowMs = Date.now();
    const enriched = ads.map((ad) => {
      const startMs = ad.ad_delivery_start_time ? Date.parse(ad.ad_delivery_start_time) : nowMs;
      const daysActive = Math.max(1, Math.round((nowMs - startMs) / (1000 * 60 * 60 * 24)));
      const body = (ad.ad_creative_bodies?.[0] || ad.ad_creative_link_titles?.[0] || "").replace(/\s+/g, " ").trim();
      return { page: ad.page_name || "معلن", daysActive, body };
    });

    // ترتيب الإعلانات الأقدم (اللي شغالة بقالها فترة طويلة = بتكسب!)
    enriched.sort((a, b) => b.daysActive - a.daysActive);
    const winners = enriched.filter((a) => a.daysActive >= 14);
    const topList = enriched.slice(0, 6);

    const summaryForAi = topList
      .map((a, i) => `${i + 1}) ${a.page} (شغال من ${a.daysActive} يوم): ${a.body.slice(0, 220)}`)
      .join("\n");

    const aiInsight = await analyzeAdsWithFastAI(cleanKw, summaryForAi, {
      clientId: brandConfig.id,
      ...brand,
    });

    const out: string[] = [
      `🕵️ رادار إعلانات مصر (${brandConfig.brandName}) — "${cleanKw}"`,
      `• إجمالي الإعلانات المرصودة: ${ads.length} | إعلانات رابحة (+14 يوم): ${winners.length}`,
      "",
      "🔥 أطول الإعلانات استمراراً (مؤشر ربحية):",
      ...topList.slice(0, 4).map((a) => `• ${a.page} (${a.daysActive} يوم): ${a.body.slice(0, 95) || "إعلان بصري"}`),
    ];

    if (aiInsight) {
      out.push("", "🧠 تحليل السوق وزوايا الكسب:", aiInsight);
    }
    out.push("", `🔗 عرض الكل في Ad Library:\n${webLink}`);
    return out.join("\n");
  } catch (err) {
    return `⚠️ تعذّر الاتصال بـ Meta Ad Library: ${err instanceof Error ? err.message : String(err)}\n🔗 ${webLink}`;
  }
}

export function buildAdBudgetPlan(priceEgp: number, costEgp: number, shippingEgp = 120): string {
  if (!Number.isFinite(priceEgp) || !Number.isFinite(costEgp) || priceEgp <= costEgp) {
    return [
      "💰 حاسبة ميزانية إعلانات Meta الذكية (بناءً على هامش ربحك الفعلي):",
      "الصيغة: /ad_budget سعر_البيع التكلفة [الشحن_اختياري]",
      "مثال: /ad_budget 11500 8500",
    ].join("\n");
  }

  const grossProfit = priceEgp - costEgp - shippingEgp;
  const marginPct = Math.round((grossProfit / priceEgp) * 1000) / 10;
  const breakEvenRoas = Math.round((priceEgp / Math.max(1, grossProfit)) * 100) / 100;
  const targetMaxCpa = Math.round(grossProfit * 0.35); // نصرف حد أقصى 35% من صافي الربح على الإعلان
  const dailyTestBudget = Math.max(250, Math.min(1500, Math.round(targetMaxCpa * 0.6)));
  const killRuleSpend = Math.round(targetMaxCpa * 1.2);

  return [
    `💰 خطة إعلان Meta الذكية (سعر ${priceEgp.toLocaleString("en-US")} ج.م | تكلفة ${costEgp.toLocaleString("en-US")} ج.م)`,
    "",
    `• صافي الربح قبل الإعلان (بعد ~${shippingEgp} شحن): ${grossProfit.toLocaleString("en-US")} ج.م (${marginPct}%)`,
    `• نقطة التعادل (Break-Even ROAS): ${breakEvenRoas}x`,
    `• أقصى تكلفة مسموحة للبيعة (Target CPA): ${targetMaxCpa.toLocaleString("en-US")} ج.م`,
    "",
    "🎯 خطة التنفيذ الموصى بها في مصر:",
    `• ميزانية اختبار الهوك (3 أيام): ${dailyTestBudget.toLocaleString("en-US")} ج.م / يوم (مقسمة على 2-3 مقدمات مختلفة)`,
    `• قاعدة الوقف (Kill Rule): لو إعلان صرف ${killRuleSpend.toLocaleString("en-US")} ج.م ومجابش بيعة أو 6+ رسايل جادة -> اقفله فوراً وبدّل أول 3 ثواني`,
    "• أفضل توقيت تشغيل في مصر: 7:00 مساءً إلى 12:30 منتصف الليل (الخميس والجمعة أعلى ذروة تسوّق في مصر).",
  ].join("\n");
}
