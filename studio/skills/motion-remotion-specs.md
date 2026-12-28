# Skill: Motion Design & Remotion Specs (V3)

## لغة الحركة حسب هوية البراند
- Ace Gear (رياضي حماسي): `spring({ damping: 14, stiffness: 130 })` + انتقالات `slide` و`wipe` سريعة (`@remotion/transitions`) + عدّاد أرقام متحرك + شطب حركي للسعر القديم.
- A&M Elixir (فاخر هادي): `Easing.bezier(0.22, 1, 0.36, 1)` بطيء وناعم + تلاشي ضوئي دافئ + نصوص مينيمال.

## قواعد التكوين البصري (Composition & Safe Zones)
- ملء الشاشة (Full-Bleed 9:16): ممنوع الفراغات السوداء الميتة.
- مناطق الأمان (Reels / TikTok Safe Zones لـ 1080x1920):
  - أعلى الشاشة: اترك `180px` خالية من النصوص المهمة.
  - أسفل الشاشة: اترك `340px` خالية.
  - اليمين: اترك `140px` خالية في الثلث السفلي.
- كابشن Karaoke عربي سليم (RTL):
  - استخرج توقيت الكلمات بـ `Groq Whisper` (`verbose_json`, `timestamp_granularities=["word"]`) ثم طابق النص بـ `subtitle_text`.
  - اعرض 3-5 كلمات في السطر، لوّن الكلمة المنطوقة حالياً بلون البراند الأساسي مع Scale خفيف (`1.08`)، واتجاه `direction: "rtl"` حقيقي.