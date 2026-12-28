import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const FPS = 30;
const REPO_ROOT = path.resolve(process.cwd(), "../..");
const PROJECT_REL = (process.env.STUDIO_PROJECT_DIR || "studio/benchmarks/golden-01-cinematic").trim();
const PROJECT_DIR = path.resolve(REPO_ROOT, PROJECT_REL);
const VOICE_NAME = (process.env.STUDIO_VOICE || "Orus").trim();

// قراءة .env محلياً لو السكريبت شغال على جهازك
function loadEnvIfExists(envPath) {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}
loadEnvIfExists(path.join(REPO_ROOT, ".env"));

const GEMINI_KEY = (process.env.GEMINI_API_KEY || "").trim();
const GROQ_KEY = (process.env.GROQ_API_KEY || "").trim();

const publicDir = path.resolve(process.cwd(), "public");
const outDir = path.resolve(process.cwd(), "out");
const workDir = path.join(outDir, "work");
const cacheDir = path.join(workDir, "tts-cache");
const kitDir = path.join(outDir, "capcut-kit");

for (const d of [publicDir, outDir, workDir, cacheDir, kitDir]) {
  fs.mkdirSync(d, { recursive: true });
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function getLatestScriptPath(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^script\.v\d+\.json$/i.test(f))
    .sort((a, b) => {
      const na = Number(a.match(/v(\d+)/i)?.[1] || 0);
      const nb = Number(b.match(/v(\d+)/i)?.[1] || 0);
      return nb - na;
    });
  if (files.length === 0) throw new Error(`No script.vX.json found in ${dir}`);
  return path.join(dir, files[0]);
}

function pcmToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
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

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function discoverGeminiTtsModel() {
  if (!GEMINI_KEY) {
    throw new Error("GEMINI_API_KEY is missing! Add it to GitHub Repo Secrets -> Actions -> GEMINI_API_KEY.");
  }
  const defaults = ["gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"];
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${GEMINI_KEY}`);
    if (res.ok) {
      const data = await res.json();
      const found = (data.models || [])
        .map((m) => String(m.name || "").replace(/^models\//, ""))
        .filter((m) => /tts/i.test(m));
      if (found.length > 0) return [...new Set([...found, ...defaults])];
    }
  } catch {
    // fallback to defaults
  }
  return defaults;
}

async function synthesizeGeminiBeat(text, voice, direction, models) {
  const hash = crypto
    .createHash("sha1")
    .update(`${voice}|${direction}|${text}`)
    .digest("hex")
    .slice(0, 14);
  const cachedWav = path.join(cacheDir, `tts_${hash}.wav`);
  if (fs.existsSync(cachedWav) && fs.statSync(cachedWav).size > 2000) {
    console.log(`   ♻️  Smart Cache hit: ${path.basename(cachedWav)}`);
    return cachedWav;
  }

  const promptText = `Read this Egyptian Arabic commercial line naturally in an authentic Cairo Egyptian accent (${direction}). Do not add, translate, or explain any words:\n\n${text}`;

  for (const model of models.slice(0, 3)) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
              },
            },
          }),
          signal: AbortSignal.timeout(45000),
        });

        if (res.status === 429 || res.status >= 500) {
          console.warn(`   ⏳ Gemini ${model} HTTP ${res.status} (retry ${attempt})...`);
          await sleep(3000 * attempt);
          continue;
        }
        if (!res.ok) break;

        const data = await res.json();
        const parts = data.candidates?.[0]?.content?.parts || [];
        const audioPart = parts.find((p) => p.inlineData?.data);
        if (!audioPart) continue;

        const mime = String(audioPart.inlineData.mimeType || "audio/L16;codec=pcm;rate=24000");
        const rawBuf = Buffer.from(audioPart.inlineData.data, "base64");
        let finalBuf = rawBuf;
        if (/pcm|l16/i.test(mime)) {
          const rateMatch = mime.match(/rate=(\d+)/i);
          const rate = rateMatch ? Number(rateMatch[1]) : 24000;
          finalBuf = pcmToWav(rawBuf, rate, 1, 16);
        }
        fs.writeFileSync(cachedWav, finalBuf);
        console.log(`   ✅ Gemini TTS (${model} / ${voice}) -> ${Math.round(finalBuf.length / 1024)} KB`);
        await sleep(1200);
        return cachedWav;
      } catch (err) {
        console.warn(`   ⚠️ Gemini TTS attempt ${attempt} failed:`, err instanceof Error ? err.message : String(err));
        await sleep(2000);
      }
    }
  }
  throw new Error(`Gemini TTS failed for text: ${text.slice(0, 50)}`);
}

async function getWhisperWordTimestamps(wavPath) {
  if (!GROQ_KEY) return null;
  try {
    const buf = fs.readFileSync(wavPath);
    const form = new FormData();
    form.append("file", new Blob([buf], { type: "audio/wav" }), path.basename(wavPath));
    form.append("model", "whisper-large-v3");
    form.append("language", "ar");
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${GROQ_KEY}` },
      body: form,
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data.words) && data.words.length > 0) {
      return data.words.map((w) => ({
        start: Number(w.start) || 0,
        end: Number(w.end) || 0,
      }));
    }
  } catch {
    // fallback to clean even distribution
  }
  return null;
}

