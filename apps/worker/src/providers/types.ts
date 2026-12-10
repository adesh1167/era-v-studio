import type { TargetAspectRatio } from "@retro-studio/shared";

export interface ImageGenerationInput {
  referenceImageUrl: string;
  imageUrls?: string[];
  prompt: string;
  negativePrompt: string;
  variationIndex: number;
  seed?: number;
  targetAspectRatio?: TargetAspectRatio;
  workDir: string;
  gradientFrom: string;
  gradientTo: string;
  accentHex: string;
}

export interface ImageGenerationResult {
  localFilePath?: string;
  remoteUrl?: string;
  contentType: string;
}

export interface VideoGenerationInput {
  imageUrl: string;
  startImageUrl?: string;
  referenceImageUrls?: string[];
  prompt: string;
  durationSeconds: 5 | 10;
  resolution?: string;
  targetAspectRatio?: TargetAspectRatio;
  clipIndex: number;
  workDir: string;
  gradientFrom: string;
  gradientTo: string;
}

export interface VideoGenerationResult {
  localFilePath?: string;
  remoteUrl?: string;
  contentType: string;
}

export interface ImageProvider {
  readonly name: string;
  generateImage(input: ImageGenerationInput): Promise<ImageGenerationResult>;
}

export interface VideoProvider {
  readonly name: string;
  generateVideo(input: VideoGenerationInput): Promise<VideoGenerationResult>;
}
