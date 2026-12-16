import type {
  AdminAuditLog,
  AdminAuditTargetType,
  AdminJobView,
  AdminRole,
  AdminUserSummary,
  CreditTransaction,
  JobStatus,
  OutputType,
  PaymentProvider,
  TransactionStatus,
} from "@retro-studio/shared";
import { AdminRoleSchema } from "@retro-studio/shared";
import { toIsoString } from "@/lib/adminAuth";
import { PENDING_TRANSACTION_TTL_MS } from "@/lib/payments/credits";

export const STUCK_JOB_THRESHOLD_MS = 15 * 60 * 1000;
export const RAW_SELFIE_TTL_MS = 24 * 60 * 60 * 1000;

export const IN_PROGRESS_STATUSES = new Set<JobStatus>([
  "queued",
  "generating_image",
  "generating_video",
  "post_processing",
]);

const VALID_JOB_STATUSES = new Set<JobStatus>([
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

export function isJobStuck(data: {
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
}, nowMs = Date.now()): boolean {
  if (!IN_PROGRESS_STATUSES.has(data.status)) {
    return false;
  }
  const updatedMs = Date.parse(data.updatedAt);
  const createdMs = Date.parse(data.createdAt);
  const anchorMs = Number.isFinite(updatedMs) ? updatedMs : createdMs;
  return Number.isFinite(anchorMs) && nowMs - anchorMs >= STUCK_JOB_THRESHOLD_MS;
}

export function serializeAdminJob(
  id: string,
  data: Record<string, unknown>,
  nowMs = Date.now()
): AdminJobView {
  const rawStatus = String(data.status ?? "queued") as JobStatus;
  const status: JobStatus = VALID_JOB_STATUSES.has(rawStatus)
    ? rawStatus
    : "queued";
  const rawOutputType = String(data.outputType ?? "video_10s") as OutputType;
  const outputType: OutputType = VALID_OUTPUT_TYPES.has(rawOutputType)
    ? rawOutputType
    : "video_10s";
  const createdAt = toIsoString(data.createdAt, new Date(0).toISOString());
  const updatedAt = toIsoString(data.updatedAt, createdAt);
  const rawImageUrl =
    typeof data.rawImageUrl === "string" ? data.rawImageUrl : undefined;
  const rawSelfieUrl2 =
    typeof data.rawSelfieUrl2 === "string" ? data.rawSelfieUrl2 : undefined;

  const createdMs = Date.parse(createdAt);
  const withinRawTtl =
    Number.isFinite(createdMs) && nowMs - createdMs < RAW_SELFIE_TTL_MS;

  return {
    id,
    userId: String(data.userId ?? ""),
    userEmail: String(data.userEmail ?? ""),
    templateId: String(data.templateId ?? ""),
    outputType,
    creditsCharged:
      typeof data.creditsCharged === "number" ? data.creditsCharged : 0,
    status,
    progress: typeof data.progress === "number" ? data.progress : 0,
    rawImageKey: String(data.rawImageKey ?? ""),
    rawImageUrl,
    requestedSlot:
      typeof data.requestedSlot === "string"
        ? (data.requestedSlot as AdminJobView["requestedSlot"])
        : undefined,
    resolvedSlot:
      typeof data.resolvedSlot === "string"
        ? (data.resolvedSlot as AdminJobView["resolvedSlot"])
        : undefined,
    placementAction:
      data.placementAction === "add" || data.placementAction === "replace"
        ? data.placementAction
        : undefined,
    selectedFaceIds: Array.isArray(data.selectedFaceIds)
      ? data.selectedFaceIds.map((id) => String(id))
      : undefined,
    rawSelfieKey2:
      typeof data.rawSelfieKey2 === "string" ? data.rawSelfieKey2 : undefined,
    rawSelfieUrl2,
    targetAspectRatio:
      typeof data.targetAspectRatio === "string"
        ? (data.targetAspectRatio as AdminJobView["targetAspectRatio"])
        : undefined,
    ...(data.dryRun === true ? { dryRun: true } : {}),
    ...(data.dryRunResult &&
    typeof data.dryRunResult === "object" &&
    Array.isArray((data.dryRunResult as { prompts?: unknown }).prompts)
      ? { dryRunResult: data.dryRunResult as AdminJobView["dryRunResult"] }
      : {}),
    outputUrls: Array.isArray(data.outputUrls)
      ? data.outputUrls.map((u) => String(u))
      : [],
    thumbnailUrl:
      typeof data.thumbnailUrl === "string" ? data.thumbnailUrl : undefined,
    errorMessage:
      typeof data.errorMessage === "string" ? data.errorMessage : undefined,
    refunded: Boolean(data.refunded),
    createdAt,
    updatedAt,
    completedAt: data.completedAt ? toIsoString(data.completedAt) : undefined,
    rawSelfieAvailable: Boolean(rawImageUrl && withinRawTtl),
    rawSelfie2Available: Boolean(rawSelfieUrl2 && withinRawTtl),
    isStuck: isJobStuck({ status, createdAt, updatedAt }, nowMs),
  };
}

export function serializeAdminTransaction(
  id: string,
  data: Record<string, unknown>,
  nowMs = Date.now()
): CreditTransaction {
  const createdAt =
    toIsoString(data.createdAt) || new Date(nowMs).toISOString();
  const createdMs = Date.parse(createdAt) || nowMs;
  const expiresAt =
    toIsoString(data.expiresAt) ||
    new Date(createdMs + PENDING_TRANSACTION_TTL_MS).toISOString();
  const expiresMs = Date.parse(expiresAt) || createdMs + PENDING_TRANSACTION_TTL_MS;

  let status = (data.status as TransactionStatus) || "pending";
  let statusReason =
    typeof data.statusReason === "string" ? data.statusReason : null;
  if (status === "pending" && nowMs > expiresMs) {
    status = "expired";
    statusReason = statusReason || "Verification window (72 hours) expired.";
  }

  const provider: PaymentProvider =
    data.provider === "paystack" ? "paystack" : "polar";

  return {
    id,
    userId: String(data.userId ?? ""),
    provider,
    transactionId: String(data.transactionId ?? id),
    checkoutId: typeof data.checkoutId === "string" ? data.checkoutId : null,
    packId: typeof data.packId === "string" ? data.packId : undefined,
    credits: Number(data.credits ?? 0),
    amount: Number(data.amount ?? 0),
    currency: data.currency === "NGN" ? "NGN" : "USD",
    status,
    statusReason,
    createdAt,
    updatedAt: toIsoString(data.updatedAt) || undefined,
    completedAt: toIsoString(data.completedAt) || null,
    expiresAt,
  };
}

export function serializeAdminUserSummary(
  uid: string,
  data: Record<string, unknown>,
  matchContext?: string
): AdminUserSummary {
  return {
    uid,
    email: String(data.email ?? ""),
    displayName:
      typeof data.displayName === "string" ? data.displayName : null,
    photoURL: typeof data.photoURL === "string" ? data.photoURL : null,
    credits: typeof data.credits === "number" ? data.credits : 0,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    ...(matchContext ? { matchContext } : {}),
  };
}

export function serializeAdminAuditLog(
  id: string,
  data: Record<string, unknown>
): AdminAuditLog {
  const roleParsed = AdminRoleSchema.safeParse(data.actorRole);
  const actorRole: AdminRole = roleParsed.success ? roleParsed.data : "support";

  return {
    id,
    actorUid: String(data.actorUid ?? ""),
    actorEmail: String(data.actorEmail ?? ""),
    actorRole,
    action: String(data.action ?? ""),
    targetType: (String(data.targetType ?? "user") as AdminAuditTargetType),
    targetId: String(data.targetId ?? ""),
    reason: String(data.reason ?? ""),
    before:
      data.before && typeof data.before === "object"
        ? (data.before as Record<string, unknown>)
        : null,
    after:
      data.after && typeof data.after === "object"
        ? (data.after as Record<string, unknown>)
        : null,
    createdAt:
      toIsoString(data.createdAt) || toIsoString(data.createdAtTs),
  };
}
