import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const FPS = 30;
const TITLE = (process.env.REEL_TITLE || "مضرب بادل بابولات Technical Viper 2026").trim();
const SPECS_RAW = (process.env.REEL_SPECS || "كربون 12K | وزن 365 جم | شكل ماسي للباور | أصلي ومفحوص 100%").trim();
const PRICE = (process.env.REEL_PRICE || "11,500").trim();
const OLD_PRICE = (process.env.REEL_OLD_PRICE || "12,900").trim();
const ACCENT = (process.env.REEL_ACCENT || "#00B8FF").trim();
const VOICE = (process.env.REEL_VOICE || "ar-EG-ShakirNeural").trim();
const MUSIC_URL = (process.env.REEL_MUSIC_URL || "").trim();
const IMAGES_RAW = (
  process.env.REEL_IMAGES ||
  "https://ace-gear-store-3vk1.vercel.app/images/cards/padel-card.webp,https://ace-gear-store-3vk1.vercel.app/images/cards/tennis-card.webp,https://ace-gear-store-3vk1.vercel.app/images/cards/shoes-card.webp"
).trim();

const GROQ_KEY = (process.env.GROQ_API_KEY || "").trim();
const NVIDIA_KEY = (process.env.NVIDIA_API_KEY || "").trim();

const publicDir = path.resolve(process.cwd(), "public");
const outDir = path.resolve(process.cwd(), "out");
const kitDir = path.join(outDir, "capcut-kit");
const workDir = path.join(outDir, "work");

for (const d of [publicDir, outDir, kitDir, workDir]) {
  fs.mkdirSync(d, { recursive: true });
}

const specsList = SPECS_RAW.split(/[|،,]+/)
  .map((s) => s.trim())
  .filter(Boolean)
  .slice(0, 4);

function defaultScript() {
  const specsSpeech = specsList.slice(0, 3).join("، و");
  return [
    {
      type: "hook",
      headline: "بتضرب سماش والكرة مش بتخلص؟",
      caption: "الفرق كله في المضرب اللي في إيدك!",
      voiceText: `لو بتلعب بادل وحاسس إن ضرباتك محتاجة باور أعلى، شوف ${TITLE}.`,
      bullets: ["أداء احترافي في الملعب", "أصلي 100%"],
    },
    {
      type: "specs",
      headline: TITLE,
      caption: specsList.slice(0, 2).join(" • "),
      voiceText: `جاي بمواصفات تقيلة بجد: ${specsSpeech || "خامات كربون أصلية وثبات عالي في الضربات"}.`,
      bullets: specsList.length > 0 ? specsList : ["كربون أصلي", "توازن مثالي", "ثبات عالي"],
    },
    {
      type: "trust",
      headline: "أصلي ومفحوص قبل الشحن",
      caption: "شحن مجاني فوق 6,000 ج.م • دفع InstaPay أو عند الاستلام",
      voiceText: "كل قطعة في إيس جير بتتفحص قطعة قطعة قبل الشحن، وتقدر تدفع إنستاباي أو عند الاستلام.",
      bullets: ["فحص فني كامل", "شحن سريع لكل مصر", "InstaPay أو COD"],
    },
    {
      type: "cta",
      headline: `${PRICE} ج.م`,
      caption: OLD_PRICE ? `بدل ${OLD_PRICE} ج.م — الكمية محدودة!` : "الكمية محدودة — اطلب الآن!",
      voiceText: OLD_PRICE
        ? `سعره دلوقتي ${PRICE} جنيه بدل ${OLD_PRICE} جنيه. اطلبه دلوقتي من إيس جير ستور قبل ما يخلص!`
        : `سعره ${PRICE} جنيه. اطلبه دلوقتي من إيس جير ستور والكمية محدودة!`,
      bullets: ["اطلب الآن من Ace Gear Store"],
    },
  ];
}

