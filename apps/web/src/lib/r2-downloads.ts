import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2Client } from "@/lib/r2";

function getBucketName(): string {
  return process.env.R2_BUCKET_NAME || "retro-studio-media";
}

export function sanitizeDownloadFilename(filename: string): string {
  const cleaned = filename
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/[\r\n]+/g, "")
    .trim();
  return cleaned || "era-v-download";
}

export function extractR2KeyFromUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith("/")) {
    return trimmed.replace(/^\/+/, "") || null;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.pathname.replace(/^\/+/, "") || null;
  } catch {
    return null;
  }
}

export async function createR2PresignedGetUrl(params: {
  key: string;
  filename: string;
  contentType?: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const safeName = sanitizeDownloadFilename(params.filename);

  const command = new GetObjectCommand({
    Bucket: getBucketName(),
    Key: params.key,
    ResponseContentDisposition: `attachment; filename="${safeName}"`,
    ...(params.contentType ? { ResponseContentType: params.contentType } : {}),
  });

  return getSignedUrl(getR2Client(), command, {
    expiresIn: params.expiresInSeconds ?? 300,
  });
}

export async function getR2ObjectBuffer(key: string): Promise<Buffer> {
  const response = await getR2Client().send(
    new GetObjectCommand({
      Bucket: getBucketName(),
      Key: key,
    })
  );

  if (!response.Body) {
    throw new Error(`Missing object body for R2 key: ${key}`);
  }

  const bytes = await response.Body.transformToByteArray();
  return Buffer.from(bytes);
}