function alignApprovedWords(subtitleText, emphasisWords, whisperWords, speechDurSec, totalSceneFrames) {
  const words = String(subtitleText || "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return [];

  const empNorm = (emphasisWords || []).map((e) => String(e).trim()).filter(Boolean);
  const checkEmphasis = (word) => empNorm.some((phrase) => phrase.includes(word) || word.includes(phrase));

  const n = words.length;
  const result = [];

  if (whisperWords && whisperWords.length >= 2) {
    const m = whisperWords.length;
    for (let i = 0; i < n; i++) {
      const mappedIdx = Math.min(m - 1, Math.floor((i * m) / n));
      const nextIdx = Math.min(m - 1, Math.floor(((i + 1) * m) / n));
      const startSec = whisperWords[mappedIdx].start;
      const endSec = Math.max(startSec + 0.12, whisperWords[nextIdx].end || startSec + 0.25);
      const startFrame = Math.min(totalSceneFrames - 2, Math.max(0, Math.round(startSec * FPS)));
      const endFrame = Math.min(totalSceneFrames, Math.max(startFrame + 3, Math.round(endSec * FPS)));
      result.push({ word: words[i], startFrame, endFrame, isEmphasis: checkEmphasis(words[i]) });
    }
    return result;
  }

  const usableFrames = Math.max(15, Math.round(speechDurSec * FPS));
  const step = usableFrames / n;
  for (let i = 0; i < n; i++) {
    const startFrame = Math.round(i * step);
    const endFrame = Math.max(startFrame + 3, Math.round((i + 1) * step));
    result.push({ word: words[i], startFrame, endFrame, isEmphasis: checkEmphasis(words[i]) });
  }
  return result;
}

function generateCinematicBedWav(outPath, totalSec, transitionTimesSec) {
  const sampleRate = 44100;
  const totalSamples = Math.ceil(totalSec * sampleRate);
  const pcm = Buffer.alloc(totalSamples * 2);
  const bpm = 108;
  const beatDur = 60 / bpm;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = t % beatDur;
    const barPos = t % (beatDur * 4);

    // Sub-bass cinematic pulse + warm dark pad
    const kickEnv = Math.exp(-beatPos * 14);
    const kick = Math.sin(2 * Math.PI * (48 + 42 * Math.exp(-beatPos * 24)) * beatPos) * kickEnv * 0.36;

    const root = barPos < beatDur * 2 ? 73.42 : 82.41; // D2 -> E2 (dark dramatic sport vibe)
    const pad =
      (Math.sin(2 * Math.PI * root * t) * 0.22 +
        Math.sin(2 * Math.PI * root * 1.5 * t) * 0.1 +
        Math.sin(2 * Math.PI * root * 2 * t) * 0.06) *
      (0.7 + 0.3 * Math.sin(2 * Math.PI * (t / (beatDur * 2))));

    const noise = ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 2 - 1;
    let sfx = 0;
    for (const tr of transitionTimesSec) {
      const dt = t - tr;
      if (dt > -0.22 && dt < 0.16) {
        const env = Math.cos(((dt + 0.03) / 0.22) * (Math.PI / 2));
        sfx += noise * Math.max(0, env) * 0.3 + Math.sin(2 * Math.PI * 58 * (dt + 0.22)) * Math.max(0, env) * 0.25;
      }
    }

    const fadeIn = Math.min(1, t / 0.45);
    const fadeOut = Math.min(1, Math.max(0, (totalSec - t) / 1.0));
    const sample = Math.max(-0.95, Math.min(0.95, (kick + pad + sfx) * fadeIn * fadeOut));
    pcm.writeInt16LE(Math.round(sample * 32767), i * 2);
  }

  fs.writeFileSync(outPath, pcmToWav(pcm, sampleRate, 1, 16));
}

