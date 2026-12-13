import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import type { TargetAspectRatio } from "@retro-studio/shared";

const execFileAsync = promisify(execFile);
const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || "ffmpeg";
const FFPROBE_BIN = process.env.FFPROBE_PATH?.trim() || "ffprobe";

function normalizeHexColor(hex: string, fallback: string): string {
  const cleaned = hex.trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `0x${cleaned}` : fallback;
}

function normalizeCssHex(hex: string, fallback: string): string {
  const cleaned = hex.trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `#${cleaned}` : fallback;
}

export function getOutputDimensionsForAspectRatio(
  aspectRatio?: TargetAspectRatio,
  baseDimensions?: { width: number; height: number }
): { width: number; height: number } {
  const toEven = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  switch (aspectRatio) {
    case "auto":
      if (
        baseDimensions &&
        baseDimensions.width > 0 &&
        baseDimensions.height > 0
      ) {
        const longEdge = 1350;
        const scale = longEdge / Math.max(baseDimensions.width, baseDimensions.height);
        return {
          width: toEven(baseDimensions.width * scale),
          height: toEven(baseDimensions.height * scale),
        };
      }
      return { width: 1080, height: 1350 };
    case "1:1":
      return { width: 1080, height: 1080 };
    case "4:5":
      return { width: 1080, height: 1350 };
    case "5:4":
      return { width: 1350, height: 1080 };
    case "3:4":
      return { width: 1080, height: 1440 };
    case "4:3":
      return { width: 1440, height: 1080 };
    case "2:3":
      return { width: 1080, height: 1620 };
    case "3:2":
      return { width: 1620, height: 1080 };
    case "16:9":
      return { width: 1920, height: 1080 };
    case "21:9":
      return { width: 1920, height: 822 };
    case "9:16":
    default:
      return { width: 1080, height: 1920 };
  }
}

