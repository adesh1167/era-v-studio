import type {
  CharacterPlacementAction,
  TargetAspectRatio,
} from "@retro-studio/shared";

export interface ImageGenerationInput {
  referenceImageUrl: string;
  imageUrls?: string[];
  prompt: string;
  negativePrompt: string;
  variationIndex: number;
  seed?: number;
  targetAspectRatio?: TargetAspectRatio;
  baseImageDimensions?: { width: number; height: number };
  placementAction?: CharacterPlacementAction;
  expectedTotalPeople?: number;
  frozenCastCount?: number;
  workDir: string;
  gradientFrom: string;
  gradientTo: string;
  accentHex: string;
}

export interface ImageGenerationDebugMetadata {
  provider: string;
  model: string;
  directorPrompt: string;
  finalPrompt: string;
  guardrailApplied: boolean;
  requestPayload: Record<string, unknown>;
  falRequestId?: string | null;
  rawResponse?: unknown;
  latencyMs: number;
}

export interface VideoGenerationDebugMetadata {
  provider: string;
  model: string;
  requestPayload: Record<string, unknown>;
  falRequestId?: string | null;
  rawResponse?: unknown;
  latencyMs: number;
}

export interface ProviderErrorWithDebug extends Error {
  providerDebug?: ImageGenerationDebugMetadata | VideoGenerationDebugMetadata;
}

export interface ImageGenerationResult {
  localFilePath?: string;
  remoteUrl?: string;
  contentType: string;
  debug?: ImageGenerationDebugMetadata;
}

export interface VideoGenerationInput {
  imageUrl: string;
  startImageUrl?: string;
  referenceImageUrls?: string[];
  prompt: string;
  durationSeconds: 5 | 10;
  resolution?: string;
  targetAspectRatio?: TargetAspectRatio;
  baseImageDimensions?: { width: number; height: number };
  clipIndex: number;
  workDir: string;
  gradientFrom: string;
  gradientTo: string;
}

export interface VideoGenerationResult {
  localFilePath?: string;
  remoteUrl?: string;
  contentType: string;
  debug?: VideoGenerationDebugMetadata;
}

export interface ImageProvider {
  readonly name: string;
  generateImage(input: ImageGenerationInput): Promise<ImageGenerationResult>;
}

export interface VideoProvider {
  readonly name: string;
  generateVideo(input: VideoGenerationInput): Promise<VideoGenerationResult>;
}