async function generateAiScript() {
  const prompt = `أنت مخرج ريلز إعلانية شاطر في مصر لمتجر Ace Gear Store.
اصنع سكريبت ريلز إعلاني من 4 مشاهد بالظبط بالعامية المصرية الرياضية القوية (إجمالي 18-22 ثانية) للمنتج التالي:
- المنتج: ${TITLE}
- المواصفات: ${SPECS_RAW}
- السعر الحالي: ${PRICE} ج.م
- السعر قبل الخصم: ${OLD_PRICE || "لا يوجد"}

ارجع JSON Object فقط بهذا الشكل الدقيق (ممنوع استخدام علامات تنصيص مزدوجة داخل النصوص):
{
  "scenes": [
    {"type":"hook","headline":"عنوان قصير 4-6 كلمات","caption":"سطر قصير يظهر تحت","voiceText":"جملة منطوقة بالمصري 10-14 كلمة","bullets":["ميزة 1","ميزة 2"]},
    {"type":"specs","headline":"اسم المنتج","caption":"ملخص المواصفات","voiceText":"جملة تشرح أهم 3 مواصفات بالمصري 14-18 كلمة","bullets":["مواصفة 1","مواصفة 2","مواصفة 3"]},
    {"type":"trust","headline":"أصلي ومفحوص 100%","caption":"شحن لكل مصر • InstaPay أو COD","voiceText":"جملة طمأنة عن الأصلي والفحص والشحن بالمصري 12-16 كلمة","bullets":["أصلي ومفحوص","شحن سريع","InstaPay أو عند الاستلام"]},
    {"type":"cta","headline":"${PRICE} ج.م","caption":"عرض لفترة محدودة","voiceText":"جملة إعلان السعر ودعوة للطلب من إيس جير ستور 10-14 كلمة","bullets":["اطلب الآن من Ace Gear Store"]}
  ]
}`;

  const endpoints = [];
  if (GROQ_KEY) {
    endpoints.push({ url: "https://api.groq.com/openai/v1/chat/completions", key: GROQ_KEY, model: "qwen/qwen3.8-27b", jsonMode: true });
    endpoints.push({ url: "https://api.groq.com/openai/v1/chat/completions", key: GROQ_KEY, model: "openai/gpt-oss-120b", jsonMode: true });
  }
  if (NVIDIA_KEY) {
    endpoints.push({ url: "https://integrate.api.nvidia.com/v1/chat/completions", key: NVIDIA_KEY, model: "nvidia/nemotron-3.5-super-vl-120b-a12b", jsonMode: false });
  }

  for (const ep of endpoints) {
    try {
      const body = {
        model: ep.model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.4,
        max_tokens: 1500,
      };
      if (ep.jsonMode) body.response_format = { type: "json_object" };

      const res = await fetch(ep.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ep.key}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(22000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const raw = String(data.choices?.[0]?.message?.content || "")
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/```json|```/gi, "")
        .trim();

      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      if (start === -1 || end === -1) continue;
      const parsed = JSON.parse(raw.slice(start, end + 1));
      const scenes = Array.isArray(parsed.scenes) ? parsed.scenes : Array.isArray(parsed) ? parsed : null;

      if (scenes && scenes.length === 4 && scenes.every((s) => s.voiceText && s.headline)) {
        console.log(`AI Script generated via ${ep.model}`);
        return scenes;
      }
    } catch (err) {
      console.warn(`Script gen fallback (${ep.model}):`, err instanceof Error ? err.message : String(err));
    }
  }

  console.log("Using reliable built-in Egyptian Arabic 4-scene template.");
  return defaultScript();
}

function getDurationSec(filePath) {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath],
    { encoding: "utf8" }
  ).trim();
  const n = Number(out);
  return Number.isFinite(n) && n > 0 ? n : 3.5;
}

