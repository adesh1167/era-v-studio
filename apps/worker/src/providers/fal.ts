import { fal } from "@fal-ai/client";
import {
  inferAspectRatioFromDimensions,
  type CharacterPlacementAction,
  type TargetAspectRatio,
} from "@retro-studio/shared";
import { workerConfig } from "../config";
import type {
  ImageGenerationDebugMetadata,
  ImageGenerationInput,
  ImageGenerationResult,
  ImageProvider,
  ProviderErrorWithDebug,
  VideoGenerationDebugMetadata,
  VideoGenerationInput,
  VideoGenerationResult,
  VideoProvider,
} from "./types";

export class ModerationRejectionError extends Error {
  public providerDebug?:
    | ImageGenerationDebugMetadata
    | VideoGenerationDebugMetadata;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ModerationRejectionError";
  }
}

function attachProviderDebug(
  error: unknown,
  debug: ImageGenerationDebugMetadata | VideoGenerationDebugMetadata
): Error {
  const errObj: ProviderErrorWithDebug =
    error instanceof Error
      ? (error as ProviderErrorWithDebug)
      : new Error(String(error));
  errObj.providerDebug = debug;
  return errObj;
}

function configureFal(): void {
  if (!workerConfig.falKey) {
    throw new Error(
      "FAL_KEY is not configured. Set FAL_KEY or enable AI_MOCK_MODE=true."
    );
  }
  fal.config({
    credentials: workerConfig.falKey,
  });
}

function computeUnder1MpDimensions(width: number, height: number): {
  width: number;
  height: number;
} {
  const maxPixels = 1_000_000;
  const maxEdge = 1344;
  const scale = Math.min(
    1,
    Math.sqrt(maxPixels / (width * height)),
    maxEdge / Math.max(width, height)
  );
  const roundTo16 = (n: number) => Math.max(256, Math.round((n * scale) / 16) * 16);
  return {
    width: roundTo16(width),
    height: roundTo16(height),
  };
}

function getFluxImageDimensions(
  aspectRatio?: TargetAspectRatio,
  baseDimensions?: { width: number; height: number },
  isEditEndpoint = false
): {
  width: number;
  height: number;
} {
  if (
    isEditEndpoint &&
    (!aspectRatio || aspectRatio === "auto") &&
    baseDimensions &&
    baseDimensions.width > 0 &&
    baseDimensions.height > 0
  ) {
    return computeUnder1MpDimensions(
      baseDimensions.width,
      baseDimensions.height
    );
  }

  switch (aspectRatio) {
    case "auto":
      if (
        baseDimensions &&
        baseDimensions.width > 0 &&
        baseDimensions.height > 0
      ) {
        return computeUnder1MpDimensions(
          baseDimensions.width,
          baseDimensions.height
        );
      }
      return { width: 896, height: 1120 };
    case "1:1":
      return { width: 960, height: 960 };
    case "5:4":
      return { width: 1120, height: 896 };
    case "3:4":
      return { width: 864, height: 1152 };
    case "4:3":
      return { width: 1152, height: 864 };
    case "2:3":
      return { width: 800, height: 1200 };
    case "3:2":
      return { width: 1200, height: 800 };
    case "9:16":
      return { width: 720, height: 1280 };
    case "16:9":
      return { width: 1280, height: 720 };
    case "21:9":
      return { width: 1344, height: 576 };
    case "4:5":
    default:
      return { width: 896, height: 1120 };
  }
}

function isModerationError(error: unknown): boolean {
  const raw =
    error instanceof Error
      ? `${error.name} ${error.message} ${JSON.stringify(error)}`
      : String(error);
  const normalized = raw.toLowerCase();
  if (
    normalized.includes("literal_error") ||
    normalized.includes("validation_error") ||
    normalized.includes("extra_forbidden")
  ) {
    return false;
  }
  return (
    normalized.includes("content_policy") ||
    normalized.includes("moderation") ||
    normalized.includes("safety") ||
    normalized.includes("nsfw") ||
    normalized.includes("prohibited") ||
    normalized.includes("422")
  );
}

