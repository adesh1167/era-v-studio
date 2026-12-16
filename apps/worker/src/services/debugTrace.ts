import crypto from "node:crypto";
import {
  SHARED_VERSION,
  type AnnotationDebugTrace,
  type DebugStageEvent,
  type GenerationJob,
  type ImageGenerationDebugCall,
  type JobDebugTrace,
  type PostProcessingDebugTrace,
  type PreparedImageDebugInfo,
  type PromptDirectorDebugTrace,
  type RetroTemplate,
  type SerializedDebugError,
  type TemplateAssetAnnotation,
  type VideoGenerationDebugCall,
} from "@retro-studio/shared";
import { workerConfig } from "../config";
import { getAdminDb } from "./firebase";

const MAX_STRING_LENGTH = 50_000;
const MAX_ARRAY_LENGTH = 200;
const MAX_DEPTH = 10;
const FIRESTORE_BUDGET_BYTES = 850_000;

export function serializeDebugError(error: unknown): SerializedDebugError {
  if (error instanceof Error) {
    const errObj = error as unknown as Record<string, unknown>;
    const serialized: SerializedDebugError = {
      name: error.name || "Error",
      message: error.message || "Unknown error",
      ...(error.stack ? { stack: error.stack } : {}),
    };

    const status =
      typeof errObj.status === "number"
        ? errObj.status
        : typeof errObj.statusCode === "number"
          ? errObj.statusCode
          : undefined;
    if (status !== undefined) {
      serialized.status = status;
    }

    if (typeof errObj.code === "string" || typeof errObj.code === "number") {
      serialized.code = String(errObj.code);
    }

    if (errObj.body !== undefined) {
      serialized.body = sanitizeForFirestore(errObj.body, 0);
    } else if (errObj.response !== undefined) {
      serialized.body = sanitizeForFirestore(errObj.response, 0);
    }

    if (errObj.cause !== undefined) {
      serialized.cause =
        errObj.cause instanceof Error
          ? `${errObj.cause.name}: ${errObj.cause.message}`
          : typeof errObj.cause === "string"
            ? errObj.cause
            : JSON.stringify(sanitizeForFirestore(errObj.cause, 0));
    }

    return serialized;
  }

  if (typeof error === "string") {
    return {
      name: "Error",
      message: error,
    };
  }

  return {
    name: "NonError",
    message:
      typeof error === "object" && error !== null
        ? JSON.stringify(sanitizeForFirestore(error, 0))
        : String(error),
  };
}

export function sanitizeForFirestore(value: unknown, depth = 0): unknown {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    if (typeof value === "number" && !Number.isFinite(value)) {
      return String(value);
    }
    return value;
  }
  if (typeof value === "string") {
    if (value.length > MAX_STRING_LENGTH) {
      return `${value.slice(0, MAX_STRING_LENGTH)}\n...[TRUNCATED ${value.length - MAX_STRING_LENGTH} chars]`;
    }
    return value;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return `[Buffer ${value.byteLength} bytes]`;
  }
  if (depth >= MAX_DEPTH) {
    return "[Max depth reached]";
  }

  if (Array.isArray(value)) {
    const sliced =
      value.length > MAX_ARRAY_LENGTH ? value.slice(0, MAX_ARRAY_LENGTH) : value;
    const mapped = sliced
      .map((item) => sanitizeForFirestore(item, depth + 1))
      .filter((item) => item !== undefined);
    if (value.length > MAX_ARRAY_LENGTH) {
      mapped.push(`[TRUNCATED ${value.length - MAX_ARRAY_LENGTH} array items]`);
    }
    return mapped;
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (typeof entry === "function" || typeof entry === "symbol") {
        continue;
      }
      const cleaned = sanitizeForFirestore(entry, depth + 1);
      if (cleaned !== undefined) {
        out[key] = cleaned;
      }
    }
    return out;
  }

  return String(value);
}

