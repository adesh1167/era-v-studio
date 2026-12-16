import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import {
  FieldValue,
  getFirestore,
  type Firestore,
  type Transaction,
} from "firebase-admin/firestore";
import type { GenerationJob } from "@retro-studio/shared";

function getAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }

  const projectId =
    process.env.ADMIN_FIREBASE_PROJECT_ID?.trim() ||
    process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail =
    process.env.ADMIN_FIREBASE_CLIENT_EMAIL?.trim() ||
    process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = (
    process.env.ADMIN_FIREBASE_PRIVATE_KEY ??
    process.env.FIREBASE_PRIVATE_KEY
  )?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Firebase Admin SDK is not configured. Set ADMIN_FIREBASE_* or FIREBASE_* credentials."
    );
  }

  return initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
}

export function getAdminDb(): Firestore {
  return getFirestore(getAdminApp());
}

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

function mapDocToGenerationJob(
  id: string,
  data: Record<string, unknown>
): GenerationJob {
  return {
    id,
    userId: String(data.userId ?? ""),
    userEmail: String(data.userEmail ?? ""),
    templateId: String(data.templateId ?? ""),
    outputType: data.outputType as GenerationJob["outputType"],
    creditsCharged:
      typeof data.creditsCharged === "number" ? data.creditsCharged : 0,
    status: data.status as GenerationJob["status"],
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
    selectedFaceIds: Array.isArray(data.selectedFaceIds)
      ? data.selectedFaceIds.map((id) => String(id))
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
    ...(data.dryRunResult && typeof data.dryRunResult === "object"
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
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    completedAt: data.completedAt ? toIsoString(data.completedAt) : undefined,
  };
}

export async function getJobById(jobId: string): Promise<GenerationJob | null> {
  const snap = await getAdminDb().collection("jobs").doc(jobId).get();
  if (!snap.exists) {
    return null;
  }

  return mapDocToGenerationJob(snap.id, snap.data() ?? {});
}

export type ClaimJobResult =
  | { claimed: true; job: GenerationJob }
  | {
      claimed: false;
      reason: "not_found" | "finalized" | "already_claimed";
      status?: string;
    };

/**
 * Atomically transitions a `queued` job to `generating_image` (8%) so a late worker
 * invocation can never process a job that was already rolled back and refunded.
 */
export async function claimJobForProcessing(
  jobId: string
): Promise<ClaimJobResult> {
  const db = getAdminDb();
  const jobRef = db.collection("jobs").doc(jobId);

  return db.runTransaction(async (tx: Transaction) => {
    const snap = await tx.get(jobRef);
    if (!snap.exists) {
      return { claimed: false, reason: "not_found" };
    }

    const data = snap.data() ?? {};
    const status = String(data.status ?? "");
    const refunded = Boolean(data.refunded);

    if (status === "completed" || status === "failed" || refunded) {
      return { claimed: false, reason: "finalized", status };
    }

    if (status !== "queued") {
      return { claimed: false, reason: "already_claimed", status };
    }

    const nowIso = new Date().toISOString();
    tx.update(jobRef, {
      status: "generating_image",
      progress: 8,
      updatedAt: nowIso,
    });

    const mapped = mapDocToGenerationJob(snap.id, data);
    return {
      claimed: true,
      job: {
        ...mapped,
        status: "generating_image",
        progress: 8,
        updatedAt: nowIso,
      },
    };
  });
}

export async function updateJob(
  jobId: string,
  patch: Partial<GenerationJob>
): Promise<void> {
  const payload: Record<string, unknown> = {
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  for (const key of Object.keys(payload)) {
    if (payload[key] === undefined) {
      delete payload[key];
    }
  }

  await getAdminDb().collection("jobs").doc(jobId).update(payload);
}

/**
 * Atomically marks a job as failed and refunds deducted credits once (`refunded: true` guard).
 */
export async function markJobFailedAndRefund(
  jobId: string,
  errorMessage: string
): Promise<{ refunded: boolean; creditsRefunded: number }> {
  const db = getAdminDb();
  const jobRef = db.collection("jobs").doc(jobId);

  return db.runTransaction(async (tx: Transaction) => {
    const jobSnap = await tx.get(jobRef);
    if (!jobSnap.exists) {
      return { refunded: false, creditsRefunded: 0 };
    }

    const data = jobSnap.data() ?? {};
    const alreadyRefunded = Boolean(data.refunded);
    const creditsCharged =
      typeof data.creditsCharged === "number" ? data.creditsCharged : 0;
    const previousRefundedCredits =
      typeof data.creditsRefunded === "number" ? data.creditsRefunded : 0;
    const remainingRefundable = alreadyRefunded
      ? 0
      : Math.max(0, creditsCharged - previousRefundedCredits);
    const userId = typeof data.userId === "string" ? data.userId.trim() : "";

    const shouldRefund = remainingRefundable > 0 && Boolean(userId);
    const nowIso = new Date().toISOString();

    if (shouldRefund) {
      const userRef = db.collection("users").doc(userId);
      const userSnap = await tx.get(userRef);

      if (userSnap.exists) {
        tx.update(userRef, {
          credits: FieldValue.increment(remainingRefundable),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.set(userRef, {
          uid: userId,
          email: String(data.userEmail ?? ""),
          displayName: null,
          photoURL: null,
          credits: remainingRefundable,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      tx.update(jobRef, {
        status: "failed",
        errorMessage,
        refunded: true,
        creditsRefunded: previousRefundedCredits + remainingRefundable,
        updatedAt: nowIso,
      });

      return { refunded: true, creditsRefunded: remainingRefundable };
    }

    tx.update(jobRef, {
      status: "failed",
      errorMessage,
      updatedAt: nowIso,
    });

    return { refunded: false, creditsRefunded: 0 };
  });
}

/**
 * Atomically marks a job as completed and optionally issues a bounded partial credit refund
 * (e.g., 1 credit refunded when a 3-image pack completes with 2/3 images).
 */
export async function completeJobWithOptionalPartialRefund(params: {
  jobId: string;
  outputUrls: string[];
  thumbnailUrl?: string;
  completedAt: string;
  warningMessage?: string;
  partialRefundCredits?: number;
}): Promise<{ refunded: boolean; creditsRefunded: number }> {
  const db = getAdminDb();
  const jobRef = db.collection("jobs").doc(params.jobId);
  const requestedRefund = Math.max(
    0,
    Math.floor(params.partialRefundCredits ?? 0)
  );

  return db.runTransaction(async (tx: Transaction) => {
    const jobSnap = await tx.get(jobRef);
    if (!jobSnap.exists) {
      return { refunded: false, creditsRefunded: 0 };
    }

    const data = jobSnap.data() ?? {};
    const alreadyFullyRefunded = Boolean(data.refunded);
    const creditsCharged =
      typeof data.creditsCharged === "number" ? data.creditsCharged : 0;
    const previousRefundedCredits = alreadyFullyRefunded
      ? creditsCharged
      : typeof data.creditsRefunded === "number"
        ? data.creditsRefunded
        : 0;
    const remainingRefundable = Math.max(
      0,
      creditsCharged - previousRefundedCredits
    );
    const userId = typeof data.userId === "string" ? data.userId.trim() : "";
    const creditsToRefund = userId
      ? Math.min(requestedRefund, remainingRefundable)
      : 0;

    const nowIso = new Date().toISOString();

    if (creditsToRefund > 0) {
      const userRef = db.collection("users").doc(userId);
      const userSnap = await tx.get(userRef);

      if (userSnap.exists) {
        tx.update(userRef, {
          credits: FieldValue.increment(creditsToRefund),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.set(userRef, {
          uid: userId,
          email: String(data.userEmail ?? ""),
          displayName: null,
          photoURL: null,
          credits: creditsToRefund,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    const totalRefunded = previousRefundedCredits + creditsToRefund;
    const jobPatch: Record<string, unknown> = {
      status: "completed",
      progress: 100,
      outputUrls: params.outputUrls,
      completedAt: params.completedAt,
      updatedAt: nowIso,
    };
    if (params.thumbnailUrl !== undefined) {
      jobPatch.thumbnailUrl = params.thumbnailUrl;
    }
    if (params.warningMessage !== undefined) {
      jobPatch.warningMessage = params.warningMessage;
    }
    if (creditsToRefund > 0) {
      jobPatch.creditsRefunded = totalRefunded;
      if (creditsCharged > 0 && totalRefunded >= creditsCharged) {
        jobPatch.refunded = true;
      }
    }

    tx.update(jobRef, jobPatch);

    return {
      refunded: creditsToRefund > 0,
      creditsRefunded: creditsToRefund,
    };
  });
}

const DEFAULT_STALE_JOB_TIMEOUT_MS = 10 * 60 * 1000;
const STALE_JOB_ERROR_MESSAGE =
  "This render timed out after the worker became unavailable. Your credits have been automatically refunded.";

function parseTimestampMs(value: unknown): number {
  if (typeof value === "string") {
    return Date.parse(value);
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  return Number.NaN;
}

function resolveStaleJobTimeoutMs(overrideMs?: number): number {
  if (typeof overrideMs === "number" && Number.isFinite(overrideMs)) {
    return Math.min(3_600_000, Math.max(60_000, overrideMs));
  }
  const parsed = Number.parseInt(process.env.STALE_JOB_TIMEOUT_MS ?? "", 10);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_STALE_JOB_TIMEOUT_MS;
  }
  return Math.min(3_600_000, Math.max(60_000, parsed));
}

/**
 * Finds orphaned in-progress jobs older than `maxAgeMs` (default 10 minutes),
 * atomically marks them failed, and refunds credits once.
 */
export async function reconcileStaleJobs(
  maxAgeMs?: number
): Promise<{ reconciledCount: number; refundedCredits: number }> {
  const timeoutMs = resolveStaleJobTimeoutMs(maxAgeMs);
  const db = getAdminDb();

  const snapshot = await db
    .collection("jobs")
    .where("status", "in", [
      "queued",
      "generating_image",
      "generating_video",
      "post_processing",
    ])
    .get();

  const nowMs = Date.now();
  let reconciledCount = 0;
  let refundedCredits = 0;

  for (const docSnap of snapshot.docs) {
    const data = docSnap.data() ?? {};
    const updatedMs = parseTimestampMs(data.updatedAt);
    const createdMs = parseTimestampMs(data.createdAt);
    const anchorMs = Number.isFinite(updatedMs) ? updatedMs : createdMs;

    if (!Number.isFinite(anchorMs) || nowMs - anchorMs < timeoutMs) {
      continue;
    }

    const res = await markJobFailedAndRefund(
      docSnap.id,
      STALE_JOB_ERROR_MESSAGE
    );
    reconciledCount += 1;
    refundedCredits += res.creditsRefunded;
  }

  if (reconciledCount > 0) {
    console.log(
      `[worker] Reconciled ${reconciledCount} stale job(s), refunded ${refundedCredits} credit(s).`
    );
  }

  return { reconciledCount, refundedCredits };
}