function extractImageContentType(
  data: unknown,
  fallback: string
): string {
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.images) && obj.images.length > 0) {
      const first = obj.images[0] as Record<string, unknown> | undefined;
      if (first && typeof first.content_type === "string" && first.content_type.trim()) {
        return first.content_type.trim();
      }
    }
    if (obj.image && typeof obj.image === "object") {
      const img = obj.image as Record<string, unknown>;
      if (typeof img.content_type === "string" && img.content_type.trim()) {
        return img.content_type.trim();
      }
    }
  }
  return fallback;
}

export function resolveNanoBananaAspectRatio(
  targetAspectRatio?: TargetAspectRatio,
  baseDimensions?: { width: number; height: number }
): TargetAspectRatio {
  if (
    baseDimensions &&
    baseDimensions.width > 0 &&
    baseDimensions.height > 0
  ) {
    return inferAspectRatioFromDimensions(
      baseDimensions.width,
      baseDimensions.height
    );
  }
  if (targetAspectRatio && targetAspectRatio !== "auto") {
    return targetAspectRatio;
  }
  return "auto";
}

function extractImageUrl(data: unknown): string | null {
  if (!data || typeof data !== "object") {
    return null;
  }
  const obj = data as Record<string, unknown>;
  if (Array.isArray(obj.images) && obj.images.length > 0) {
    const first = obj.images[0] as Record<string, unknown> | undefined;
    if (first && typeof first.url === "string") {
      return first.url;
    }
  }
  if (obj.image && typeof obj.image === "object") {
    const img = obj.image as Record<string, unknown>;
    if (typeof img.url === "string") {
      return img.url;
    }
  }
  return null;
}

function extractVideoUrl(data: unknown): string | null {
  if (!data || typeof data !== "object") {
    return null;
  }
  const obj = data as Record<string, unknown>;
  if (obj.video && typeof obj.video === "object") {
    const video = obj.video as Record<string, unknown>;
    if (typeof video.url === "string") {
      return video.url;
    }
  }
  if (Array.isArray(obj.videos) && obj.videos.length > 0) {
    const first = obj.videos[0] as Record<string, unknown> | undefined;
    if (first && typeof first.url === "string") {
      return first.url;
    }
  }
  return null;
}

export function adaptPromptForModel(
  prompt: string,
  isNanoBanana: boolean
): string {
  if (!isNanoBanana) {
    return prompt;
  }
  const ordinals: Record<string, string> = {
    "1": "first image",
    "2": "second image",
    "3": "third image",
    "4": "fourth image",
  };
  return prompt.replace(
    /(?:\bthe\s+)?@image([1-9]\d*)\b/gi,
    (_match, indexStr: string, offset: number, fullStr: string) => {
      const ordinal = ordinals[indexStr];
      if (!ordinal) {
        return `image ${indexStr}`;
      }
      const prefix = fullStr.slice(0, offset);
      const atSentenceStart =
        offset === 0 || /(?:^|[.!?]\s+|\n\s*)$/.test(prefix);
      return `${atSentenceStart ? "The" : "the"} ${ordinal}`;
    }
  );
}