function fitWithinFirestoreBudget(
  doc: Record<string, unknown>
): Record<string, unknown> {
  const byteSize = (obj: unknown) =>
    Buffer.byteLength(JSON.stringify(obj), "utf8");

  if (byteSize(doc) <= FIRESTORE_BUDGET_BYTES) {
    return doc;
  }

  const trimmed = structuredClone(doc) as Record<string, unknown>;

  const trimRawResponses = (listKey: string) => {
    const list = trimmed[listKey];
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (item && typeof item === "object" && "rawResponse" in item) {
        (item as Record<string, unknown>).rawResponse =
          "[TRUNCATED to fit Firestore 1 MiB budget]";
      }
    }
  };

  trimRawResponses("imageGeneration");
  if (byteSize(trimmed) <= FIRESTORE_BUDGET_BYTES) {
    return trimmed;
  }

  trimRawResponses("videoGeneration");
  if (byteSize(trimmed) <= FIRESTORE_BUDGET_BYTES) {
    return trimmed;
  }

  const promptDirector = trimmed.promptDirector;
  if (
    promptDirector &&
    typeof promptDirector === "object" &&
    "systemPrompt" in promptDirector
  ) {
    (promptDirector as Record<string, unknown>).systemPrompt =
      "[TRUNCATED to fit Firestore 1 MiB budget]";
  }
  if (byteSize(trimmed) <= FIRESTORE_BUDGET_BYTES) {
    return trimmed;
  }

  if (typeof trimmed.systemPrompt === "string") {
    trimmed.systemPrompt = "[TRUNCATED to fit Firestore 1 MiB budget]";
  }
  if (byteSize(trimmed) <= FIRESTORE_BUDGET_BYTES) {
    return trimmed;
  }

  if (typeof trimmed.rawResponseText === "string") {
    trimmed.rawResponseText = `${trimmed.rawResponseText.slice(0, 8_000)}\n...[TRUNCATED to fit Firestore budget]`;
  }
  if (
    promptDirector &&
    typeof promptDirector === "object" &&
    typeof (promptDirector as Record<string, unknown>).rawResponseText === "string"
  ) {
    const raw = (promptDirector as Record<string, unknown>)
      .rawResponseText as string;
    (promptDirector as Record<string, unknown>).rawResponseText =
      `${raw.slice(0, 8_000)}\n...[TRUNCATED to fit Firestore budget]`;
  }

  return trimmed;
}

export class JobDebugTracer {
  private readonly enabled: boolean;
  private readonly startedAtMs: number;
  private trace: JobDebugTrace;

  constructor(params: { job: GenerationJob; enabled?: boolean }) {
    this.enabled = params.enabled ?? workerConfig.enableDebugTraces;
    this.startedAtMs = Date.now();
    const nowIso = new Date(this.startedAtMs).toISOString();
    const runId = `run_${this.startedAtMs}_${crypto.randomBytes(3).toString("hex")}`;

    this.trace = {
      jobId: params.job.id,
      runId,
      attemptNumber: 1,
      userId: params.job.userId,
      userEmail: params.job.userEmail,
      templateId: params.job.templateId,
      outputType: params.job.outputType,
      dryRun: Boolean(params.job.dryRun),
      status: "running",
      currentStage: "claimed",
      startedAt: nowIso,
      updatedAt: nowIso,
      runtimeConfig: {
        aiMockMode: workerConfig.aiMockMode,
        geminiDirectorModel: workerConfig.geminiDirectorModel,
        falImageModel: workerConfig.falImageModel,
        falImageAdditionModel: workerConfig.falImageAdditionModel,
        falVideoModel: workerConfig.falVideoModel,
        falVideoResolution: workerConfig.falVideoResolution,
        enablePreviewWatermark: workerConfig.enablePreviewWatermark,
        hasRetroAudioUrl: Boolean(workerConfig.retroAudioUrl),
        sharedVersion: SHARED_VERSION,
      },
      jobSnapshot: sanitizeForFirestore(params.job) as Record<string, unknown>,
      imagePrep: [],
      imageGeneration: [],
      videoGeneration: [],
      outputs: {
        outputUrls: [],
      },
      events: [
        {
          stage: "claimed",
          status: "started",
          timestamp: nowIso,
        },
      ],
    };
  }

