// Images and video frames for Claude, via ffmpeg (bundled through ffmpeg-static).
//  - images: one compressed JPEG (max 1024px wide)
//  - videos: N evenly spaced frames in order (ROAST uses 6)
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import ffmpegStatic from "ffmpeg-static";

const FFMPEG = process.env.FFMPEG_PATH || ffmpegStatic || "ffmpeg";
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const TMP = path.join(os.tmpdir(), "majorcanvas-media");
const UPLOADS = path.join(TMP, "uploads");

function run(args, { timeout = 60000 } = {}) {
  return new Promise((resolve) => {
    execFile(FFMPEG, args, { timeout, maxBuffer: 20 * 1024 * 1024, encoding: "buffer" }, (err, stdout, stderr) => {
      resolve({ err, stdout, stderr: stderr?.toString() || "" });
    });
  });
}

async function download(url, maxBytes) {
  // Local paths (demo sample video) are fetched from this server.
  if (url?.startsWith("/")) url = `http://127.0.0.1:${process.env.PORT || 3000}${url}`;
  if (!/^https?:\/\//.test(url || "")) throw new Error("No downloadable file for this creative");
  const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!res.ok) throw new Error(`Couldn't download the file (HTTP ${res.status}). The link may have expired; refresh the data.`);
  const len = Number(res.headers.get("content-length") || 0);
  if (len > maxBytes) throw new Error("The file is too large to analyse");
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error("The file is too large to analyse");
  await fs.mkdir(TMP, { recursive: true });
  const file = path.join(TMP, crypto.randomUUID());
  await fs.writeFile(file, buf);
  return file;
}

async function duration(file) {
  const { stderr } = await run(["-hide_banner", "-i", file]);
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

async function frameAt(file, t, width) {
  const { err, stdout } = await run([
    "-hide_banner", "-loglevel", "error", "-ss", String(Math.max(0, t)), "-i", file,
    "-frames:v", "1", "-vf", `scale='min(${width},iw)':-2`, "-q:v", "5", "-f", "image2", "-vcodec", "mjpeg", "pipe:1",
  ]);
  if (err || !stdout?.length) return null;
  return { media_type: "image/jpeg", data: stdout.toString("base64") };
}

// Frames from a local video file. Returns { frames, duration }.
export async function framesFromFile(file, count = 6, width = 768) {
  const d = await duration(file);
  if (!d) throw new Error("Couldn't read the video");
  const times = Array.from({ length: count }, (_, i) => (d * (i + 0.5)) / count);
  const frames = [];
  for (const t of times) {
    const f = await frameAt(file, t, width);
    if (f) frames.push({ ...f, at: Math.round(t * 10) / 10 });
  }
  if (!frames.length) throw new Error("Couldn't extract frames from the video");
  return { frames, duration: Math.round(d * 10) / 10 };
}

export async function videoFrames(url, count = 6) {
  const file = await download(url, MAX_VIDEO_BYTES);
  try {
    return await framesFromFile(file, count);
  } finally {
    fs.rm(file, { force: true }).catch(() => {});
  }
}

// One compressed JPEG from an image URL (handles webp, png, gif).
export async function compressedImage(url, width = 1024) {
  if (url?.startsWith("data:")) return null; // demo placeholders
  const file = await download(url, MAX_IMAGE_BYTES);
  try {
    const { err, stdout } = await run([
      "-hide_banner", "-loglevel", "error", "-i", file, "-frames:v", "1",
      "-vf", `scale='min(${width},iw)':-2`, "-q:v", "4", "-f", "image2", "-vcodec", "mjpeg", "pipe:1",
    ]);
    if (err || !stdout?.length) return null;
    return { media_type: "image/jpeg", data: stdout.toString("base64") };
  } finally {
    fs.rm(file, { force: true }).catch(() => {});
  }
}

// ---------- uploaded videos (for creatives without a downloadable file) ----------
export async function saveUpload(buffer) {
  await fs.mkdir(UPLOADS, { recursive: true });
  const id = crypto.randomUUID();
  await fs.writeFile(path.join(UPLOADS, id), buffer);
  // Uploads are temporary: removed after 6 hours.
  setTimeout(() => fs.rm(path.join(UPLOADS, id), { force: true }).catch(() => {}), 6 * 3600 * 1000).unref();
  return id;
}

export async function framesFromUpload(id, count = 6) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Unknown upload");
  return framesFromFile(path.join(UPLOADS, id), count);
}

export async function ffmpegWorks() {
  const { err } = await run(["-hide_banner", "-version"], { timeout: 10000 });
  return !err;
}

// Demo: a 12-second sample clip in the demo brand's colours (a moving
// gradient), so video playback and frame extraction can be shown.
export async function makeDemoVideo() {
  const file = path.join(TMP, "demo-sample-v2.mp4");
  try {
    await fs.access(file);
    return file;
  } catch {
    /* create it */
  }
  await fs.mkdir(TMP, { recursive: true });
  const common = ["-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-movflags", "+faststart", "-t", "12", "-y", file];
  const gradient = await run([
    "-hide_banner", "-loglevel", "error", "-f", "lavfi",
    "-i", "gradients=s=540x960:r=24:c0=0x6a994e:c1=0xe9c46a:c2=0x2a9d8f:c3=0xf4f1ea:nb_colors=4:speed=0.015:type=radial",
    ...common,
  ], { timeout: 90000 });
  if (!gradient.err) return file;
  const fallback = await run(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=540x960:rate=24:duration=12", ...common], { timeout: 90000 });
  return fallback.err ? null : file;
}