function enforceFluxEditGuardrails(
  prompt: string,
  imageCount: number,
  options?: {
    placementAction?: CharacterPlacementAction;
    expectedTotalPeople?: number;
    frozenCastCount?: number;
  }
): string {
  const trimmed = prompt.trim();
  if (imageCount < 2) {
    return trimmed;
  }

  const lower = trimmed.toLowerCase();
  const identityRefs =
    imageCount >= 3 ? "@image2 and @image3" : "@image2";

  const isAdditionMode = options?.placementAction === "add";

  if (isAdditionMode) {
    const hasAdditionContract =
      trimmed.includes("CRITICAL: Render") ||
      (lower.includes("@image2") &&
        (lower.includes("distinct") ||
          lower.includes("side-by-side") ||
          lower.includes("original") ||
          lower.includes("same framing") ||
          lower.includes("clearly visible") ||
          lower.includes("fully in frame") ||
          lower.includes("exact background")));
    if (hasAdditionContract) {
      return trimmed;
    }

    const totalClause =
      options?.expectedTotalPeople && options.expectedTotalPeople > 0
        ? `all ${options.expectedTotalPeople} distinct people`
        : "every original subject plus the newly added person(s)";
    const frozenClause =
      options?.frozenCastCount && options.frozenCastCount > 0
        ? `all ${options.frozenCastCount} original @image1 subjects`
        : "every original subject from @image1";

    return `${trimmed} Render ${totalClause} clearly separated side-by-side, preserving ${frozenClause} and @image1's setting intact, using ${identityRefs} strictly for the newly added person(s)' exact face, hairstyle, and natural skin tone.`;
  }

  const hasIdentityLock =
    (lower.includes("@image1") && lower.includes("@image2")) ||
    lower.includes("skin tone") ||
    lower.includes("likeness");

  if (hasIdentityLock) {
    return trimmed;
  }

  return `${trimmed} Keep @image1's exact framing, poses, non-target subjects, and setting intact while preserving the exact face, hairstyle, and natural skin tone of ${identityRefs}.`;
}

export class FalImageProvider implements ImageProvider {
  public readonly name: string;

  constructor(private readonly model = workerConfig.falImageModel) {
    this.name = `fal:${model}`;
  }

  async generateImage(
    input: ImageGenerationInput
  ): Promise<ImageGenerationResult> {
    configureFal();

    const seed = input.seed ?? 10000 + input.variationIndex * 997;
    const isEditEndpoint = this.model.includes("/edit");
    const isNanoBananaEndpoint = this.model.includes("nano-banana");
    const imageSize = getFluxImageDimensions(
      input.targetAspectRatio,
      input.baseImageDimensions,
      isEditEndpoint
    );
    const orderedImageUrls =
      input.imageUrls && input.imageUrls.length > 0
        ? input.imageUrls
        : [input.referenceImageUrl];

    const guardedPrompt =
      isEditEndpoint && !isNanoBananaEndpoint
        ? enforceFluxEditGuardrails(input.prompt, orderedImageUrls.length, {
            placementAction: input.placementAction,
            expectedTotalPeople: input.expectedTotalPeople,
            frozenCastCount: input.frozenCastCount,
          })
        : input.prompt;
    const finalPrompt = adaptPromptForModel(guardedPrompt, isNanoBananaEndpoint);
    const guardrailApplied = finalPrompt !== input.prompt.trim();

    const outputFormat = workerConfig.falImageOutputFormat;
    const defaultNanoBananaContentType =
      outputFormat === "jpeg"
        ? "image/jpeg"
        : outputFormat === "webp"
          ? "image/webp"
          : "image/png";
    const nanoBananaAspectRatio = resolveNanoBananaAspectRatio(
      input.targetAspectRatio,
      input.baseImageDimensions
    );

    const payload: Record<string, unknown> = isNanoBananaEndpoint
      ? {
          prompt: finalPrompt,
          aspect_ratio: nanoBananaAspectRatio,
          output_format: outputFormat,
          thinking_level: workerConfig.falImageThinkingLevel,
          image_urls: orderedImageUrls,
          ...(workerConfig.falImageAdditionResolution
            ? { resolution: workerConfig.falImageAdditionResolution }
            : {}),
        }
      : isEditEndpoint
        ? {
            image_urls: orderedImageUrls,
            prompt: finalPrompt,
            seed,
            image_size: imageSize,
          }
        : {
            reference_image_url: orderedImageUrls[0],
            prompt: finalPrompt,
            negative_prompt: input.negativePrompt,
            seed,
            image_size: imageSize,
          };

    const startMs = Date.now();
    try {
      const result = await fal.subscribe(this.model, {
        input: payload,
        logs: false,
      });

      const latencyMs = Date.now() - startMs;
      const falRequestId =
        typeof result.requestId === "string" ? result.requestId : null;

      const url = extractImageUrl(result.data);
      if (!url) {
        throw attachProviderDebug(
          new Error(
            `fal.ai image model (${this.model}) returned no output image URL.`
          ),
          {
            provider: this.name,
            model: this.model,
            directorPrompt: input.prompt,
            finalPrompt,
            guardrailApplied,
            requestPayload: payload,
            falRequestId,
            rawResponse: result.data,
            latencyMs,
          }
        );
      }

      const fallbackContentType = isNanoBananaEndpoint
        ? defaultNanoBananaContentType
        : "image/png";
      return {
        remoteUrl: url,
        contentType: extractImageContentType(result.data, fallbackContentType),
        debug: {
          provider: this.name,
          model: this.model,
          directorPrompt: input.prompt,
          finalPrompt,
          guardrailApplied,
          requestPayload: payload,
          falRequestId,
          rawResponse: result.data,
          latencyMs,
        },
      };
    } catch (error) {
      const latencyMs = Date.now() - startMs;
      const baseDebug: ImageGenerationDebugMetadata = {
        provider: this.name,
        model: this.model,
        directorPrompt: input.prompt,
        finalPrompt,
        guardrailApplied,
        requestPayload: payload,
        falRequestId:
          error && typeof error === "object" && "requestId" in error
            ? String((error as { requestId?: unknown }).requestId ?? "") || null
            : null,
        latencyMs,
      };
      if (isModerationError(error)) {
        const modErr = new ModerationRejectionError(
          "Your photo or scene request could not pass visual safety checks. Credits have been refunded.",
          { cause: error }
        );
        modErr.providerDebug = baseDebug;
        throw modErr;
      }
      throw attachProviderDebug(error, baseDebug);
    }
  }
}

