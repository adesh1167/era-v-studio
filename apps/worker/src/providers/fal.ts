import { fal } from "@fal-ai/client";
import type {
  CharacterPlacementAction,
  TargetAspectRatio,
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

function getFluxImageDimensions(aspectRatio?: TargetAspectRatio): {
  width: number;
  height: number;
} {
  switch (aspectRatio) {
    case "9:16":
      return { width: 720, height: 1280 };
    case "16:9":
      return { width: 1280, height: 720 };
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
  return (
    normalized.includes("content_policy") ||
    normalized.includes("moderation") ||
    normalized.includes("safety") ||
    normalized.includes("nsfw") ||
    normalized.includes("prohibited") ||
    normalized.includes("422")
  );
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
    const hasCountAndNoReplace =
      (lower.includes("zero duplication") || lower.includes("do not replace")) &&
      (lower.includes("skin tone") || lower.includes("forearm"));
    if (hasCountAndNoReplace) {
      return trimmed;
    }

    const totalClause =
      options?.expectedTotalPeople && options.expectedTotalPeople > 0
        ? `exactly ${options.expectedTotalPeople} distinct people total`
        : "every original character plus the newly added person(s)";
    const frozenClause =
      options?.frozenCastCount && options.frozenCastCount > 0
        ? `all ${options.frozenCastCount} original @image1 characters`
        : "every original character from @image1";

    return `${trimmed} CRITICAL: Render ${totalClause} with zero replacement and zero duplication—keep ${frozenClause} and the @image1 background landmarks 100% present and untouched, using ${identityRefs} strictly for the newly added person(s)' facial likeness, hair, and consistent skin tone in clean unbranded West Coast outfits.`;
  }

  const hasFullSkinSync =
    lower.includes("forearm") ||
    (lower.includes("skin tone") && lower.includes("hand"));

  if (hasFullSkinSync) {
    return trimmed;
  }

  return `${trimmed} Keep @image1's exact target outfit, all non-target companions, and background architecture unchanged, using ${identityRefs} strictly for head/facial likeness, hair, and consistent skin tone across every exposed face, neck, forearm, wrist, and hand.`;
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
    const imageSize = getFluxImageDimensions(input.targetAspectRatio);
    const orderedImageUrls =
      input.imageUrls && input.imageUrls.length > 0
        ? input.imageUrls
        : [input.referenceImageUrl];

    const finalPrompt = isEditEndpoint
      ? enforceFluxEditGuardrails(input.prompt, orderedImageUrls.length, {
          placementAction: input.placementAction,
          expectedTotalPeople: input.expectedTotalPeople,
          frozenCastCount: input.frozenCastCount,
        })
      : input.prompt;
    const guardrailApplied = finalPrompt !== input.prompt.trim();

    const payload: Record<string, unknown> = isEditEndpoint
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

      return {
        remoteUrl: url,
        contentType: "image/png",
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
    const resolution = input.resolution || workerConfig.falVideoResolution || "720p";

    const isReferenceEndpoint = this.model.includes("reference-to-video");
    const payload: Record<string, unknown> = isReferenceEndpoint
      ? {
          start_image_url: startImageUrl,
          image_urls: referenceUrls,
          prompt: input.prompt,
          duration: String(input.durationSeconds),
          resolution,
          ...(input.targetAspectRatio
            ? { aspect_ratio: input.targetAspectRatio }
            : {}),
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
