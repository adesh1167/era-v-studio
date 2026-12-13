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

export interface NormalizedFaceBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

/**
 * Crops a prepared selfie buffer tightly around the head, hair, and upper neck
 * using a normalized 0..1000 face box so prominent chest/shirt logos or text
 * are physically removed before FLUX.2 Addition Mode sees the reference image.
 * Returns null if the box is invalid or already fills most of the frame.
 */
export async function cropHeadPortraitForAddition(params: {
  sourceBuffer: Buffer;
  faceBox: NormalizedFaceBox | null | undefined;
  userId: string;
  jobId: string;
  label: string;
  workDir: string;
}): Promise<PreparedImageResult | null> {
  const { faceBox, sourceBuffer } = params;
  if (!faceBox) {
    return null;
  }

  const { ymin, xmin, ymax, xmax } = faceBox;
  const boxW = xmax - xmin;
  const boxH = ymax - ymin;
  if (
    !Number.isFinite(ymin) ||
    !Number.isFinite(xmin) ||
    !Number.isFinite(ymax) ||
    !Number.isFinite(xmax) ||
    boxW < 80 ||
    boxH < 80 ||
    ymin < 0 ||
    xmin < 0 ||
    ymax > 1000 ||
    xmax > 1000
  ) {
    return null;
  }

  const meta = await sharp(sourceBuffer).metadata();
  const imgW = meta.width ?? 0;
  const imgH = meta.height ?? 0;
  if (imgW < 120 || imgH < 120) {
    return null;
  }

  // Expand around the face to keep full hair/crown, ears, and upper neck,
  // while stopping right below the chin/neck to exclude shirt text and torso.
  const padTop = Math.round(boxH * 0.45);
  const padBottom = Math.round(boxH * 0.22);
  const padSide = Math.round(boxW * 0.45);

  const cropYmin = Math.max(0, ymin - padTop);
  const cropYmax = Math.min(1000, ymax + padBottom);
  const cropXmin = Math.max(0, xmin - padSide);
  const cropXmax = Math.min(1000, xmax + padSide);

  // Skip if the crop wouldn't meaningfully trim the torso (already a tight headshot).
  if (cropYmax - cropYmin > 880 && cropXmax - cropXmin > 880) {
    return null;
  }

  const left = Math.max(0, Math.floor((cropXmin / 1000) * imgW));
  const top = Math.max(0, Math.floor((cropYmin / 1000) * imgH));
  const width = Math.min(
    imgW - left,
    Math.max(120, Math.ceil(((cropXmax - cropXmin) / 1000) * imgW))
  );
  const height = Math.min(
    imgH - top,
    Math.max(120, Math.ceil(((cropYmax - cropYmin) / 1000) * imgH))
  );

  const { data, info } = await sharp(sourceBuffer)
    .extract({ left, top, width, height })
    .resize({
      width: 1024,
      height: 1024,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 90 })
    .toBuffer({ resolveWithObject: true });

  const safeLabel = params.label.replace(/[^a-zA-Z0-9_-]/g, "");
  const localPath = path.join(params.workDir, `headcrop-${safeLabel}.webp`);
  await fs.writeFile(localPath, data);

  const r2Key = `uploads/raw/${params.userId}/${params.jobId}-headcrop-${safeLabel}.webp`;
  const uploaded = await uploadFileToR2({
    key: r2Key,
    filePath: localPath,
    contentType: "image/webp",
    cacheControl: "private, max-age=86400",
  });

  return {
    buffer: data,
    width: info.width,
    height: info.height,
    mimeType: "image/webp",
    localPath,
    r2Key,
    publicUrl: uploaded.publicUrl,
  };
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
