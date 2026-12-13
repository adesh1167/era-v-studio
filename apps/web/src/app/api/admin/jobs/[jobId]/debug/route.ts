import { NextRequest, NextResponse } from "next/server";
import type { AdminJobDebugResponse, JobDebugTrace } from "@retro-studio/shared";
import { verifyAdminRequest } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";

export async function GET(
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

  try {
    const db = getAdminDb();
    const docRef = db.collection("debug_job_traces").doc(jobId);

    const [latestSnap, runsSnap] = await Promise.all([
      docRef.get(),
      docRef.collection("runs").orderBy("startedAt", "desc").limit(10).get(),
    ]);

    const latest = latestSnap.exists
      ? (latestSnap.data() as JobDebugTrace)
      : null;
    const previousRuns = runsSnap.docs.map(
      (doc) => doc.data() as JobDebugTrace
    );

    const response: AdminJobDebugResponse = {
      jobId,
      latest,
      previousRuns,
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error(`[admin/jobs/${jobId}/debug] Failed:`, error);
    return NextResponse.json(
      { error: "Unable to load job debug trace." },
      { status: 500 }
    );
  }
}
