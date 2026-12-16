import type {
  DetectedFaceAnnotation,
  TargetAspectRatio,
  TemplateAssetAnnotation,
} from "./annotations";
import type { OutputType } from "./types";

export interface SerializedDebugError {
  name: string;
  message: string;
  stack?: string;
  status?: number;
  code?: string;
  body?: unknown;
  cause?: string;
}

export interface DebugStageEvent {
  stage: string;
  status: "started" | "completed" | "failed" | "skipped";
  timestamp: string;
  durationMs?: number;
  details?: Record<string, unknown>;
}

export interface PreparedImageDebugInfo {
  label: string;
  sourceUrl: string;
  preparedUrl?: string;
  r2Key?: string;
  width?: number;
  height?: number;
  bytes?: number;
  bypassedInMock?: boolean;
  error?: SerializedDebugError;
}

export interface PromptDirectorDebugTrace {
  model: string;
  temperature: number;
  mockMode: boolean;
  systemPrompt: string;
  attachedImages: Array<{ role: string; mimeType: string; bytes: number }>;
  contextPayload: Record<string, unknown>;
  placementDirective: string;
  targetFaces: DetectedFaceAnnotation[];
  frozenFaces: DetectedFaceAnnotation[];
  rawResponseText: string | null;
  parsedResult: {
    validUpload: boolean;
    rejectionReason: string | null;
    resolvedSlot: string;
    baseEditPrompt?: string;
    sunglassesTargetClause?: string | null;
    fluxPrompts: string[];
    styleEditPrompts?: string[];
    klingPrompt: string | null;
    klingPrompts?: string[];
  } | null;
  usageMetadata?: Record<string, unknown> | null;
  latencyMs: number;
  error?: SerializedDebugError;
}

export interface ImageGenerationDebugCall {
  kind: "selfie_pack" | "hero_image";
  variationIndex: number;
  attempt: number;
  provider: string;
  model: string;
  directorPrompt: string;
  finalPrompt: string;
  guardrailApplied: boolean;
  requestPayload: Record<string, unknown>;
  falRequestId?: string | null;
  rawResponse?: unknown;
  remoteUrl?: string | null;
  r2Key?: string | null;
  uploadedUrl?: string | null;
  latencyMs: number;
  error?: SerializedDebugError;
}

export interface VideoGenerationDebugCall {
  clipIndex: number;
  durationSeconds: 5 | 10;
  attempt: number;
  provider: string;
  model: string;
  requestPayload: Record<string, unknown>;
  falRequestId?: string | null;
  rawResponse?: unknown;
  remoteUrl?: string | null;
  extractedLastFrameUrl?: string | null;
  latencyMs: number;
  error?: SerializedDebugError;
}

export interface PostProcessingDebugTrace {
  clipCount: number;
  aspectRatio: TargetAspectRatio;
  retroAudioUrlConfigured: boolean;
  audioMixed: boolean;
  audioDownloadError?: string | null;
  watermarkEnabled: boolean;
  finalVideoUrl?: string;
  thumbnailUrl?: string;
  finalVideoBytes?: number;
  latencyMs: number;
  error?: SerializedDebugError;
}

export interface JobDebugTrace {
  jobId: string;
  runId: string;
  attemptNumber: number;
  userId: string;
  userEmail: string;
  templateId: string;
  outputType: OutputType;
  dryRun?: boolean;
  status: "queued" | "running" | "completed" | "failed" | "dispatch_failed";
  currentStage: string;
  failedStage?: string;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  totalDurationMs?: number;
  runtimeConfig: {
    aiMockMode: boolean;
    geminiDirectorModel: string;
    falImageModel: string;
    falImageAdditionModel?: string;
    falVideoModel: string;
    falVideoResolution: string;
    enablePreviewWatermark: boolean;
    hasRetroAudioUrl: boolean;
    sharedVersion: string;
  };
  jobSnapshot: Record<string, unknown>;
  templateSnapshot?: Record<string, unknown>;
  annotationsSnapshot?: {
    base: TemplateAssetAnnotation | null;
    destination: TemplateAssetAnnotation | null;
    baseMasterBufferBytes?: number;
  };
  imagePrep: PreparedImageDebugInfo[];
  promptDirector?: PromptDirectorDebugTrace;
  imageGeneration: ImageGenerationDebugCall[];
  videoGeneration: VideoGenerationDebugCall[];
  postProcessing?: PostProcessingDebugTrace;
  outputs: {
    outputUrls: string[];
    thumbnailUrl?: string;
    heroImageUrl?: string;
  };
  dispatchDiagnostics?: Record<string, unknown>;
  refundResult?: {
    refunded: boolean;
    creditsRefunded: number;
  };
  error?: SerializedDebugError;
  events: DebugStageEvent[];
}

export interface AnnotationDebugTrace {
  traceId: string;
  templateId: string;
  role: "base" | "destination";
  sourceR2Key: string;
  normalizedKey: string;
  r2Url?: string;
  sha256?: string;
  width?: number;
  height?: number;
  aspectRatio?: TargetAspectRatio;
  preparedBytes?: number;
  model: string;
  temperature: number;
  mockMode: boolean;
  systemPrompt: string;
  userPrompt: string;
  rawResponseText: string | null;
  parsedAnnotation?: TemplateAssetAnnotation;
  usageMetadata?: Record<string, unknown> | null;
  latencyMs: number;
  status: "completed" | "failed";
  error?: SerializedDebugError;
  createdAt: string;
}

export interface AdminJobDebugResponse {
  jobId: string;
  latest: JobDebugTrace | null;
  previousRuns: JobDebugTrace[];
}
