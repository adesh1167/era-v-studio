import crypto from "node:crypto";
import "dotenv/config";
import express, { type Request, type Response } from "express";
import { SHARED_VERSION, TargetAspectRatioSchema } from "@retro-studio/shared";
import { workerConfig } from "./config";
import { annotateTemplateFromR2 } from "./services/annotator";
import { reconcileStaleJobs } from "./services/firebase";
import { invalidateManifestCache } from "./services/manifestCache";
import { processJob } from "./services/pipeline";

const app = express();
app.use(express.json({ limit: "1mb" }));

function verifyWorkerSecret(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) {
    return false;
  }
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({
    status: "ok",
    service: "retro-openworld-worker",
    sharedVersion: SHARED_VERSION,
    mockMode: workerConfig.aiMockMode,
  });
});

app.post("/process-job", async (req: Request, res: Response) => {
  if (!workerConfig.workerSharedSecret) {
    res.status(503).json({ error: "WORKER_SHARED_SECRET is not configured." });
    return;
  }

  const secretHeader = req.header("x-worker-secret");
  if (!verifyWorkerSecret(secretHeader, workerConfig.workerSharedSecret)) {
    res.status(401).json({ error: "Unauthorized worker request." });
    return;
  }

  const jobId =
    typeof req.body?.jobId === "string" ? req.body.jobId.trim() : "";
  if (!jobId) {
    res.status(400).json({ error: "Request body must include a valid jobId." });
    return;
  }

  const syncMode = !workerConfig.workerAsyncResponse || req.query.sync === "true";

  if (!syncMode) {
    res.status(202).json({
      accepted: true,
      jobId,
      status: "queued",
    });

    void processJob(jobId).catch((err) => {
      console.error(`[worker] Unhandled error in async job ${jobId}:`, err);
    });
    return;
  }

  await processJob(jobId);
  res.status(200).json({
    completed: true,
    jobId,
  });
});

app.post("/admin/annotate-template", async (req: Request, res: Response) => {
  if (!workerConfig.workerSharedSecret) {
    res.status(503).json({ error: "WORKER_SHARED_SECRET is not configured." });
    return;
  }

  const secretHeader = req.header("x-worker-secret");
  if (!verifyWorkerSecret(secretHeader, workerConfig.workerSharedSecret)) {
    res.status(401).json({ error: "Unauthorized worker request." });
    return;
  }

  const templateId =
    typeof req.body?.templateId === "string" ? req.body.templateId.trim() : "";
  const role =
    req.body?.role === "base" || req.body?.role === "destination"
      ? (req.body.role as "base" | "destination")
      : null;
  const sourceR2Key =
    typeof req.body?.sourceR2Key === "string"
      ? req.body.sourceR2Key.trim()
      : "";
  const ratioParsed = TargetAspectRatioSchema.safeParse(
    req.body?.defaultAspectRatio
  );

  if (!templateId || !role || !sourceR2Key) {
    res.status(400).json({
      error: "templateId, role ('base'|'destination'), and sourceR2Key are required.",
    });
    return;
  }

  try {
    const result = await annotateTemplateFromR2({
      templateId,
      role,
      sourceR2Key,
      ...(ratioParsed.success ? { defaultAspectRatio: ratioParsed.data } : {}),
    });
    invalidateManifestCache();
    res.status(200).json(result);
  } catch (error) {
    console.error("[worker] Single-template annotation failed:", error);
    res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : "Template annotation failed on worker.",
    });
  }
});

app.post("/admin/cache/invalidate", (req: Request, res: Response) => {
  if (!workerConfig.workerSharedSecret) {
    res.status(503).json({ error: "WORKER_SHARED_SECRET is not configured." });
    return;
  }

  const secretHeader = req.header("x-worker-secret");
  if (!verifyWorkerSecret(secretHeader, workerConfig.workerSharedSecret)) {
    res.status(401).json({ error: "Unauthorized worker request." });
    return;
  }

  invalidateManifestCache();
  res.status(200).json({ invalidated: true });
});

app.listen(workerConfig.port, "0.0.0.0", () => {
  console.log(
    `Worker listening on port ${workerConfig.port} (AI_MOCK_MODE=${workerConfig.aiMockMode})`
  );

  void reconcileStaleJobs().catch((err) => {
    console.error("[worker] Initial stale job sweep failed:", err);
  });

  setInterval(() => {
    void reconcileStaleJobs().catch((err) => {
      console.error("[worker] Periodic stale job sweep failed:", err);
    });
  }, 5 * 60 * 1000).unref();
});
