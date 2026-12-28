import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// 1) قراءة .env المحلي بدون مكتبات خارجية
function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDotEnv(path.resolve(process.cwd(), ".env"));

const GEMINI_KEY = (process.env.GEMINI_API_KEY || "").trim();
const GROQ_KEY = (process.env.GROQ_API_KEY || "").trim();

const scriptPath = path.resolve(process.cwd(), "studio/benchmarks/golden-01-cinematic/script.v1.json");
const outDir = path.resolve(process.cwd(), "studio/benchmarks/golden-01-cinematic/audio-tests");
fs.mkdirSync(outDir, { recursive: true });

const script = JSON.parse(fs.readFileSync(scriptPath, "utf8"));
const fullSpokenText = script.scenes.map((s) => s.spoken_text).join(" ");

console.log("=== Voice Bake-off (Golden Sample #1 — Egyptian Arabic) ===");
console.log("Spoken text (normalized via pronunciation dictionary):\n" + fullSpokenText + "\n");

// دالة تغليف Raw PCM 16-bit LE في ملف WAV صالح للتشغيل المباشر على Windows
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

// A) اختبار Gemini TTS عبر مفتاح Google AI Studio بتاعك (باكتشاف تلقائي للموديلات المتاحة)
async function testGeminiTts() {
  if (!GEMINI_KEY) {
    console.log("⏭️  [1/3 Gemini TTS] Skipped: GEMINI_API_KEY not found in .env");
    return;
  }

  let candidateModels = [];
  try {
    const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${GEMINI_KEY}`);
    if (listRes.ok) {
      const data = await listRes.json();
      const models = (data.models || []).map((m) => String(m.name || "").replace(/^models\//, ""));
      candidateModels = models.filter((m) => /tts|audio/i.test(m));
    }
  } catch {
    // ignore discovery error
  }

  for (const fallback of ["gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"]) {
    if (!candidateModels.includes(fallback)) candidateModels.push(fallback);
  }

  console.log(`🔎 [1/3 Gemini TTS] Testing models: ${candidateModels.slice(0, 4).join(", ")}`);

  const voicesToTest = ["Orus", "Puck"];
  for (const model of candidateModels.slice(0, 4)) {
    let modelWorked = false;
    for (const voiceName of voicesToTest) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `Read the following Egyptian Arabic sports commercial voiceover naturally in an authentic Cairo Egyptian accent, confident and energetic pace, without adding any extra words:\n\n${fullSpokenText}`,
                  },
                ],
              },
            ],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          }),
          signal: AbortSignal.timeout(40000),
        });

        if (!res.ok) {
          const err = (await res.text()).slice(0, 140);
          console.log(`   ❌ ${model} (${voiceName}): HTTP ${res.status} — ${err}`);
          break; // جرب الموديل اللي بعده
        }

        const data = await res.json();
        const parts = data.candidates?.[0]?.content?.parts || [];
        const audioPart = parts.find((p) => p.inlineData?.data);
        if (!audioPart) {
          console.log(`   ❌ ${model} (${voiceName}): No audio data returned`);
          continue;
        }

        const mime = String(audioPart.inlineData.mimeType || "audio/L16;codec=pcm;rate=24000");
        const rawBuf = Buffer.from(audioPart.inlineData.data, "base64");
        let finalBuf = rawBuf;
        let ext = "wav";

        if (/mp3|mpeg/i.test(mime)) {
          ext = "mp3";
        } else if (/pcm|l16/i.test(mime)) {
          const rateMatch = mime.match(/rate=(\d+)/i);
          const rate = rateMatch ? Number(rateMatch[1]) : 24000;
          finalBuf = pcmToWav(rawBuf, rate, 1, 16);
        }

        const outFile = path.join(outDir, `1_gemini_${voiceName.toLowerCase()}.${ext}`);
        fs.writeFileSync(outFile, finalBuf);
        console.log(`   ✅ Saved: ${path.relative(process.cwd(), outFile)} (${Math.round(finalBuf.length / 1024)} KB)`);
        modelWorked = true;
      } catch (err) {
        console.log(`   ❌ ${model} (${voiceName}): ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (modelWorked) break;
  }
}

// B) اختبار Edge TTS محلياً من جهازك (لمقارنة الصوت المصري Shakir و Salma من IP منزلي)
async function testLocalEdgeTts() {
  console.log("\n🔎 [2/3 Local Edge TTS] Checking if edge-tts is installed locally...");
  const voices = [
    { id: "ar-EG-ShakirNeural", file: "2_edge_egypt_shakir.mp3" },
    { id: "ar-EG-SalmaNeural", file: "2_edge_egypt_salma.mp3" },
  ];

  let edgeCmd = null;
  for (const candidate of [["edge-tts", []], ["python", ["-m", "edge_tts"]], ["py", ["-m", "edge_tts"]]]) {
    try {
      execFileSync(candidate[0], [...candidate[1], "--version"], { stdio: "ignore", timeout: 5000 });
      edgeCmd = candidate;
      break;
    } catch {
      // try next
    }
  }

  if (!edgeCmd) {
    console.log("   ℹ️  edge-tts غير مثبت على جهازك حالياً. لو حابب تسمعه للمقارنة نفّذ: pip install edge-tts ثم أعد تشغيل السكريبت.");
    return;
  }

  for (const v of voices) {
    try {
      const outFile = path.join(outDir, v.file);
      execFileSync(
        edgeCmd[0],
        [...edgeCmd[1], "--voice", v.id, "--rate=+6%", "--text", fullSpokenText, "--write-media", outFile],
        { stdio: "pipe", timeout: 25000 }
      );
      console.log(`   ✅ Saved: ${path.relative(process.cwd(), outFile)} (${Math.round(fs.statSync(outFile).size / 1024)} KB)`);
    } catch (err) {
      console.log(`   ❌ Edge TTS (${v.id}) failed: ${err instanceof Error ? err.message.slice(0, 120) : String(err)}`);
    }
  }
}

// C) اختبار Groq Orpheus Arabic للمقارنة
async function testGroqOrpheus() {
  console.log("\n🔎 [3/3 Groq Orpheus Arabic] Testing comparison sample...");
  if (!GROQ_KEY) {
    console.log("   ⏭️  Skipped: GROQ_API_KEY not found in .env");
    return;
  }
  try {
    const res = await fetch("https://api.groq.com/openai/v1/audio/speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${GROQ_KEY}`,
      },
      body: JSON.stringify({
        model: "canopylabs/orpheus-arabic-saudi",
        input: fullSpokenText,
        voice: "fahad",
        response_format: "wav",
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      console.log(`   ❌ Groq Orpheus HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
      return;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const outFile = path.join(outDir, "3_groq_orpheus_fahad.wav");
    fs.writeFileSync(outFile, buf);
    console.log(`   ✅ Saved: ${path.relative(process.cwd(), outFile)} (${Math.round(buf.length / 1024)} KB)`);
  } catch (err) {
    console.log(`   ❌ Groq Orpheus error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

await testGeminiTts();
await testLocalEdgeTts();
await testGroqOrpheus();

console.log(`\n🎧 افتح الفولدر ده واسمع الملفات وقارن بينهم:\n${outDir}`);