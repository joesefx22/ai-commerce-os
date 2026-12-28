# Skill: Quality Control & Scorecard Gate (V3)

## الطبقة 1: فحوصات الكود الحتمية ($0 — قبل أي رندر 1080p)
1. Product Truth: السعر والخصم والمواصفات تطابق `brief.json` و`v_ops_catalog_rich`.
2. Asset Lock & Rights: كل Asset حالته `approved: true` وملفه موجود، وأي منتج حقيقي يحمل `identity_locked: true`.
3. Audio Integrity: لا صمت غير مقصود أطول من `1.5s` ولا Clipping (`peak < -1.0 dBTP`).
4. Safe Zone & Text Overflow: العنوان <= 6 كلمات، والكابشن لا يخرج عن الهوامش.
5. Video Integrity: الأبعاد `1080x1920`، `30fps`، وتطابق مدة الفيديو مع الصوت.

## الطبقة 2: المراجعة البشرية ومعيار الـ 50 درجة (`scorecard.json`)
- أخرج أولاً Low-Res Preview (`540x960`) للمراجعة السريعة.
- قيّم العينة على 5 معايير (10 درجات لكل معيار — حد النجاح 40/50):
  1. الهوك ووقف السكرول (أول 3 ثواني).
  2. الصوت والنطق المصري وتوازن الموسيقى.
  3. دقة المنتج والـ Identity Lock.
  4. الإخراج والحركة والكابشن والانتقالات.
  5. وضوح الرسالة والـ CTA.
- سجّل الدروس في `lessons-learned.json` لتحسين الفيديو التالي.