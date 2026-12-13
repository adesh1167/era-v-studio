export type EmailTransport = "smtp" | "hostinger_php";

function parseEmailTransport(value: string | undefined): EmailTransport {
  return value?.trim().toLowerCase() === "hostinger_php" ? "hostinger_php" : "smtp";
}

function parsePort(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseCacheTtlMs(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(3_600_000, Math.max(5_000, parsed));
}

export const workerConfig = {
  port: parsePort(process.env.PORT, 8080),
  workerSharedSecret: process.env.WORKER_SHARED_SECRET?.trim() || "",
  workerAsyncResponse: process.env.WORKER_ASYNC_RESPONSE !== "false",
  aiMockMode: process.env.AI_MOCK_MODE === "true",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiAnnotatorModel:
    process.env.GEMINI_ANNOTATOR_MODEL?.trim() || "gemini-3.8-flash",
  geminiDirectorModel:
    process.env.GEMINI_DIRECTOR_MODEL?.trim() || "gemini-3.5-flash-lite",
  r2ManifestCacheTtlMs: parseCacheTtlMs(
    process.env.R2_MANIFEST_CACHE_TTL_MS,
    300_000
  ),
  falKey: process.env.FAL_KEY?.trim() || "",
  falImageModel:
    process.env.FAL_IMAGE_MODEL?.trim() || "fal-ai/flux-2-pro/edit",
  falImageAdditionModel:
    process.env.FAL_IMAGE_ADDITION_MODEL?.trim() ||
    process.env.FAL_IMAGE_MODEL?.trim() ||
    "fal-ai/flux-2-pro/edit",
  falImageAdditionResolution:
    process.env.FAL_IMAGE_ADDITION_RESOLUTION?.trim() || "1K",
  falVideoModel:
    process.env.FAL_VIDEO_MODEL?.trim() ||
    "kling/v4/flash/reference-to-video",
  falVideoResolution: process.env.FAL_VIDEO_RESOLUTION?.trim() || "720p",
  r2: {
    accountId: process.env.R2_ACCOUNT_ID?.trim() || "",
    accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim() || "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim() || "",
    bucketName: process.env.R2_BUCKET_NAME?.trim() || "retro-studio-media",
    publicUrl: (process.env.R2_PUBLIC_URL?.trim() || "").replace(/\/+$/, ""),
  },
  email: {
    transport: parseEmailTransport(process.env.EMAIL_TRANSPORT),
    fromName: process.env.EMAIL_FROM_NAME?.trim() || "Neon Coast Studio",
    fromAddress: process.env.EMAIL_FROM_ADDRESS?.trim() || "",
    dashboardUrl:
      process.env.APP_DASHBOARD_URL?.trim() || "http://localhost:3000/gallery",
    smtpHost: process.env.SMTP_HOST?.trim() || "smtp.hostinger.com",
    smtpPort: parsePort(process.env.SMTP_PORT, 465),
    smtpUser: process.env.SMTP_USER?.trim() || "",
    smtpPass: process.env.SMTP_PASS?.trim() || "",
    hostingerMailerUrl: process.env.HOSTINGER_MAILER_URL?.trim() || "",
    hostingerMailerSecret: process.env.HOSTINGER_MAILER_SECRET?.trim() || "",
  },
  retroAudioUrl: process.env.RETRO_AUDIO_URL?.trim() || "",
  enablePreviewWatermark: process.env.ENABLE_PREVIEW_WATERMARK === "true",
  enableDebugTraces: process.env.ENABLE_DEBUG_TRACES !== "false",
};
