import { fal } from "@fal-ai/client";
import type { TargetAspectRatio } from "@retro-studio/shared";
import { workerConfig } from "../config";
import type {
  ImageGenerationInput,
  ImageGenerationResult,
  ImageProvider,
  VideoGenerationInput,
  VideoGenerationResult,
  VideoProvider,
} from "./types";

export class ModerationRejectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModerationRejectionError";
  }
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
  imageCount: number
): string {
  const trimmed = prompt.trim();
  if (imageCount < 2) {
    return trimmed;
  }

  const lower = trimmed.toLowerCase();
  const hasFullSkinSync =
    lower.includes("forearm") ||
    (lower.includes("skin tone") && lower.includes("hand"));

  if (hasFullSkinSync) {
    return trimmed;
  }

  const identityRefs =
    imageCount >= 3 ? "@image2 and @image3" : "@image2";
  const isAdditionPrompt =
    lower.includes("adding") ||
    lower.includes("insert") ||
    lower.includes("flanking") ||
    lower.includes("four ") ||
    lower.includes("five ");

  if (isAdditionPrompt) {
    return `${trimmed} Keep every original character and background landmark from @image1 100% present and unchanged, using ${identityRefs} strictly for head/facial likeness, hair, and consistent skin tone across every exposed face, neck, forearm, wrist, and hand.`;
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
      ? enforceFluxEditGuardrails(input.prompt, orderedImageUrls.length)
      : input.prompt;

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

    try {
      const result = await fal.subscribe(this.model, {
        input: payload,
        logs: false,
      });

      const url = extractImageUrl(result.data);
      if (!url) {
        throw new Error(
          `fal.ai image model (${this.model}) returned no output image URL.`
        );
      }

      return {
        remoteUrl: url,
        contentType: "image/png",
      };
    } catch (error) {
      if (isModerationError(error)) {
        throw new ModerationRejectionError(
          "Your photo or scene request could not pass visual safety checks. Credits have been refunded."
        );
      }
      throw error;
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

    try {
      const result = await fal.subscribe(this.model, {
        input: payload,
        logs: false,
      });

      const url = extractVideoUrl(result.data);
      if (!url) {
        throw new Error(
          `fal.ai video model (${this.model}) returned no output video URL.`
        );
      }

      return {
        remoteUrl: url,
        contentType: "video/mp4",
      };
    } catch (error) {
      if (isModerationError(error)) {
        throw new ModerationRejectionError(
          "Video generation was declined by upstream safety filters. Your credits have been automatically refunded."
        );
      }
      throw error;
    }
  }
}