async function resolveSceneMedia(sceneId, index, manifest, qcWarnings) {
  const assets = manifest.assets || [];
  const exact = assets.find((a) => a.scene_id === sceneId);
  const heroFallback = assets.find((a) => a.identity_locked && a.fallback_url);
  const chosen = exact || heroFallback;

  if (!chosen) {
    qcWarnings.push(`Scene ${sceneId}: no asset found in assets-manifest.json`);
    return { mediaFile: "", mediaType: "none", identityLocked: false };
  }

  // 1) فحص وجود الملف المحلي جوه مجلد المشروع أولاً (صورة أو فيديو خام)
  const localAbs = chosen.path ? path.join(PROJECT_DIR, chosen.path) : "";
  if (localAbs && fs.existsSync(localAbs)) {
    const ext = path.extname(localAbs).toLowerCase();
    if ([".mp4", ".mov", ".webm"].includes(ext)) {
      const outName = `v3_scene_${index}.mp4`;
      const outPath = path.join(publicDir, outName);
      const args = ["-y"];
      if (Number.isFinite(chosen.trim_start_sec)) args.push("-ss", String(chosen.trim_start_sec));
      args.push("-i", localAbs);
      if (Number.isFinite(chosen.trim_end_sec) && Number.isFinite(chosen.trim_start_sec)) {
        const dur = Math.max(0.5, chosen.trim_end_sec - chosen.trim_start_sec);
        args.push("-t", String(dur));
      }
      const speed = Number(chosen.speed) > 0 ? Number(chosen.speed) : 1.0;
      const ptsFilter = speed !== 1.0 ? `setpts=${(1 / speed).toFixed(3)}*PTS,` : "";
      args.push(
        "-vf",
        `${ptsFilter}scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=${FPS}`,
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-pix_fmt",
        "yuv420p",
        outPath
      );
      execFileSync("ffmpeg", args, { stdio: "ignore" });
      return { mediaFile: outName, mediaType: "video", identityLocked: Boolean(chosen.identity_locked) };
    } else {
      const outName = `v3_scene_${index}${ext || ".png"}`;
      fs.copyFileSync(localAbs, path.join(publicDir, outName));
      return { mediaFile: outName, mediaType: "image", identityLocked: Boolean(chosen.identity_locked) };
    }
  }

  // 2) لو الملف المحلي لسه مترفعش، استخدم fallback_url الخاص بنفس المنتج (بادل فقط — بدون خلط منتجات)
  const fallbackUrl = chosen.fallback_url || heroFallback?.fallback_url || "";
  if (fallbackUrl) {
    qcWarnings.push(`Scene ${sceneId}: local file (${chosen.path}) not present yet -> used approved product fallback URL`);
    try {
      const res = await fetch(fallbackUrl, { signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        const ext = ct.includes("png") ? ".png" : ct.includes("webp") ? ".webp" : ".jpg";
        const outName = `v3_scene_${index}${ext}`;
        fs.writeFileSync(path.join(publicDir, outName), buf);
        return { mediaFile: outName, mediaType: "image", identityLocked: true };
      }
    } catch {
      qcWarnings.push(`Scene ${sceneId}: failed downloading fallback_url`);
    }
  }

  return { mediaFile: "", mediaType: "none", identityLocked: false };
}

async function main() {
  console.log(`=== AI Creative Studio V3 Pipeline ===`);
  console.log(`Project: ${PROJECT_REL} | Voice: ${VOICE_NAME}`);

  const brief = readJson(path.join(PROJECT_DIR, "brief.json"));
  const scriptPath = getLatestScriptPath(PROJECT_DIR);
  const script = readJson(scriptPath);
  const manifest = readJson(path.join(PROJECT_DIR, "assets-manifest.json"));
  const brandProfile = readJson(path.join(REPO_ROOT, `studio/clients/${brief.client_id}/brand-profile.json`));

  const qcWarnings = [];
  const qcErrors = [];

  // بوابة فحص Product Truth (التأكد إن السعر المذكور في السكريبت يطابق brief.json)
  const truthPrice = String(brief.product_truth?.price_egp || "");
  const truthFormatted = truthPrice ? Number(truthPrice).toLocaleString("en-US") : "";
  const allDisplayAndSubs = script.scenes.map((s) => `${s.display_text} ${s.subtitle_text}`).join(" ");
  if (truthFormatted && !allDisplayAndSubs.includes(truthFormatted) && !allDisplayAndSubs.includes(truthPrice)) {
    qcErrors.push(`Product Truth mismatch: expected price ${truthFormatted} EGP not found in script!`);
  }

  console.log("1) Discovering Gemini TTS model...");
  const ttsModels = await discoverGeminiTtsModel();

  const paddedWavs = [];
  const scenesOut = [];
  const srtLines = [];
  const transitionTimes = [];
  let cursorSec = 0;

  for (let i = 0; i < script.scenes.length; i++) {
    const sc = script.scenes[i];
    console.log(`\n2.${i + 1}) Processing ${sc.scene_id} (${sc.role})...`);

    // فحص طول العنوان على الشاشة (Safe Zone Overflow Check)
    if (String(sc.display_text || "").split(/\s+/).length > 7) {
      qcWarnings.push(`Scene ${sc.scene_id}: display_text has >7 words (might wrap tightly on screen)`);
    }

    // تجهيز الميديا (فيديو مقصوص أو صورة محلية أو Fallback معتمد)
    const media = await resolveSceneMedia(sc.scene_id, i, manifest, qcWarnings);

    // تجهيز الصوت (يدعم beats متعددة بالمشاعر والوقفات أو spoken_text مباشر)
    const beats = Array.isArray(sc.beats) && sc.beats.length > 0
      ? sc.beats
      : [
          {
            spoken_text: sc.spoken_text,
            direction: sc.role === "hook"
              ? "confident engaging Egyptian sports commercial voice, crisp punchy hook"
              : sc.role === "offer_and_cta"
                ? "strong persuasive confident Egyptian commercial closing"
                : "confident warm Cairo Egyptian sports commercial narrator",
            voice: VOICE_NAME,
            gain_db: 0,
            speed: 1.0,
            pause_after_sec: i === script.scenes.length - 1 ? 0.75 : 0.25,
          },
        ];

    const beatWavs = [];
    for (let b = 0; b < beats.length; b++) {
      const beat = beats[b];
      const rawWav = await synthesizeGeminiBeat(
        beat.spoken_text,
        beat.voice || VOICE_NAME,
        beat.direction || "confident natural Cairo Egyptian commercial voice",
        ttsModels
      );
      const processedBeat = path.join(workDir, `scene_${i}_beat_${b}.wav`);
      const filters = [];
      const spd = Number(beat.speed) || 1.0;
      if (spd !== 1.0 && spd >= 0.6 && spd <= 1.5) filters.push(`atempo=${spd.toFixed(2)}`);
      const gain = Number(beat.gain_db) || 0;
      if (gain !== 0) filters.push(`volume=${gain}dB`);
      const pauseSec = Math.max(0.15, Number(beat.pause_after_sec ?? 0.25));
      filters.push(`apad=pad_dur=${pauseSec}`, "loudnorm=I=-16:TP=-1.5:LRA=11");

      execFileSync(
        "ffmpeg",
        ["-y", "-i", rawWav, "-af", filters.join(","), "-ar", "44100", "-ac", "2", processedBeat],
        { stdio: "ignore" }
      );
      beatWavs.push(processedBeat);
    }

    const sceneWav = path.join(workDir, `scene_${i}_final.wav`);
    if (beatWavs.length === 1) {
      fs.copyFileSync(beatWavs[0], sceneWav);
    } else {
      const bList = path.join(workDir, `scene_${i}_beats.txt`);
      fs.writeFileSync(bList, beatWavs.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"), "utf8");
      execFileSync("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", bList, "-c", "copy", sceneWav], { stdio: "ignore" });
    }

    const exactDur = getDurationSec(sceneWav);
    const speechDur = Math.max(1.2, exactDur - (i === script.scenes.length - 1 ? 0.75 : 0.25));
    const durationInFrames = Math.max(45, Math.round(exactDur * FPS));

    // استخراج توقيت الكلمات من Groq Whisper ومطابقته مع subtitle_text المعتمد
    const whisperWords = await getWhisperWordTimestamps(sceneWav);
    console.log(`   📝 Captions timing: ${whisperWords ? `Groq Whisper (${whisperWords.length} words)` : "Proportional fallback"}`);
    const alignedWords = alignApprovedWords(
      sc.subtitle_text,
      sc.emphasis_words,
      whisperWords,
      speechDur,
      durationInFrames
    );

    const startSec = cursorSec;
    if (i > 0) transitionTimes.push(startSec);
    srtLines.push(`${i + 1}\n${formatSrtTime(startSec)} --> ${formatSrtTime(startSec + speechDur)}\n${sc.subtitle_text}\n`);

    scenesOut.push({
      sceneId: sc.scene_id,
      role: sc.role,
      displayText: String(sc.display_text || ""),
      displayMetrics: Array.isArray(sc.display_metrics) ? sc.display_metrics.map(String) : [],
      oldPriceDisplay: String(sc.old_price_display || ""),
      ctaDisplay: String(sc.cta_display || ""),
      subtitleText: String(sc.subtitle_text || ""),
      mediaFile: media.mediaFile,
      mediaType: media.mediaType,
      identityLocked: media.identityLocked,
      durationInFrames,
      words: alignedWords,
    });

    paddedWavs.push(sceneWav);
    cursorSec += durationInFrames / FPS;
  }

  console.log("\n3) Stitching voiceover + mixing subtle cinematic bed & transition SFX...");
  const concatList = path.join(workDir, "v3_concat.txt");
  fs.writeFileSync(concatList, paddedWavs.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"), "utf8");

  const voiceoverMp3 = path.join(kitDir, "voiceover.mp3");
  execFileSync(
    "ffmpeg",
    ["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-c:a", "libmp3lame", "-b:a", "192k", voiceoverMp3],
    { stdio: "ignore" }
  );

  const customMusicPath = path.join(PROJECT_DIR, "media/music.mp3");
  const bgTrackPath = fs.existsSync(customMusicPath) ? customMusicPath : path.join(workDir, "v3_bg_bed.wav");
  if (!fs.existsSync(customMusicPath)) {
    generateCinematicBedWav(bgTrackPath, cursorSec + 0.5, transitionTimes);
  }

  const finalMixMp3 = path.join(publicDir, "v3_mix.mp3");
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
      "[0:a]volume=1.0[v];[1:a]volume=0.14[m];[v][m]amix=inputs=2:duration=first:dropout_transition=2[out]",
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

  // كتابة تقرير الـ QC الحتمي ($0)
  const qcReport = {
    project_id: brief.project_id,
    client_id: brief.client_id,
    voice: VOICE_NAME,
    script_file: path.basename(scriptPath),
    total_duration_sec: Number(cursorSec.toFixed(2)),
    total_frames: scenesOut.reduce((s, x) => s + x.durationInFrames, 0),
    status: qcErrors.length === 0 ? "PASS" : "FAIL",
    errors: qcErrors,
    warnings: qcWarnings,
    checked_at: new Date().toISOString(),
  };

  const propsV3 = {
    projectId: brief.project_id,
    brand: {
      brandName: brandProfile.brand_name,
      brandNameAr: brandProfile.brand_name_ar,
      primaryColor: brandProfile.identity.primary_color,
      secondaryColor: brandProfile.identity.secondary_color,
      surfaceColor: brandProfile.identity.surface_color,
      textColor: brandProfile.identity.text_color,
      dangerColor: brandProfile.identity.danger_color || "#FF4D5E",
      fontAr: brandProfile.identity.font_ar || "Cairo",
      pacing: brief.benchmark_type?.includes("luxury") ? "luxury" : "cinematic",
    },
    audioFile: "v3_mix.mp3",
    totalDurationInFrames: qcReport.total_frames,
    scenes: scenesOut,
  };

  fs.writeFileSync(path.join(outDir, "qc-report.json"), JSON.stringify(qcReport, null, 2), "utf8");
  fs.writeFileSync(path.join(outDir, "props-v3.json"), JSON.stringify(propsV3, null, 2), "utf8");
  fs.writeFileSync(path.join(kitDir, "captions.srt"), srtLines.join("\n"), "utf8");
  fs.writeFileSync(path.join(kitDir, "script-used.json"), JSON.stringify(script, null, 2), "utf8");

  console.log("\n=== QC Gate Report ($0 Deterministic Check) ===");
  console.log(JSON.stringify(qcReport, null, 2));
  if (qcErrors.length > 0) {
    throw new Error(`QC Gate FAILED: ${qcErrors.join(" | ")}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});