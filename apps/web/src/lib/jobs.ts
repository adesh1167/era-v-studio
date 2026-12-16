import type { GenerationJob, JobStatus, OutputType } from "@retro-studio/shared";

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: "In the queue",
  generating_image: "Creating your photos",
  generating_video: "Creating your video",
  post_processing: "Finishing your 1080p video",
  completed: "Done. Ready in your vault",
  failed: "Something went wrong",
};

const VALID_STATUSES = new Set<JobStatus>([
  "queued",
  "generating_image",
  "generating_video",
  "post_processing",
  "completed",
  "failed",
]);

const VALID_OUTPUT_TYPES = new Set<OutputType>([
  "selfie_pack",
  "video_5s",
  "video_10s",
  "video_30s",
]);

function toIsoString(value: unknown, fallback = ""): string {
  if (typeof value === "string") {
    return value;
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

export function parseGenerationJob(
  id: string,
  data: Record<string, unknown>
): GenerationJob {
  const rawStatus = String(data.status ?? "queued") as JobStatus;
  const rawOutputType = String(data.outputType ?? "video_10s") as OutputType;

  return {
    id,
    userId: String(data.userId ?? ""),
    userEmail: String(data.userEmail ?? ""),
    templateId: String(data.templateId ?? ""),
    outputType: VALID_OUTPUT_TYPES.has(rawOutputType)
      ? rawOutputType
      : "video_10s",
    creditsCharged:
      typeof data.creditsCharged === "number" ? data.creditsCharged : 0,
    status: VALID_STATUSES.has(rawStatus) ? rawStatus : "queued",
    progress: typeof data.progress === "number" ? data.progress : 0,
    rawImageKey: String(data.rawImageKey ?? ""),
    rawImageUrl:
      typeof data.rawImageUrl === "string" ? data.rawImageUrl : undefined,
    requestedSlot:
      typeof data.requestedSlot === "string"
        ? (data.requestedSlot as GenerationJob["requestedSlot"])
        : undefined,
    resolvedSlot:
      typeof data.resolvedSlot === "string"
        ? (data.resolvedSlot as GenerationJob["resolvedSlot"])
        : undefined,
    placementAction:
      data.placementAction === "add" || data.placementAction === "replace"
        ? data.placementAction
        : undefined,
    rawSelfieKey2:
      typeof data.rawSelfieKey2 === "string" ? data.rawSelfieKey2 : undefined,
    rawSelfieUrl2:
      typeof data.rawSelfieUrl2 === "string" ? data.rawSelfieUrl2 : undefined,
    targetAspectRatio:
      typeof data.targetAspectRatio === "string"
        ? (data.targetAspectRatio as GenerationJob["targetAspectRatio"])
        : undefined,
    ...(data.dryRun === true ? { dryRun: true } : {}),
    ...(data.dryRunResult &&
    typeof data.dryRunResult === "object" &&
    Array.isArray((data.dryRunResult as { prompts?: unknown }).prompts)
      ? { dryRunResult: data.dryRunResult as GenerationJob["dryRunResult"] }
      : {}),
    outputUrls: Array.isArray(data.outputUrls)
      ? data.outputUrls.map((u) => String(u))
      : [],
    thumbnailUrl:
      typeof data.thumbnailUrl === "string" ? data.thumbnailUrl : undefined,
    errorMessage:
      typeof data.errorMessage === "string" ? data.errorMessage : undefined,
    warningMessage:
      typeof data.warningMessage === "string" ? data.warningMessage : undefined,
    refunded: Boolean(data.refunded),
    creditsRefunded:
      typeof data.creditsRefunded === "number" ? data.creditsRefunded : undefined,
    createdAt: toIsoString(data.createdAt, new Date(0).toISOString()),
    updatedAt: toIsoString(data.updatedAt, new Date(0).toISOString()),
    completedAt: data.completedAt ? toIsoString(data.completedAt) : undefined,
  };
}

export function isJobInProgress(status: JobStatus): boolean {
  return (
    status === "queued" ||
    status === "generating_image" ||
    status === "generating_video" ||
    status === "post_processing"
  );
}

const RETENTION_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getJobExpiryInfo(job: GenerationJob): {
  label: string;
  expired: boolean;
  daysLeft: number;
} {
  const anchorIso = job.completedAt || job.createdAt;
  const anchorMs = Date.parse(anchorIso);
  if (!Number.isFinite(anchorMs)) {
    return {
      label: "Kept for 14 days",
      expired: false,
      daysLeft: RETENTION_DAYS,
    };
  }

  const expiresAtMs = anchorMs + RETENTION_DAYS * MS_PER_DAY;
  const remainingMs = expiresAtMs - Date.now();
  const daysLeft = Math.max(0, Math.ceil(remainingMs / MS_PER_DAY));

  if (remainingMs <= 0) {
    return {
      label: "EXPIRED",
      expired: true,
      daysLeft: 0,
    };
  }

  if (daysLeft === 1) {
    return {
      label: "1 DAY LEFT",
      expired: false,
      daysLeft: 1,
    };
  }

  return {
    label: `${daysLeft} DAYS`,
    expired: false,
    daysLeft,
  };
}

export function formatJobDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return "Just now";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(parsed));
}

export function formatJobErrorMessage(errorMessage?: string | null): string {
  const raw = (errorMessage ?? "").trim();
  if (!raw) {
    return "Something went wrong. Please try again.";
  }
  if (/aborted due to timeout|timeout/i.test(raw)) {
    return "We could not start your creation. Your credits have been returned.";
  }
  return raw;
}