async function runFfmpeg(args: string[]): Promise<void> {
  try {
    await execFileAsync(FFMPEG_BIN, args, {
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch (error) {
    const err = error as { stderr?: string; message?: string };
    const detail = err.stderr?.trim() || err.message || "Unknown FFmpeg error";
    throw new Error(`FFmpeg failed: ${detail.slice(-600)}`);
  }
}

/**
 * Probes whether a video file contains at least one audio stream via `ffprobe`.
 */
export async function hasAudioStream(videoPath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      FFPROBE_BIN,
      [
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=index",
        "-of",
        "csv=p=0",
        videoPath,
      ],
      { maxBuffer: 2 * 1024 * 1024 }
    );
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * Generates a stylized retro placeholder PNG directly via `sharp` SVG rendering
 * so `AI_MOCK_MODE=true` portrait packs work locally without requiring system FFmpeg.
 */
export async function generateMockRetroImage(
  outputPath: string,
  opts: {
    gradientFrom: string;
    gradientTo: string;
    accentHex: string;
    variationIndex: number;
    aspectRatio?: TargetAspectRatio;
  }
): Promise<void> {
  const primary = normalizeCssHex(opts.gradientFrom, "#ff2e93");
  const secondary = normalizeCssHex(opts.gradientTo, "#00e5ff");
  const accent = normalizeCssHex(opts.accentHex, "#ff7a18");
  const { width, height } = getOutputDimensionsForAspectRatio(
    opts.aspectRatio ?? "4:5"
  );
  const stripeOffset = (opts.variationIndex % 5) * 60;

  const boxW = Math.round(width * 0.78);
  const boxH = Math.round(height * 0.76);
  const boxX = Math.round((width - boxW) / 2);
  const boxY = Math.round((height - boxH) / 2);
  const headSize = Math.round(width * 0.28);
  const headX = Math.round(width * 0.36);
  const headY = Math.round(height * 0.24);
  const torsoW = Math.round(width * 0.46);
  const torsoH = Math.round(height * 0.28);
  const torsoX = Math.round(width * 0.27);
  const torsoY = Math.round(height * 0.52);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${primary}" />
      <stop offset="100%" stop-color="${secondary}" />
    </linearGradient>
    <radialGradient id="vig" cx="50%" cy="50%" r="70%">
      <stop offset="55%" stop-color="#000000" stop-opacity="0" />
      <stop offset="100%" stop-color="#070709" stop-opacity="0.58" />
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bg)" />
  <rect x="0" y="${Math.round(height * 0.28) + stripeOffset}" width="${width}" height="${Math.round(height * 0.18)}" fill="${secondary}" fill-opacity="0.42" />
  <rect x="0" y="${Math.round(height * 0.5) + Math.floor(stripeOffset / 2)}" width="${width}" height="${Math.round(height * 0.08)}" fill="${accent}" fill-opacity="0.65" />
  <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="28" fill="#07070d" fill-opacity="0.52" stroke="${secondary}" stroke-opacity="0.85" stroke-width="6" />
  <rect x="${headX}" y="${headY}" width="${headSize}" height="${headSize}" rx="${Math.round(headSize / 2)}" fill="#1e1b2e" fill-opacity="0.95" />
  <rect x="${torsoX}" y="${torsoY}" width="${torsoW}" height="${torsoH}" rx="36" fill="#141322" fill-opacity="0.95" />
  <rect width="${width}" height="${height}" fill="url(#vig)" />
</svg>`;

  await sharp(Buffer.from(svg)).png({ compressionLevel: 6 }).toFile(outputPath);
}

/**
 * Generates a real 30fps H.264 retro placeholder MP4 clip using FFmpeg.
 */
export async function generateMockRetroVideo(
  outputPath: string,
  opts: {
    durationSeconds: 5 | 10;
    gradientFrom: string;
    gradientTo: string;
    clipIndex: number;
    aspectRatio?: TargetAspectRatio;
  }
): Promise<void> {
  const primary = normalizeHexColor(opts.gradientFrom, "0xff2e93");
  const secondary = normalizeHexColor(opts.gradientTo, "0x00e5ff");
  const { width, height } = getOutputDimensionsForAspectRatio(
    opts.aspectRatio ?? "9:16"
  );
  const bandY = Math.round(height * 0.2) + (opts.clipIndex % 3) * 160;
  const boxW = Math.round(width * 0.82);
  const boxH = Math.round(height * 0.76);
  const boxX = Math.round((width - boxW) / 2);
  const boxY = Math.round((height - boxH) / 2);

  const filter = [
    `color=c=${primary}:s=${width}x${height}:r=30:d=${opts.durationSeconds}`,
    `drawbox=x=0:y=${bandY}:w=${width}:h=${Math.round(height * 0.18)}:color=${secondary}@0.5:t=fill`,
    `drawbox=x=${boxX}:y=${boxY}:w=${boxW}:h=${boxH}:color=0x07070d@0.52:t=fill`,
    `drawbox=x=${boxX}:y=${boxY}:w=${boxW}:h=${boxH}:color=${secondary}@0.85:t=6`,
    `drawbox=x=${Math.round(width * 0.34)}:y=${Math.round(height * 0.24)}:w=${Math.round(width * 0.32)}:h=${Math.round(width * 0.32)}:color=0x1e1b2e@0.95:t=fill`,
    `drawbox=x=${Math.round(width * 0.24)}:y=${Math.round(height * 0.5)}:w=${Math.round(width * 0.52)}:h=${Math.round(height * 0.26)}:color=0x141322@0.95:t=fill`,
    `hue=h='t*25'`,
    `fade=t=in:st=0:d=0.35`,
    `vignette=PI/4`,
  ].join(",");

  await runFfmpeg([
    "-y",
    "-f",
    "lavfi",
    "-i",
    filter,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "ultrafast",
    "-r",
    "30",
    outputPath,
  ]);
}

/**
 * Extracts the final frame of a video clip for seamless 30s multi-clip continuity.
 */
export async function extractLastFrame(
  videoPath: string,
  outputImagePath: string
): Promise<void> {
  await runFfmpeg([
    "-y",
    "-sseof",
    "-0.1",
    "-i",
    videoPath,
    "-update",
    "1",
    "-frames:v",
    "1",
    "-q:v",
    "2",
    outputImagePath,
  ]);
}

/**
 * Extracts a JPEG poster frame from the finished MP4 video.
 */
export async function extractPosterThumbnail(
  videoPath: string,
  outputImagePath: string
): Promise<void> {
  try {
    await runFfmpeg([
      "-y",
      "-ss",
      "0.2",
      "-i",
      videoPath,
      "-update",
      "1",
      "-frames:v",
      "1",
      "-q:v",
      "2",
      outputImagePath,
    ]);
  } catch {
    await runFfmpeg([
      "-y",
      "-ss",
      "0",
      "-i",
      videoPath,
      "-update",
      "1",
      "-frames:v",
      "1",
      "-q:v",
      "2",
      outputImagePath,
    ]);
  }
}

/**
 * Normalizes clips dynamically to the target aspect ratio (4:5, 9:16, or 16:9),
 * stitches multi-clip sequences, preserves native Kling stereo audio (mixing
 * optional RETRO_AUDIO_URL underneath via `amix`), optionally watermarks,
 * and outputs a faststart H.264/AAC MP4.
 */
export async function postProcessVideo(opts: {
  clipPaths: string[];
  outputPath: string;
  aspectRatio?: TargetAspectRatio;
  baseDimensions?: { width: number; height: number };
  audioPath?: string | null;
  watermark?: boolean;
}): Promise<void> {
  if (opts.clipPaths.length === 0) {
    throw new Error("postProcessVideo requires at least one input clip.");
  }

  const { width, height } = getOutputDimensionsForAspectRatio(
    opts.aspectRatio,
    opts.baseDimensions
  );
  const clipAudioFlags = await Promise.all(opts.clipPaths.map(hasAudioStream));
  const allClipsHaveAudio = clipAudioFlags.every(Boolean);

  const args: string[] = ["-y"];

  for (const clipPath of opts.clipPaths) {
    args.push("-i", clipPath);
  }

  let extraAudioInputIndex: number | null = null;
  if (opts.audioPath) {
    extraAudioInputIndex = opts.clipPaths.length;
    args.push("-stream_loop", "-1", "-i", opts.audioPath);
  } else if (!allClipsHaveAudio) {
    extraAudioInputIndex = opts.clipPaths.length;
    args.push(
      "-f",
      "lavfi",
      "-i",
      "anullsrc=channel_layout=stereo:sample_rate=44100"
    );
  }

  const filterParts: string[] = [];
  const normalizedVideoLabels: string[] = [];
  const normalizedAudioLabels: string[] = [];

  for (let i = 0; i < opts.clipPaths.length; i++) {
    const vLabel = `v${i}`;
    normalizedVideoLabels.push(`[${vLabel}]`);
    filterParts.push(
      `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[${vLabel}]`
    );

    if (allClipsHaveAudio && opts.clipPaths.length > 1) {
      const aLabel = `a${i}`;
      normalizedAudioLabels.push(`[${aLabel}]`);
      filterParts.push(
        `[${i}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[${aLabel}]`
      );
    }
  }

  let baseVideoLabel = "vbase";
  let nativeAudioLabel: string | null = null;

  if (opts.clipPaths.length > 1) {
    if (allClipsHaveAudio) {
      const interleavedStreams = normalizedVideoLabels
        .map((v, idx) => `${v}${normalizedAudioLabels[idx]}`)
        .join("");
      filterParts.push(
        `${interleavedStreams}concat=n=${opts.clipPaths.length}:v=1:a=1[${baseVideoLabel}][anative]`
      );
      nativeAudioLabel = "[anative]";
    } else {
      filterParts.push(
        `${normalizedVideoLabels.join("")}concat=n=${opts.clipPaths.length}:v=1:a=0[${baseVideoLabel}]`
      );
    }
  } else {
    baseVideoLabel = "v0";
    if (allClipsHaveAudio) {
      nativeAudioLabel = "0:a";
    }
  }

  let finalVideoLabel = baseVideoLabel;
  if (opts.watermark) {
    finalVideoLabel = "vout";
    filterParts.push(
      `[${baseVideoLabel}]drawbox=x=24:y=ih-52:w=168:h=28:color=0x07070d@0.55:t=fill,drawbox=x=24:y=ih-52:w=168:h=28:color=0xf59e0b@0.65:t=2[${finalVideoLabel}]`
    );
  }

  let audioMapTarget: string;
  if (nativeAudioLabel && extraAudioInputIndex !== null) {
    const normalizedNative =
      nativeAudioLabel === "0:a" ? "[0:a]" : nativeAudioLabel;
    filterParts.push(
      `${normalizedNative}aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=1.0[anat];[${extraAudioInputIndex}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=0.28[abg];[anat][abg]amix=inputs=2:duration=first:dropout_transition=2[aout]`
    );
    audioMapTarget = "[aout]";
  } else if (nativeAudioLabel) {
    audioMapTarget = nativeAudioLabel;
  } else if (extraAudioInputIndex !== null) {
    audioMapTarget = `${extraAudioInputIndex}:a`;
  } else {
    throw new Error("Unable to resolve audio stream for postProcessVideo.");
  }

  args.push(
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    `[${finalVideoLabel}]`,
    "-map",
    audioMapTarget,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-shortest",
    "-movflags",
    "+faststart",
    opts.outputPath
  );

  await runFfmpeg(args);
}