export type FalVideoAspectRatio =
  | "auto"
  | "16:9"
  | "9:16"
  | "1:1"
  | "4:3"
  | "3:4"
  | "21:9";

export type MinimaxH3AspectRatio =
  | "adaptive"
  | "21:9"
  | "16:9"
  | "4:3"
  | "1:1"
  | "3:4"
  | "9:16";

export type MinimaxH3Resolution = "480P" | "768P" | "1080P";

const FAL_VIDEO_SUPPORTED_ASPECT_RATIOS = new Set<FalVideoAspectRatio>([
  "auto",
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "3:4",
  "21:9",
]);

const MINIMAX_H3_SUPPORTED_ASPECT_RATIOS = new Set<MinimaxH3AspectRatio>([
  "adaptive",
  "21:9",
  "16:9",
  "4:3",
  "1:1",
  "3:4",
  "9:16",
]);

export function resolveFalVideoAspectRatio(
  targetAspectRatio?: TargetAspectRatio
): FalVideoAspectRatio {
  if (
    targetAspectRatio &&
    FAL_VIDEO_SUPPORTED_ASPECT_RATIOS.has(
      targetAspectRatio as FalVideoAspectRatio
    )
  ) {
    return targetAspectRatio as FalVideoAspectRatio;
  }
  return "auto";
}

export function resolveMinimaxH3AspectRatio(
  targetAspectRatio?: TargetAspectRatio
): MinimaxH3AspectRatio {
  if (
    targetAspectRatio &&
    MINIMAX_H3_SUPPORTED_ASPECT_RATIOS.has(
      targetAspectRatio as MinimaxH3AspectRatio
    )
  ) {
    return targetAspectRatio as MinimaxH3AspectRatio;
  }
  return "adaptive";
}

