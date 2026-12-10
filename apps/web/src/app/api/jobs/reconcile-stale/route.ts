import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";

const DEFAULT_STALE_JOB_TIMEOUT_MS = 10 * 60 * 1000;
const STALE_STATUSES = new Set([
  "queued",
  "generating_image",
  "generating_video",
  "post_processing",
]);
const STALE_JOB_ERROR_MESSAGE =
  "This render timed out after the worker became unavailable. Your credits have been automatically refunded.";

function getStaleJobTimeoutMs(): number {
  const parsed = Number.parseInt(
    process.env.STALE_JOB_TIMEOUT_MS ?? "",
    10
  );
  if (!Number.isFinite(parsed)) {
    return DEFAULT_STALE_JOB_TIMEOUT_MS;
  }
  return Math.min(3_600_000, Math.max(60_000, parsed));
}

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

export async function POST(req: NextRequest) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return NextResponse.json(
      { error: "Invalid or expired session token." },
      { status: 401 }
    );
  }

  if (!decoded) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const adminDb = getAdminDb();
  const timeoutMs = getStaleJobTimeoutMs();
  const nowMs = Date.now();

  const snapshot = await adminDb
    .collection("jobs")
    .where("userId", "==", decoded.uid)
    .get();

  const staleIds: string[] = [];
  for (const docSnap of snapshot.docs) {
    const data = docSnap.data() ?? {};
    const status = String(data.status ?? "");
    if (!STALE_STATUSES.has(status)) {
      continue;
    }

    const updatedMs = parseTimestampMs(data.updatedAt);
    const createdMs = parseTimestampMs(data.createdAt);
    const anchorMs = Number.isFinite(updatedMs) ? updatedMs : createdMs;

    if (Number.isFinite(anchorMs) && nowMs - anchorMs >= timeoutMs) {
      staleIds.push(docSnap.id);
    }
  }

  let reconciledCount = 0;
  let refundedCredits = 0;
  const reconciledJobIds: string[] = [];

  for (const jobId of staleIds) {
    const jobRef = adminDb.collection("jobs").doc(jobId);
    const userRef = adminDb.collection("users").doc(decoded.uid);

    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(jobRef);
      if (!snap.exists) {
        return { reconciled: false, credits: 0 };
      }

      const data = snap.data() ?? {};
      const status = String(data.status ?? "");
      if (!STALE_STATUSES.has(status)) {
        return { reconciled: false, credits: 0 };
      }

      const updatedMs = parseTimestampMs(data.updatedAt);
      const createdMs = parseTimestampMs(data.createdAt);
      const anchorMs = Number.isFinite(updatedMs) ? updatedMs : createdMs;
      if (!Number.isFinite(anchorMs) || Date.now() - anchorMs < timeoutMs) {
        return { reconciled: false, credits: 0 };
      }

      const alreadyRefunded = Boolean(data.refunded);
      const creditsCharged =
        typeof data.creditsCharged === "number" ? data.creditsCharged : 0;
      const nowIso = new Date().toISOString();

      if (!alreadyRefunded && creditsCharged > 0) {
        tx.update(userRef, {
          credits: FieldValue.increment(creditsCharged),
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.update(jobRef, {
          status: "failed",
          errorMessage: STALE_JOB_ERROR_MESSAGE,
          refunded: true,
          updatedAt: nowIso,
        });
        return { reconciled: true, credits: creditsCharged };
      }

      tx.update(jobRef, {
        status: "failed",
        errorMessage: STALE_JOB_ERROR_MESSAGE,
        updatedAt: nowIso,
      });
      return { reconciled: true, credits: 0 };
    });

    if (result.reconciled) {
      reconciledCount += 1;
      refundedCredits += result.credits;
      reconciledJobIds.push(jobId);
    }
  }

  return NextResponse.json({
    reconciledCount,
    refundedCredits,
    reconciledJobIds,
  });
}