  async init(): Promise<void> {
    if (!this.enabled) {
      return;
    }

    try {
      const db = getAdminDb();
      const docRef = db.collection("debug_job_traces").doc(this.trace.jobId);
      const existingSnap = await docRef.get();

      if (existingSnap.exists) {
        const existingData = existingSnap.data() ?? {};
        const prevRunId =
          typeof existingData.runId === "string" && existingData.runId.trim()
            ? existingData.runId.trim()
            : `run_prev_${Date.now()}`;
        const prevAttempt =
          typeof existingData.attemptNumber === "number" &&
          Number.isFinite(existingData.attemptNumber)
            ? existingData.attemptNumber
            : 1;

        await docRef.collection("runs").doc(prevRunId).set(existingData);
        this.trace.attemptNumber = prevAttempt + 1;
      }

      await this.flush();
    } catch (err) {
      console.warn(
        `[debugTrace] Failed to initialize debug trace for job ${this.trace.jobId}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  setStage(stage: string): void {
    this.trace.currentStage = stage;
    this.trace.updatedAt = new Date().toISOString();
  }

  addEvent(event: DebugStageEvent): void {
    this.trace.events.push(event);
    this.trace.updatedAt = new Date().toISOString();
  }

  setTemplateContext(
    template: RetroTemplate,
    baseAnnotation?: TemplateAssetAnnotation,
    destinationAnnotation?: TemplateAssetAnnotation,
    baseMasterBufferBytes?: number
  ): void {
    const { annotations: _omitAnnotations, ...templateFields } = template;
    void _omitAnnotations;
    this.trace.templateSnapshot = sanitizeForFirestore(
      templateFields
    ) as Record<string, unknown>;
    this.trace.annotationsSnapshot = {
      base: baseAnnotation ?? null,
      destination: destinationAnnotation ?? null,
      ...(baseMasterBufferBytes !== undefined
        ? { baseMasterBufferBytes }
        : {}),
    };
    this.trace.updatedAt = new Date().toISOString();
  }

  addImagePrep(info: PreparedImageDebugInfo): void {
    this.trace.imagePrep.push(info);
    this.trace.updatedAt = new Date().toISOString();
  }

  setPromptDirector(trace: PromptDirectorDebugTrace): void {
    this.trace.promptDirector = trace;
    this.trace.updatedAt = new Date().toISOString();
  }

  addImageGenerationCall(call: ImageGenerationDebugCall): void {
    this.trace.imageGeneration.push(call);
    this.trace.updatedAt = new Date().toISOString();
  }

  addVideoGenerationCall(call: VideoGenerationDebugCall): void {
    this.trace.videoGeneration.push(call);
    this.trace.updatedAt = new Date().toISOString();
  }

  setPostProcessing(trace: PostProcessingDebugTrace): void {
    this.trace.postProcessing = trace;
    this.trace.updatedAt = new Date().toISOString();
  }

  setOutputs(outputs: {
    outputUrls: string[];
    thumbnailUrl?: string;
    heroImageUrl?: string;
  }): void {
    this.trace.outputs = outputs;
    this.trace.updatedAt = new Date().toISOString();
  }

  setRefundResult(refund: { refunded: boolean; creditsRefunded: number }): void {
    this.trace.refundResult = refund;
    this.trace.updatedAt = new Date().toISOString();
  }

  markCompleted(): void {
    const completedAt = new Date().toISOString();
    this.trace.status = "completed";
    this.trace.currentStage = "completed";
    this.trace.completedAt = completedAt;
    this.trace.updatedAt = completedAt;
    this.trace.totalDurationMs = Date.now() - this.startedAtMs;
    this.trace.events.push({
      stage: "completed",
      status: "completed",
      timestamp: completedAt,
      durationMs: this.trace.totalDurationMs,
    });
  }

  markFailed(failedStage: string, error: unknown): void {
    const nowIso = new Date().toISOString();
    const serialized = serializeDebugError(error);
    this.trace.status = "failed";
    this.trace.currentStage = failedStage;
    this.trace.failedStage = failedStage;
    this.trace.error = serialized;
    this.trace.updatedAt = nowIso;
    this.trace.totalDurationMs = Date.now() - this.startedAtMs;
    this.trace.events.push({
      stage: failedStage,
      status: "failed",
      timestamp: nowIso,
      durationMs: this.trace.totalDurationMs,
      details: {
        errorName: serialized.name,
        errorMessage: serialized.message,
      },
    });
  }

  async flush(): Promise<void> {
    if (!this.enabled) {
      return;
    }

    try {
      this.trace.updatedAt = new Date().toISOString();
      const sanitized = sanitizeForFirestore(this.trace) as Record<
        string,
        unknown
      >;
      const fitted = fitWithinFirestoreBudget(sanitized);
      await getAdminDb()
        .collection("debug_job_traces")
        .doc(this.trace.jobId)
        .set(fitted);
    } catch (err) {
      console.warn(
        `[debugTrace] Failed to flush debug trace for job ${this.trace.jobId}:`,
        err instanceof Error ? err.message : err
      );
    }
  }
}

export async function saveAnnotationDebugTrace(
  trace: AnnotationDebugTrace
): Promise<void> {
  if (!workerConfig.enableDebugTraces) {
    return;
  }

  try {
    const sanitized = sanitizeForFirestore(trace) as Record<string, unknown>;
    const fitted = fitWithinFirestoreBudget(sanitized);
    await getAdminDb()
      .collection("debug_annotation_traces")
      .doc(trace.traceId)
      .set(fitted);
  } catch (err) {
    console.warn(
      `[debugTrace] Failed to save annotation debug trace ${trace.traceId}:`,
      err instanceof Error ? err.message : err
    );
  }
}
