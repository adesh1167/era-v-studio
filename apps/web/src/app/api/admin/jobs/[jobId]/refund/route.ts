import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  getSupportCreditGrantCap,
  verifyAdminRequest,
  writeAdminAuditLog,
} from "@/lib/adminAuth";
import { IN_PROGRESS_STATUSES } from "@/lib/adminSerializers";
import { getAdminDb } from "@/lib/firebase/admin";
import type { JobStatus } from "@retro-studio/shared";

class JobNotFoundError extends Error {}
class SupportRefundCapError extends Error {
  constructor(public readonly cap: number) {
    super(`Support role refund cap is ${cap} credits.`);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const auth = await verifyAdminRequest(req, ["super_admin", "support"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { jobId: rawJobId } = await context.params;
  const jobId = rawJobId.trim();
  if (!jobId) {
    return NextResponse.json({ error: "Job ID is required." }, { status: 400 });
  }

  let reason = "Manual support refund";
  try {
    const body = (await req.json()) as { reason?: unknown };
    if (typeof body?.reason === "string" && body.reason.trim()) {
      reason = body.reason.trim().slice(0, 300);
    }
  } catch {
    // Optional JSON body
  }

  const db = getAdminDb();
  const jobRef = db.collection("jobs").doc(jobId);
  const supportCap = getSupportCreditGrantCap();

  try {
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(jobRef);
      if (!snap.exists) {
        throw new JobNotFoundError();
      }

      const data = snap.data() ?? {};
      const userId = String(data.userId ?? "").trim();
      const status = String(data.status ?? "queued") as JobStatus;
      const creditsCharged =
        typeof data.creditsCharged === "number" ? data.creditsCharged : 0;
      const previousRefundedCredits =
        typeof data.creditsRefunded === "number" ? data.creditsRefunded : 0;
      const remainingRefundable = Math.max(
        0,
        creditsCharged - previousRefundedCredits
      );

      if (data.refunded || remainingRefundable <= 0) {
        return {
          refunded: false,
          alreadyRefunded: true,
          creditsRefunded: 0,
          userId,
          previousStatus: status,
        };
      }

      if (auth.admin.role === "support" && remainingRefundable > supportCap) {
        throw new SupportRefundCapError(supportCap);
      }

      const nowIso = new Date().toISOString();
      const userRef = db.collection("users").doc(userId);
      const userSnap = userId ? await tx.get(userRef) : null;

      if (userSnap?.exists && remainingRefundable > 0) {
        tx.update(userRef, {
          credits: FieldValue.increment(remainingRefundable),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const nextStatus = IN_PROGRESS_STATUSES.has(status) ? "failed" : status;
      tx.update(jobRef, {
        refunded: true,
        creditsRefunded: previousRefundedCredits + remainingRefundable,
        status: nextStatus,
        ...(IN_PROGRESS_STATUSES.has(status)
          ? { errorMessage: "Refunded and cancelled by support." }
          : {}),
        updatedAt: nowIso,
      });

      return {
        refunded: true,
        alreadyRefunded: false,
        creditsRefunded: remainingRefundable,
        userId,
        previousStatus: status,
      };
    });

    if (result.refunded) {
      await writeAdminAuditLog({
        admin: auth.admin,
        action: "job.refund",
        targetType: "job",
        targetId: jobId,
        reason,
        before: { status: result.previousStatus, refunded: false },
        after: {
          refunded: true,
          creditsRefunded: result.creditsRefunded,
          userId: result.userId,
        },
      });
    }

    return NextResponse.json({
      jobId,
      ...result,
    });
  } catch (error) {
    if (error instanceof JobNotFoundError) {
      return NextResponse.json({ error: "Job not found." }, { status: 404 });
    }
    if (error instanceof SupportRefundCapError) {
      return NextResponse.json(
        {
          error: `Support role cannot refund more than ${error.cap} credits per job.`,
        },
        { status: 403 }
      );
    }
    console.error(`[admin/jobs/${jobId}/refund] Failed:`, error);
    return NextResponse.json(
      { error: "Unable to refund job." },
      { status: 500 }
    );
  }
}