function formatSrtTime(sec) {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(msTotal / 3600000);
  const m = Math.floor((msTotal % 3600000) / 60000);
  const s = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

async function synthesizeSceneVoice(sceneIdx, text, preferredVoice, edgeTtsBin, pythonBin) {
  const cleanText = String(text).replace(/["'`\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  const rawMp3 = path.join(workDir, `scene_${sceneIdx}.mp3`);
  const rawWav = path.join(workDir, `scene_${sceneIdx}_groq.wav`);

  // الطبقة 1: Edge TTS (صوت مصري عصبي — مع محاولة بديلة لو الصوت الأول رفض)
  const edgeVoices = [
    preferredVoice,
    preferredVoice === "ar-EG-ShakirNeural" ? "ar-EG-SalmaNeural" : "ar-EG-ShakirNeural",
  ];
  for (const v of edgeVoices) {
    try {
      execFileSync(
        edgeTtsBin,
        ["--voice", v, "--rate=+6%", "--text", cleanText, "--write-media", rawMp3],
        { stdio: "pipe", timeout: 15000 }
      );
      if (fs.existsSync(rawMp3) && fs.statSync(rawMp3).size > 1500) {
        return { filePath: rawMp3, engine: `edge-tts (${v})`, speedUp: false };
      }
    } catch {
      // المتابعة للطبقة التالية بدون إيقاف الرندر
    }
  }

  // الطبقة 2: Groq Orpheus Arabic (صوت عصبي عالي الجودة عبر GROQ_API_KEY)
  if (GROQ_KEY) {
    try {
      const orpheusVoice = preferredVoice.toLowerCase().includes("salma") ? "noura" : "fahad";
      const res = await fetch("https://api.groq.com/openai/v1/audio/speech", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${GROQ_KEY}`,
        },
        body: JSON.stringify({
          model: "canopylabs/orpheus-arabic-saudi",
          input: cleanText,
          voice: orpheusVoice,
          response_format: "wav",
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 2000) {
          fs.writeFileSync(rawWav, buf);
          return { filePath: rawWav, engine: `groq-orpheus (${orpheusVoice})`, speedUp: false };
        }
      }
    } catch {
      // المتابعة للطبقة التالية
    }
  }

  // الطبقة 3: Google gTTS (مستقر 100% على سيرفرات GitHub Actions بدون حظر WebSocket)
  try {
    execFileSync(
      pythonBin,
      [
        "-c",
        "import os; from gtts import gTTS; gTTS(text=os.environ['TTS_TEXT'], lang='ar', tld='com').save(os.environ['TTS_OUT'])",
      ],
      {
        env: { ...process.env, TTS_TEXT: cleanText, TTS_OUT: rawMp3 },
        stdio: "pipe",
        timeout: 20000,
      }
    );
    if (fs.existsSync(rawMp3) && fs.statSync(rawMp3).size > 1500) {
      return { filePath: rawMp3, engine: "gTTS (ar)", speedUp: true };
    }
  } catch (err) {
    console.warn(`gTTS failed for scene ${sceneIdx}:`, err instanceof Error ? err.message : String(err));
  }

  // الطبقة 4 (طوارئ أخيرة): مسار صامت محسوب بطول النص عشان الفيديو يطلع وميقعش أبداً
  const estSec = Math.max(3.2, Math.min(6.5, cleanText.split(/\s+/).length * 0.38));
  execFileSync(
    "ffmpeg",
    ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", estSec.toFixed(2), "-q:a", "9", rawMp3],
    { stdio: "ignore" }
  );
  return { filePath: rawMp3, engine: "silence-fallback", speedUp: false };
}

function generateSportyBeatWav(outPath, totalSec, transitionTimesSec) {
  const sampleRate = 44100;
  const totalSamples = Math.ceil(totalSec * sampleRate);
  const pcm = Buffer.alloc(totalSamples * 2);
  const bpm = 116;
  const beatDur = 60 / bpm;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = t % beatDur;
    const barPos = t % (beatDur * 4);

    const kickEnv = Math.exp(-beatPos * 18);
    const kickFreq = 52 + 78 * Math.exp(-beatPos * 28);
    const kick = Math.sin(2 * Math.PI * kickFreq * beatPos) * kickEnv * 0.42;

    const chordRoot = barPos < beatDur * 2 ? 110 : 130.81;
    const pad =
      (Math.sin(2 * Math.PI * chordRoot * t) * 0.14 +
        Math.sin(2 * Math.PI * chordRoot * 1.5 * t) * 0.08 +
        Math.sin(2 * Math.PI * chordRoot * 2 * t) * 0.05) *
      (0.75 + 0.25 * Math.sin(2 * Math.PI * (t / (beatDur * 2))));

    const halfPos = (t + beatDur / 2) % beatDur;
    const hatEnv = Math.exp(-halfPos * 55);
    const noise = ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 2 - 1;
    const hat = noise * hatEnv * 0.06;

    let whoosh = 0;
    for (const tr of transitionTimesSec) {
      const dt = t - tr;
      if (dt > -0.18 && dt < 0.18) {
        const wEnv = Math.cos((dt / 0.18) * (Math.PI / 2));
        whoosh += noise * wEnv * wEnv * 0.28;
      }
    }

    const fadeIn = Math.min(1, t / 0.5);
    const fadeOut = Math.min(1, Math.max(0, (totalSec - t) / 1.1));
    const sample = Math.max(-0.95, Math.min(0.95, (kick + pad + hat + whoosh) * fadeIn * fadeOut));
    pcm.writeInt16LE(Math.round(sample * 32767), i * 2);
  }

  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);

  fs.writeFileSync(outPath, Buffer.concat([header, pcm]));
}

async function downloadImagesLocally(rawList) {
  const urls = rawList
    .split(/[,\n]+/)
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//i.test(u));

  const localFiles = [];
  for (let i = 0; i < urls.length && i < 4; i++) {
    try {
      const res = await fetch(urls[i], { signal: AbortSignal.timeout(12000) });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) continue;
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      const ext = ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : "jpg";
      const fileName = `product_${i}.${ext}`;
      fs.writeFileSync(path.join(publicDir, fileName), buf);
      localFiles.push(fileName);
    } catch {
      // skip broken URL
    }
  }
  return localFiles;
}

async function main() {
  console.log("1) Generating 4-scene Egyptian Arabic Reel script...");
  const scenes = await generateAiScript();

  console.log("2) Downloading product images locally for flicker-free render...");
  const localImages = await downloadImagesLocally(IMAGES_RAW);
  console.log(`Downloaded ${localImages.length} image(s):`, localImages);

  const edgeTtsBin = fs.existsSync(path.resolve(".venv/bin/edge-tts"))
    ? path.resolve(".venv/bin/edge-tts")
    : "edge-tts";
  const pythonBin = fs.existsSync(path.resolve(".venv/bin/python"))
    ? path.resolve(".venv/bin/python")
    : "python3";

  console.log(`3) Synthesizing Arabic voiceover (Edge TTS -> Groq Orpheus -> gTTS)...`);
  const paddedWavPaths = [];
  const scenePlan = [];
  const srtLines = [];
  const transitionTimes = [];
  let cursorSec = 0;

  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i];
    const paddedWav = path.join(workDir, `scene_${i}.wav`);

    const synth = await synthesizeSceneVoice(i, sc.voiceText, VOICE, edgeTtsBin, pythonBin);
    console.log(`   Scene ${i + 1} voice OK via: ${synth.engine}`);

    const padSec = i === scenes.length - 1 ? 0.85 : 0.35;
    const speedFilter = synth.speedUp ? "atempo=1.12," : "";

    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-i",
        synth.filePath,
        "-af",
        `${speedFilter}apad=pad_dur=${padSec},loudnorm=I=-16:TP=-1.5:LRA=11`,
        "-ar",
        "44100",
        "-ac",
        "2",
        paddedWav,
      ],
      { stdio: "ignore" }
    );

    const exactDur = getDurationSec(paddedWav);
    const speechDur = Math.max(1.5, exactDur - padSec);
    const durationInFrames = Math.max(45, Math.round(exactDur * FPS));
    const startSec = cursorSec;
    if (i > 0) transitionTimes.push(startSec);

    srtLines.push(
      `${i + 1}\n${formatSrtTime(startSec)} --> ${formatSrtTime(startSec + speechDur)}\n${sc.voiceText}\n`
    );

    scenePlan.push({
      type: sc.type,
      headline: String(sc.headline || TITLE),
      caption: String(sc.caption || ""),
      voiceText: String(sc.voiceText || ""),
      bullets: Array.isArray(sc.bullets) ? sc.bullets.map(String).slice(0, 4) : [],
      imageFile: localImages.length > 0 ? localImages[i % localImages.length] : "",
      durationInFrames,
    });

    paddedWavPaths.push(paddedWav);
    cursorSec += durationInFrames / FPS;
  }

  console.log("4) Stitching voiceover + mixing subtle background beat & whooshes...");
  const concatList = path.join(workDir, "concat.txt");
  fs.writeFileSync(
    concatList,
    paddedWavPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"),
    "utf8"
  );

  const voiceoverMp3 = path.join(kitDir, "voiceover.mp3");
  execFileSync(
    "ffmpeg",
    ["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-c:a", "libmp3lame", "-b:a", "192k", voiceoverMp3],
    { stdio: "ignore" }
  );

  let bgTrackPath = path.join(workDir, "bg_beat.wav");
  if (MUSIC_URL && /^https?:\/\//i.test(MUSIC_URL)) {
    try {
      const mRes = await fetch(MUSIC_URL, { signal: AbortSignal.timeout(15000) });
      if (mRes.ok) {
        const customBg = path.join(workDir, "custom_music.mp3");
        fs.writeFileSync(customBg, Buffer.from(await mRes.arrayBuffer()));
        bgTrackPath = customBg;
      } else {
        generateSportyBeatWav(bgTrackPath, cursorSec + 0.5, transitionTimes);
      }
    } catch {
      generateSportyBeatWav(bgTrackPath, cursorSec + 0.5, transitionTimes);
    }
  } else {
    generateSportyBeatWav(bgTrackPath, cursorSec + 0.5, transitionTimes);
  }

  const finalMixMp3 = path.join(publicDir, "mix.mp3");
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      voiceoverMp3,
      "-stream_loop",
      "-1",
      "-i",
      bgTrackPath,
      "-filter_complex",
      "[0:a]volume=1.0[v];[1:a]volume=0.18[m];[v][m]amix=inputs=2:duration=first:dropout_transition=2[out]",
      "-map",
      "[out]",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "192k",
      finalMixMp3,
    ],
    { stdio: "ignore" }
  );

  const totalDurationInFrames = scenePlan.reduce((sum, s) => sum + s.durationInFrames, 0);

  const props = {
    title: TITLE,
    priceEgp: PRICE,
    oldPriceEgp: OLD_PRICE,
    accentColor: ACCENT,
    badge: "أصلي ومفحوص 100%",
    audioFile: "mix.mp3",
    totalDurationInFrames,
    scenes: scenePlan,
  };

  fs.writeFileSync(path.join(outDir, "props.json"), JSON.stringify(props, null, 2), "utf8");
  fs.writeFileSync(path.join(kitDir, "script.json"), JSON.stringify(scenePlan, null, 2), "utf8");
  fs.writeFileSync(path.join(kitDir, "captions.srt"), srtLines.join("\n"), "utf8");

  console.log(`Prepared Reel V2: ${scenePlan.length} scenes | ${cursorSec.toFixed(1)}s (${totalDurationInFrames} frames)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});