import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/adminAuth";
import {
  IN_PROGRESS_STATUSES,
  serializeAdminJob,
} from "@/lib/adminSerializers";
import { getAdminDb } from "@/lib/firebase/admin";

type JobFilter =
  | "all"
  | "stuck"
  | "failed_unrefunded"
  | "in_progress"
  | "failed"
  | "completed";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin", "support"]);
  if (!auth.ok) {
    return auth.response;
  }

  const filterParam = (req.nextUrl.searchParams.get("filter") ??
    "stuck") as JobFilter;
  const limitParam = Number.parseInt(
    req.nextUrl.searchParams.get("limit") ?? "60",
    10
  );
  const limit = Number.isFinite(limitParam)
    ? Math.min(200, Math.max(10, limitParam))
    : 60;

  try {
    const db = getAdminDb();
    const nowMs = Date.now();
    const snap = await db
      .collection("jobs")
      .orderBy("createdAt", "desc")
      .limit(200)
      .get();

    const allJobs = snap.docs.map((doc) =>
      serializeAdminJob(doc.id, doc.data(), nowMs)
    );

    const counts = {
      all: allJobs.length,
      stuck: 0,
      failed_unrefunded: 0,
      in_progress: 0,
      failed: 0,
      completed: 0,
    };

    for (const job of allJobs) {
      if (job.isStuck) counts.stuck += 1;
      if (job.status === "failed" && !job.refunded) {
        counts.failed_unrefunded += 1;
      }
      if (IN_PROGRESS_STATUSES.has(job.status)) counts.in_progress += 1;
      if (job.status === "failed") counts.failed += 1;
      if (job.status === "completed") counts.completed += 1;
    }

    const filtered = allJobs.filter((job) => {
      switch (filterParam) {
        case "stuck":
          return job.isStuck;
        case "failed_unrefunded":
          return job.status === "failed" && !job.refunded;
        case "in_progress":
          return IN_PROGRESS_STATUSES.has(job.status);
        case "failed":
          return job.status === "failed";
        case "completed":
          return job.status === "completed";
        case "all":
        default:
          return true;
      }
    });

    return NextResponse.json({
      jobs: filtered.slice(0, limit),
      counts,
      filter: filterParam,
    });
  } catch (error) {
    console.error("[admin/jobs] Failed to list jobs:", error);
    return NextResponse.json(
      { error: "Unable to load jobs queue." },
      { status: 500 }
    );
  }
}
