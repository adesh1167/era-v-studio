import fs from "node:fs/promises";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { workerConfig } from "../config";

let cachedClient: S3Client | null = null;

function requireR2Credentials() {
  const { accountId, accessKeyId, secretAccessKey, bucketName } = workerConfig.r2;
  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY."
    );
  }
  return { accountId, accessKeyId, secretAccessKey, bucketName };
}

function getR2Client(): S3Client {
  if (cachedClient) {
    return cachedClient;
  }

  const { accountId, accessKeyId, secretAccessKey } = requireR2Credentials();
  cachedClient = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });
  return cachedClient;
}

export function isR2Configured(): boolean {
  const { accountId, accessKeyId, secretAccessKey } = workerConfig.r2;
  return Boolean(accountId && accessKeyId && secretAccessKey);
}

export function getR2PublicUrl(key: string): string {
  const cleanKey = key.replace(/^\/+/, "");
  return workerConfig.r2.publicUrl
    ? `${workerConfig.r2.publicUrl}/${cleanKey}`
    : `/${cleanKey}`;
}

export async function uploadBufferToR2(params: {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
  cacheControl?: string;
}): Promise<{ key: string; publicUrl: string }> {
  const { bucketName } = requireR2Credentials();

  await getR2Client().send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: params.key,
      Body: params.body,
      ContentType: params.contentType,
      CacheControl: params.cacheControl ?? "public, max-age=31536000, immutable",
    })
  );

  return {
    key: params.key,
    publicUrl: getR2PublicUrl(params.key),
  };
}

export async function uploadFileToR2(params: {
  key: string;
  filePath: string;
  contentType: string;
  cacheControl?: string;
}): Promise<{ key: string; publicUrl: string }> {
  const body = await fs.readFile(params.filePath);
  return uploadBufferToR2({
    key: params.key,
    body,
    contentType: params.contentType,
    cacheControl: params.cacheControl,
  });
}

export async function downloadUrlToFile(
  url: string,
  destPath: string
): Promise<void> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to download asset (${response.status} ${response.statusText}) from ${url}`
    );
  }
  const arrayBuffer = await response.arrayBuffer();
  await fs.writeFile(destPath, Buffer.from(arrayBuffer));
}

export async function downloadR2ObjectToBuffer(key: string): Promise<Buffer> {
  const { bucketName } = requireR2Credentials();
  const cleanKey = key.replace(/^\/+/, "");
  const response = await getR2Client().send(
    new GetObjectCommand({
      Bucket: bucketName,
      Key: cleanKey,
    })
  );

  if (!response.Body) {
    throw new Error(`Missing object body for R2 key: ${cleanKey}`);
  }

  const bytes = await response.Body.transformToByteArray();
  return Buffer.from(bytes);
}
