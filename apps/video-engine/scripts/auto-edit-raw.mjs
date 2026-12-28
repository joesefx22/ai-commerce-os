import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const RAW_URL = (process.env.RAW_VIDEO_URL || "").trim();
const GROQ_KEY = (process.env.GROQ_API_KEY || "").trim();

if (!RAW_URL) {
  console.error("Missing RAW_VIDEO_URL");
  process.exit(1);
}

const outDir = path.resolve(process.cwd(), "out");
fs.mkdirSync(outDir, { recursive: true });

const rawPath = path.join(outDir, "raw.mp4");
const trimmedPath = path.join(outDir, "trimmed.mp4");
const audioPath = path.join(outDir, "audio.mp3");
const srtPath = path.join(outDir, "subs.srt");
const finalPath = path.join(outDir, "reel.mp4");

console.log("1) Downloading raw video...");
const dl = await fetch(RAW_URL);
if (!dl.ok) throw new Error(`Failed to download raw video: HTTP ${dl.status}`);
fs.writeFileSync(rawPath, Buffer.from(await dl.arrayBuffer()));

console.log("2) Detecting and removing dead silences via FFmpeg...");
let probeLog = "";
try {
  probeLog = execFileSync(
    "ffmpeg",
    ["-i", rawPath, "-af", "silencedetect=noise=-32dB:d=0.65", "-f", "null", "-"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
  );
} catch (err) {
  probeLog = String(err.stderr || "");
}

const starts = [...probeLog.matchAll(/silence_start:\s*([0-9.]+)/g)].map((m) => Number(m[1]));
const ends = [...probeLog.matchAll(/silence_end:\s*([0-9.]+)/g)].map((m) => Number(m[1]));

const durationRaw = execFileSync(
  "ffprobe",
  ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", rawPath],
  { encoding: "utf8" }
).trim();
const totalDur = Number(durationRaw) || 0;

// بناء مقاطع الكلام فقط (مع هامش 0.12 ثانية عشان القطع ميبقاش حاد)
const segments = [];
let cursor = 0;
for (let i = 0; i < starts.length; i++) {
  const s = Math.max(0, starts[i] + 0.12);
  const e = i < ends.length ? Math.max(s, ends[i] - 0.12) : totalDur;
  if (s - cursor > 0.25) segments.push([cursor, s]);
  cursor = e;
}
if (totalDur - cursor > 0.25) segments.push([cursor, totalDur]);

if (segments.length > 0 && segments.length <= 40) {
  const filterParts = [];
  const concatInputs = [];
  segments.forEach(([a, b], idx) => {
    filterParts.push(`[0:v]trim=start=${a.toFixed(2)}:end=${b.toFixed(2)},setpts=PTS-STARTPTS[v${idx}]`);
    filterParts.push(`[0:a]atrim=start=${a.toFixed(2)}:end=${b.toFixed(2)},asetpts=PTS-STARTPTS[a${idx}]`);
    concatInputs.push(`[v${idx}][a${idx}]`);
  });
  filterParts.push(`${concatInputs.join("")}concat=n=${segments.length}:v=1:a=1[outv][outa]`);

  execFileSync("ffmpeg", [
    "-y", "-i", rawPath,
    "-filter_complex", filterParts.join(";"),
    "-map", "[outv]", "-map", "[outa]",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
    "-c:a", "aac", trimmedPath,
  ], { stdio: "inherit" });
} else {
  fs.copyFileSync(rawPath, trimmedPath);
}

let hasSubs = false;
if (GROQ_KEY) {
  console.log("3) Generating Arabic subtitles via Groq Whisper...");
  execFileSync("ffmpeg", ["-y", "-i", trimmedPath, "-vn", "-ar", "16000", "-ac", "1", "-b:a", "64k", audioPath]);
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(audioPath)], { type: "audio/mpeg" }), "audio.mp3");
  form.append("model", "whisper-large-v3-turbo");
  form.append("language", "ar");
  form.append("response_format", "srt");

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${GROQ_KEY}` },
    body: form,
  });

  if (res.ok) {
    const srt = (await res.text()).trim();
    if (srt.length > 10) {
      fs.writeFileSync(srtPath, srt, "utf8");
      hasSubs = true;
    }
  }
}

console.log("4) Exporting vertical 1080x1920 Reel MP4...");
const scaleFilter = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920";
const vf = hasSubs
  ? `${scaleFilter},subtitles=${srtPath}:force_style='Fontsize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Alignment=2,MarginV=45'`
  : scaleFilter;

execFileSync("ffmpeg", [
  "-y", "-i", trimmedPath,
  "-vf", vf,
  "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
  "-c:a", "aac", "-movflags", "+faststart",
  finalPath,
], { stdio: "inherit" });

console.log("Done! Output saved at apps/video-engine/out/reel.mp4");