import { NextRequest, NextResponse } from "next/server";
import type { AdminOverviewData, AdminWorkerHealth } from "@retro-studio/shared";
import { verifyAdminRequest } from "@/lib/adminAuth";
import {
  IN_PROGRESS_STATUSES,
  serializeAdminJob,
  serializeAdminTransaction,
} from "@/lib/adminSerializers";
import { getAdminDb } from "@/lib/firebase/admin";
import { getSystemRuntimeSettings } from "@/lib/systemSettings";
import { getWorkerConfig } from "@/lib/workerDispatch";

async function pingWorkerHealth(): Promise<AdminWorkerHealth> {
  const workerCfg = getWorkerConfig();
  if (!workerCfg) {
    return {
      ok: false,
      latencyMs: 0,
      error: "WORKER_URL is not configured.",
    };
  }

  const startedAt = Date.now();
  try {
    const response = await fetch(`${workerCfg.workerUrl}/health`, {
      method: "GET",
      signal: AbortSignal.timeout(4_000),
      cache: "no-store",
    });
    const latencyMs = Date.now() - startedAt;

    if (!response.ok) {
      return {
        ok: false,
        latencyMs,
        error: `Worker health returned HTTP ${response.status}`,
      };
    }

    const body = (await response.json()) as {
      status?: string;
      mockMode?: boolean;
      sharedVersion?: string;
    };

    return {
      ok: body.status === "ok",
      status: body.status,
      mockMode: Boolean(body.mockMode),
      sharedVersion: body.sharedVersion,
      latencyMs,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error:
        error instanceof Error ? error.message : "Worker health request failed.",
    };
  }
}

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const db = getAdminDb();
    const nowMs = Date.now();
    const dayAgoMs = nowMs - 24 * 60 * 60 * 1000;
    const weekAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;

    const [jobsSnap, txSnap, workerHealth, systemSettings] = await Promise.all([
      db.collection("jobs").orderBy("createdAt", "desc").limit(200).get(),
      db.collection("transactions").orderBy("createdAt", "desc").limit(200).get(),
      pingWorkerHealth(),
      getSystemRuntimeSettings({ bypassCache: true }),
    ]);

    const jobs24h = {
      total: 0,
      queued: 0,
      inProgress: 0,
      completed: 0,
      failed: 0,
      refunded: 0,
      failureRatePct: 0,
    };
    let stuckJobsCount = 0;
    let failedUnrefundedCount = 0;

    for (const doc of jobsSnap.docs) {
      const job = serializeAdminJob(doc.id, doc.data(), nowMs);
      if (job.isStuck) {
        stuckJobsCount += 1;
      }
      if (job.status === "failed" && !job.refunded) {
        failedUnrefundedCount += 1;
      }

      const createdMs = Date.parse(job.createdAt);
      if (Number.isFinite(createdMs) && createdMs >= dayAgoMs) {
        jobs24h.total += 1;
        if (job.status === "queued") {
          jobs24h.queued += 1;
        }
        if (IN_PROGRESS_STATUSES.has(job.status)) {
          jobs24h.inProgress += 1;
        } else if (job.status === "completed") {
          jobs24h.completed += 1;
        } else if (job.status === "failed") {
          jobs24h.failed += 1;
        }
        if (job.refunded) {
          jobs24h.refunded += 1;
        }
      }
    }

    jobs24h.failureRatePct =
      jobs24h.total > 0
        ? Number(((jobs24h.failed / jobs24h.total) * 100).toFixed(1))
        : 0;

    const revenue24h = { usd: 0, ngn: 0, count: 0 };
    const revenue7d = { usd: 0, ngn: 0, count: 0 };
    let pendingTransactionsCount = 0;
    let stalePendingTransactionsCount = 0;

    for (const doc of txSnap.docs) {
      const tx = serializeAdminTransaction(doc.id, doc.data(), nowMs);
      const createdMs = Date.parse(tx.createdAt);

      if (tx.status === "pending") {
        pendingTransactionsCount += 1;
        if (Number.isFinite(createdMs) && nowMs - createdMs > 15 * 60 * 1000) {
          stalePendingTransactionsCount += 1;
        }
      }

      if (tx.status === "completed" && Number.isFinite(createdMs)) {
        if (createdMs >= weekAgoMs) {
          revenue7d.count += 1;
          if (tx.currency === "NGN") {
            revenue7d.ngn += tx.amount;
          } else {
            revenue7d.usd += tx.amount;
          }
        }
        if (createdMs >= dayAgoMs) {
          revenue24h.count += 1;
          if (tx.currency === "NGN") {
            revenue24h.ngn += tx.amount;
          } else {
            revenue24h.usd += tx.amount;
          }
        }
      }
    }

    revenue24h.usd = Number(revenue24h.usd.toFixed(2));
    revenue24h.ngn = Number(revenue24h.ngn.toFixed(2));
    revenue7d.usd = Number(revenue7d.usd.toFixed(2));
    revenue7d.ngn = Number(revenue7d.ngn.toFixed(2));

    const payload: AdminOverviewData = {
      jobs24h,
      stuckJobsCount,
      failedUnrefundedCount,
      revenue24h,
      revenue7d,
      pendingTransactionsCount,
      stalePendingTransactionsCount,
      workerHealth,
      systemSettings,
    };

    return NextResponse.json(payload);
  } catch (error) {
    console.error("[admin/overview] Failed to build overview:", error);
    return NextResponse.json(
      { error: "Unable to load admin overview." },
      { status: 500 }
    );
  }
}
