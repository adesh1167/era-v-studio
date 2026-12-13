import path from "node:path";
import {
  generateMockRetroImage,
  generateMockRetroVideo,
} from "../services/ffmpeg";
import type {
  ImageGenerationInput,
  ImageGenerationResult,
  ImageProvider,
  VideoGenerationInput,
  VideoGenerationResult,
  VideoProvider,
} from "./types";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockImageProvider implements ImageProvider {
  public readonly name = "mock:ffmpeg-image";

  async generateImage(
    input: ImageGenerationInput
  ): Promise<ImageGenerationResult> {
    const startMs = Date.now();
    await sleep(1200);
    const localFilePath = path.join(
      input.workDir,
      `mock-image-${input.variationIndex}.png`
    );

    await generateMockRetroImage(localFilePath, {
      gradientFrom: input.gradientFrom,
      gradientTo: input.gradientTo,
      accentHex: input.accentHex,
      variationIndex: input.variationIndex,
      aspectRatio: input.targetAspectRatio,
    });

    return {
      localFilePath,
      contentType: "image/png",
      debug: {
        provider: this.name,
        model: this.name,
        directorPrompt: input.prompt,
        finalPrompt: input.prompt,
        guardrailApplied: false,
        requestPayload: {
          image_urls: input.imageUrls ?? [input.referenceImageUrl],
          prompt: input.prompt,
          negative_prompt: input.negativePrompt,
          seed: input.seed ?? null,
          targetAspectRatio: input.targetAspectRatio ?? null,
          variationIndex: input.variationIndex,
        },
        falRequestId: null,
        rawResponse: { mock: true, localFilePath },
        latencyMs: Date.now() - startMs,
      },
    };
  }
}

export class MockVideoProvider implements VideoProvider {
  public readonly name = "mock:ffmpeg-video";

  async generateVideo(
    input: VideoGenerationInput
  ): Promise<VideoGenerationResult> {
    const startMs = Date.now();
    await sleep(2500);
    const localFilePath = path.join(
      input.workDir,
      `mock-clip-${input.clipIndex}.mp4`
    );

    await generateMockRetroVideo(localFilePath, {
      durationSeconds: input.durationSeconds,
      gradientFrom: input.gradientFrom,
      gradientTo: input.gradientTo,
      clipIndex: input.clipIndex,
      aspectRatio: input.targetAspectRatio,
    });

    return {
      localFilePath,
      contentType: "video/mp4",
      debug: {
        provider: this.name,
        model: this.name,
        requestPayload: {
          start_image_url: input.startImageUrl || input.imageUrl,
          image_urls: input.referenceImageUrls ?? [input.imageUrl],
          prompt: input.prompt,
          duration: String(input.durationSeconds),
          resolution: input.resolution ?? "720p",
          targetAspectRatio: input.targetAspectRatio ?? null,
          clipIndex: input.clipIndex,
        },
        falRequestId: null,
        rawResponse: { mock: true, localFilePath },
        latencyMs: Date.now() - startMs,
      },
    };
  }
}
