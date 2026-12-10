import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { uploadFileToR2 } from "./r2";

export interface ResizedImageBuffer {
  buffer: Buffer;
  width: number;
  height: number;
  mimeType: "image/webp";
}

export interface PreparedImageResult extends ResizedImageBuffer {
  localPath: string;
  r2Key: string;
  publicUrl: string;
}

/**
 * Resizes any image buffer to <= 1 MP (max 1024px longest edge),
 * normalizing EXIF orientation via `.rotate()` and encoding as WebP.
 */
export async function resizeBufferToMax1Mp(
  input: Buffer
): Promise<ResizedImageBuffer> {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({
      width: 1024,
      height: 1024,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 88 })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: data,
    width: info.width,
    height: info.height,
    mimeType: "image/webp",
  };
}

async function fetchImageBuffer(sourceUrl: string): Promise<Buffer> {
  const response = await fetch(sourceUrl, {
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch source image (${response.status} ${response.statusText}) from ${sourceUrl}`
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Downloads (or reads) a source image, enforces the <= 1 MP Sharp guardrail,
 * saves locally in `workDir`, and uploads the compact WebP to R2 under `uploads/raw/`.
 */
export async function prepareImageForAi(params: {
  sourceUrl?: string;
  localInputPath?: string;
  userId: string;
  jobId: string;
  label: string;
  workDir: string;
}): Promise<PreparedImageResult> {
  let rawBuffer: Buffer;
  if (params.localInputPath) {
    rawBuffer = await fs.readFile(params.localInputPath);
  } else if (params.sourceUrl) {
    rawBuffer = await fetchImageBuffer(params.sourceUrl);
  } else {
    throw new Error("prepareImageForAi requires either sourceUrl or localInputPath.");
  }

  const resized = await resizeBufferToMax1Mp(rawBuffer);
  const safeLabel = params.label.replace(/[^a-zA-Z0-9_-]/g, "");
  const localPath = path.join(params.workDir, `prep-${safeLabel}.webp`);
  await fs.writeFile(localPath, resized.buffer);

  const r2Key = `uploads/raw/${params.userId}/${params.jobId}-prep-${safeLabel}.webp`;
  const uploaded = await uploadFileToR2({
    key: r2Key,
    filePath: localPath,
    contentType: resized.mimeType,
    cacheControl: "private, max-age=86400",
  });

  return {
    ...resized,
    localPath,
    r2Key,
    publicUrl: uploaded.publicUrl,
  };
}
