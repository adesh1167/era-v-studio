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
    };
  }
}

export class MockVideoProvider implements VideoProvider {
  public readonly name = "mock:ffmpeg-video";

  async generateVideo(
    input: VideoGenerationInput
  ): Promise<VideoGenerationResult> {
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
    };
  }
}