export function resolveMinimaxH3Resolution(
  resolution?: string
): MinimaxH3Resolution {
  const normalized = (resolution || "").trim().toUpperCase();
  if (normalized === "480P") {
    return "480P";
  }
  if (normalized === "1080P") {
    return "1080P";
  }
  return "768P";
}

export class FalVideoProvider implements VideoProvider {
  public readonly name: string;

  constructor(private readonly model = workerConfig.falVideoModel) {
    this.name = `fal:${model}`;
  }

  async generateVideo(
    input: VideoGenerationInput
  ): Promise<VideoGenerationResult> {
    configureFal();

    const startImageUrl = input.startImageUrl || input.imageUrl;
    const referenceUrls = (input.referenceImageUrls ?? [startImageUrl]).filter(
      (u) => typeof u === "string" && u.trim().length > 0
    );
    const resolution = input.resolution || workerConfig.falVideoResolution || "768P";

    const isMinimaxH3Endpoint =
      this.model.includes("minimax/h3-max") ||
      (this.model.includes("minimax/") &&
        this.model.includes("reference-to-video"));
    const isReferenceEndpoint = this.model.includes("reference-to-video");
    const videoAspectRatio = resolveFalVideoAspectRatio(
      input.targetAspectRatio
    );

    const minimaxPrompt = isMinimaxH3Endpoint
      ? input.prompt.replace(/@image([1-9]\d*)\b/gi, "Image $1")
      : input.prompt;

    const payload: Record<string, unknown> = isMinimaxH3Endpoint
      ? {
          prompt: minimaxPrompt,
          reference_image_urls: referenceUrls,
          image_url: startImageUrl,
          duration: input.durationSeconds,
          resolution: resolveMinimaxH3Resolution(resolution),
          aspect_ratio: resolveMinimaxH3AspectRatio(input.targetAspectRatio),
          prompt_expansion_mode: "disabled",
        }
      : isReferenceEndpoint
        ? {
            start_image_url: startImageUrl,
            image_urls: referenceUrls,
            prompt: input.prompt,
            duration: String(input.durationSeconds),
            resolution,
            aspect_ratio: videoAspectRatio,
          }
        : {
            image_url: startImageUrl,
            prompt: input.prompt,
            duration: String(input.durationSeconds),
            resolution,
          };

    const startMs = Date.now();
    try {
      const result = await fal.subscribe(this.model, {
        input: payload,
        logs: false,
      });

      const latencyMs = Date.now() - startMs;
      const falRequestId =
        typeof result.requestId === "string" ? result.requestId : null;

      const url = extractVideoUrl(result.data);
      if (!url) {
        throw attachProviderDebug(
          new Error(
            `fal.ai video model (${this.model}) returned no output video URL.`
          ),
          {
            provider: this.name,
            model: this.model,
            requestPayload: payload,
            falRequestId,
            rawResponse: result.data,
            latencyMs,
          }
        );
      }

      return {
        remoteUrl: url,
        contentType: "video/mp4",
        debug: {
          provider: this.name,
          model: this.model,
          requestPayload: payload,
          falRequestId,
          rawResponse: result.data,
          latencyMs,
        },
      };
    } catch (error) {
      const latencyMs = Date.now() - startMs;
      const baseDebug: VideoGenerationDebugMetadata = {
        provider: this.name,
        model: this.model,
        requestPayload: payload,
        falRequestId:
          error && typeof error === "object" && "requestId" in error
            ? String((error as { requestId?: unknown }).requestId ?? "") || null
            : null,
        latencyMs,
      };
      if (isModerationError(error)) {
        const modErr = new ModerationRejectionError(
          "Video generation was declined by upstream safety filters. Your credits have been automatically refunded.",
          { cause: error }
        );
        modErr.providerDebug = baseDebug;
        throw modErr;
      }
      throw attachProviderDebug(error, baseDebug);
    }
  }
}
