# Skill: Egyptian Voice Directing & Audio Hygiene (V3)

## المحرك المعتمد
- الأولوية 1 (AI مجاني ومثبت): `Gemini TTS` — صوت `Orus` (أعمق وأهدى للسينمائي والفاخر) وصوت `Puck` (أنشط وأسرع للديناميكي والعروض).
- الأولوية 2 (لـ UGC والمقارنات): تسجيل بشري بصوتك + تنظيف استوديو آلي بـ FFmpeg.

## التحكم في المشاعر والوقفات (Per-Beat Direction)
قسّم المشهد إلى `beats` مستقلة؛ كل Beat يأخذ:
- `direction`: وصف تمثيلي قصير بالإنجليزية يسبق النص:
  - حماس: `high-energy confident Egyptian sports coach, punchy pace`
  - خوف/تحذير: `tense worried low whisper warning a friend, slower pace`
  - صديق أمين (UGC): `warm conversational Cairo Egyptian friend, natural pauses`
  - فخامة هادئة: `calm deep luxury commercial voice, slow deliberate pacing`
- `pause_after_sec`: وقفة رقمية دقيقة بالثانية يحقنها FFmpeg (0.3s تنفس عادي، 0.8-1.2s قبل الصدمة أو كشف السعر).
- `gain_db`: تحكم رقمي في علو الصوت (`-2` للهمس، `+2` للذروة والـ CTA).
- التشكيل الانتقائي فقط: شكّل الكلمة الملتبسة بس (`مِضْرَب`، `تِخْلَصْ`، `بْيِدِّيْك`)، ولا تشكّل الجملة كلها.
- Smart Retry: لو Beat واحد نطقه مش مظبوط، أعد توليد الـ Beat ده لوحده فقط.

## فلتر تنظيف الصوت البشري (FFmpeg Studio Chain)

    ffmpeg -y -i raw.m4a -af "highpass=f=80,afftdn=nf=-25,acompressor=threshold=-18dB:ratio=3:attack=5:release=60,equalizer=f=3000:width_type=h:width=1000:g=2,loudnorm=I=-16:TP=-1.5:LRA=11" -ar 44100 -ac 2 voice_clean.wav