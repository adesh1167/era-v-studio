import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import { checkR2ObjectExists } from "@/lib/r2-downloads";
import { getSystemRuntimeSettings } from "@/lib/systemSettings";
import {
  dispatchJobToWorker,
  extractDispatchDiagnostics,
  getWorkerConfig,
} from "@/lib/workerDispatch";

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

  let reason = "Manual support retry";
  try {
    const body = (await req.json()) as { reason?: unknown };
    if (typeof body?.reason === "string" && body.reason.trim()) {
      reason = body.reason.trim().slice(0, 300);
    }
  } catch {
    // Optional JSON body
  }

  const runtimeSettings = await getSystemRuntimeSettings({ bypassCache: true });
  if (runtimeSettings.pauseJobDispatch) {
    return NextResponse.json(
      { error: "Job dispatch is currently paused via system kill switch." },
      { status: 503 }
    );
  }

  const workerCfg = getWorkerConfig();
  if (!workerCfg) {
    return NextResponse.json(
      { error: "Generation worker is not configured." },
      { status: 503 }
    );
  }

  const db = getAdminDb();
  const jobRef = db.collection("jobs").doc(jobId);

  try {
    const snap = await jobRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Job not found." }, { status: 404 });
    }

    const jobData = snap.data() ?? {};
    const currentStatus = String(jobData.status ?? "");
    if (currentStatus !== "failed") {
      return NextResponse.json(
        {
          error: `Only failed jobs can be retried (current status: ${currentStatus}).`,
        },
        { status: 409 }
      );
    }

    const rawImageKey = String(jobData.rawImageKey ?? "").trim();
    const rawSelfieKey2 =
      typeof jobData.rawSelfieKey2 === "string"
        ? jobData.rawSelfieKey2.trim()
        : "";

    const [selfie1Exists, selfie2Exists] = await Promise.all([
      checkR2ObjectExists(rawImageKey),
      rawSelfieKey2 ? checkR2ObjectExists(rawSelfieKey2) : Promise.resolve(true),
    ]);

    if (!selfie1Exists || !selfie2Exists) {
      return NextResponse.json(
        {
          error:
            "Raw upload has expired from R2 (24h TTL) and cannot be retried. Issue a credit refund instead.",
        },
        { status: 410 }
      );
    }

    const nowIso = new Date().toISOString();
    await jobRef.update({
      status: "queued",
      progress: 5,
      errorMessage: null,
      updatedAt: nowIso,
    });

    try {
      await dispatchJobToWorker(
        workerCfg.workerUrl,
        workerCfg.workerSecret,
        jobId
      );
    } catch (dispatchError) {
      console.error(
        `[admin/jobs/${jobId}/retry] Worker dispatch failed:`,
        extractDispatchDiagnostics(dispatchError)
      );
      await jobRef.update({
        status: "failed",
        errorMessage: "Admin retry dispatch to media worker failed.",
        updatedAt: new Date().toISOString(),
      });
      return NextResponse.json(
        { error: "Failed to dispatch retried job to worker." },
        { status: 502 }
      );
    }

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "job.retry",
      targetType: "job",
      targetId: jobId,
      reason,
      before: {
        status: currentStatus,
        errorMessage: jobData.errorMessage ?? null,
      },
      after: {
        status: "queued",
        userId: jobData.userId ?? null,
        refunded: Boolean(jobData.refunded),
      },
    });

    return NextResponse.json({
      jobId,
      status: "queued",
    });
  } catch (error) {
    console.error(`[admin/jobs/${jobId}/retry] Failed:`, error);
    return NextResponse.json(
      { error: "Unable to retry job." },
      { status: 500 }
    );
  }
}
