import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getTemplatePlacementConfig,
  type OutputType,
} from "@retro-studio/shared";
import { workerConfig } from "../config";
import { getLiveTemplateContext } from "./manifestCache";
import {
  FalImageProvider,
  FalVideoProvider,
  ModerationRejectionError,
} from "../providers/fal";
import { MockImageProvider, MockVideoProvider } from "../providers/mock";
import type { ImageProvider, VideoProvider } from "../providers/types";
import { withRetry } from "../utils/retry";
import { EmailService } from "./email";
import {
  extractLastFrame,
  extractPosterThumbnail,
  postProcessVideo,
} from "./ffmpeg";
import {
  claimJobForProcessing,
  markJobFailedAndRefund,
  updateJob,
} from "./firebase";
import { prepareImageForAi } from "./imagePrep";
import { directPrompts } from "./promptDirector";
import {
  downloadUrlToFile,
  getR2PublicUrl,
  uploadFileToR2,
} from "./r2";

const activeJobs = new Set<string>();
const emailService = new EmailService();

function createProviders(): {
  imageProvider: ImageProvider;
  videoProvider: VideoProvider;
} {
  if (workerConfig.aiMockMode) {
    return {
      imageProvider: new MockImageProvider(),
      videoProvider: new MockVideoProvider(),
    };
  }
  return {
    imageProvider: new FalImageProvider(),
    videoProvider: new FalVideoProvider(),
  };
}

function getClipDurations(outputType: OutputType): Array<5 | 10> {
  switch (outputType) {
    case "video_5s":
      return [5];
    case "video_10s":
      return [10];
    case "video_30s":
      return [10, 10, 10];
    default:
      return [];
  }
}

function isRetryableUpstreamError(error: unknown): boolean {
  return !(error instanceof ModerationRejectionError);
}

export async function processJob(jobId: string): Promise<void> {
  if (activeJobs.has(jobId)) {
    console.log(`[pipeline] Job ${jobId} is already running in this instance.`);
    return;
  }

  activeJobs.add(jobId);
  let workDir: string | null = null;

  try {
    const claim = await claimJobForProcessing(jobId);
    if (!claim.claimed) {
      console.log(
        `[pipeline] Skipping job ${jobId} (${claim.reason}${claim.status ? `: ${claim.status}` : ""}).`
      );
      return;
    }

    const job = claim.job;

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "retro-job-"));
    const liveContext = await getLiveTemplateContext(
      job.templateId,
      job.outputType
    );
    const template = liveContext.template;
    const baseAnnotation = liveContext.baseAnnotation;
    const destinationAnnotation = liveContext.destinationAnnotation;
    const targetAspectRatio =
      job.targetAspectRatio ?? liveContext.targetAspectRatio;
    const requestedSlot = job.requestedSlot ?? "auto";
    const placementAction =
      job.placementAction ??
      getTemplatePlacementConfig(template).defaultAction;
    const { imageProvider, videoProvider } = createProviders();

    const rawSelfie1Url = job.rawImageUrl || getR2PublicUrl(job.rawImageKey);
    const rawSelfie2Url =
      job.rawSelfieUrl2 ||
      (job.rawSelfieKey2 ? getR2PublicUrl(job.rawSelfieKey2) : undefined);

    console.log(
      `[pipeline] Starting job ${job.id} (${job.outputType}, placement=${placementAction}, aspect=${targetAspectRatio}, slot=${requestedSlot}) via ${imageProvider.name}`
    );

    // Step 0: Sharp <= 1 MP prep & Gemini Prompt Director gatekeeper

    let preparedSelfie1Url = rawSelfie1Url;
    let preparedSelfie1Buffer: Buffer | undefined;
    try {
      const prep1 = await prepareImageForAi({
        sourceUrl: rawSelfie1Url,
        userId: job.userId,
        jobId: job.id,
        label: "selfie1",
        workDir,
      });
      preparedSelfie1Url = prep1.publicUrl;
      preparedSelfie1Buffer = prep1.buffer;
    } catch (prepErr) {
      if (!workerConfig.aiMockMode) {
        throw prepErr;
      }
      console.warn(
        `[pipeline] Mock mode bypassing unreachable selfie1 prep for job ${job.id}.`
      );
    }

    let preparedSelfie2Url = rawSelfie2Url;
    let preparedSelfie2Buffer: Buffer | undefined;
    if (rawSelfie2Url) {
      try {
        const prep2 = await prepareImageForAi({
          sourceUrl: rawSelfie2Url,
          userId: job.userId,
          jobId: job.id,
          label: "selfie2",
          workDir,
        });
        preparedSelfie2Url = prep2.publicUrl;
        preparedSelfie2Buffer = prep2.buffer;
      } catch (prepErr) {
        if (!workerConfig.aiMockMode) {
          throw prepErr;
        }
        console.warn(
          `[pipeline] Mock mode bypassing unreachable selfie2 prep for job ${job.id}.`
        );
      }
    }

    const directorResult = await directPrompts({
      template,
      outputType: job.outputType,
      requestedSlot,
      placementAction,
      targetAspectRatio,
      baseAnnotation,
      templateBaseBuffer: liveContext.baseMasterBuffer,
      destinationAnnotation,
      selfie1Buffer: preparedSelfie1Buffer,
      selfie2Buffer: preparedSelfie2Buffer,
      hasSecondSelfie: Boolean(rawSelfie2Url),
    });

    if (!directorResult.validUpload) {
      throw new Error(
        directorResult.rejectionReason ||
          "Uploaded photo could not be verified. Please upload a clear front-facing portrait."
      );
    }

    await updateJob(job.id, {
      status: "generating_image",
      progress: 12,
      resolvedSlot: directorResult.resolvedSlot,
      targetAspectRatio,
    });

    // Ordered FLUX.2 image_urls: [templateMaster?, selfie1, selfie2?]
    const orderedFluxUrls = [
      baseAnnotation?.r2Url,
      preparedSelfie1Url,
      directorResult.resolvedSlot === "duo_both" ? preparedSelfie2Url : undefined,
    ].filter((u): u is string => Boolean(u && u.trim().length > 0));

    // Step 1: Stylized face-locked image generation
    if (job.outputType === "selfie_pack") {
      const outputUrls: string[] = [];
      const selfieProgressSteps = [25, 40, 55, 70, 85];

      for (let i = 0; i < 5; i++) {
        const prompt =
          directorResult.fluxPrompts[i] ?? directorResult.fluxPrompts[0];
        const generated = await withRetry(
          () =>
            imageProvider.generateImage({
              referenceImageUrl: preparedSelfie1Url,
              imageUrls: orderedFluxUrls,
              prompt,
              negativePrompt: template.negativePrompt,
              variationIndex: i,
              seed: 12000 + i * 733,
              targetAspectRatio,
              workDir: workDir!,
              gradientFrom: template.gradientFrom,
              gradientTo: template.gradientTo,
              accentHex: template.accentHex,
            }),
          {
            maxRetries: 2,
            baseDelayMs: 1200,
            label: `image-${i + 1}`,
            shouldRetry: isRetryableUpstreamError,
          }
        );

        const localPath =
          generated.localFilePath ?? path.join(workDir, `selfie-${i + 1}.png`);
        if (!generated.localFilePath && generated.remoteUrl) {
          await downloadUrlToFile(generated.remoteUrl, localPath);
        }

        const r2Key = `outputs/${job.userId}/${job.id}/selfie-${i + 1}.png`;
        const uploaded = await uploadFileToR2({
          key: r2Key,
          filePath: localPath,
          contentType: generated.contentType || "image/png",
        });
        outputUrls.push(uploaded.publicUrl);

        await updateJob(job.id, {
          progress: selfieProgressSteps[i] ?? 85,
        });
      }

      const completedAt = new Date().toISOString();
      await updateJob(job.id, {
        status: "completed",
        progress: 100,
        outputUrls,
        thumbnailUrl: outputUrls[0],
        completedAt,
      });

      await sendCompletionEmailSafely(
        job.userEmail,
        template.name,
        job.outputType,
        outputUrls[0]
      );
      return;
    }

    // Video jobs: generate 1 stylized hero image first
    const heroPrompt = directorResult.fluxPrompts[0];
    const heroResult = await withRetry(
      () =>
        imageProvider.generateImage({
          referenceImageUrl: preparedSelfie1Url,
          imageUrls: orderedFluxUrls,
          prompt: heroPrompt,
          negativePrompt: template.negativePrompt,
          variationIndex: 0,
          seed: 42424,
          targetAspectRatio,
          workDir: workDir!,
          gradientFrom: template.gradientFrom,
          gradientTo: template.gradientTo,
          accentHex: template.accentHex,
        }),
      {
        maxRetries: 2,
        baseDelayMs: 1200,
        label: "hero-image",
        shouldRetry: isRetryableUpstreamError,
      }
    );

    const heroLocalPath =
      heroResult.localFilePath ?? path.join(workDir, "hero.png");
    if (!heroResult.localFilePath && heroResult.remoteUrl) {
      await downloadUrlToFile(heroResult.remoteUrl, heroLocalPath);
    }

    const heroUpload = await uploadFileToR2({
      key: `outputs/${job.userId}/${job.id}/hero.png`,
      filePath: heroLocalPath,
      contentType: heroResult.contentType || "image/png",
    });

    await updateJob(job.id, {
      progress: 30,
    });

    // Step 2: Reference-to-Video generation (1 clip for 5s/10s, 3 chained clips for 30s)
    await updateJob(job.id, {
      status: "generating_video",
      progress: 35,
    });

    const clipDurations = getClipDurations(job.outputType);
    const videoPrompt =
      directorResult.klingPrompt || template.videoMotionPrompt;
    const clipPaths: string[] = [];
    let currentFrameUrl = heroUpload.publicUrl;

    for (let i = 0; i < clipDurations.length; i++) {
      const durationSeconds = clipDurations[i];
      // Ordered Kling image_urls: [startHeroOrFrame, destinationScene?, selfie1, selfie2?]
      const klingReferenceUrls = [
        currentFrameUrl,
        destinationAnnotation?.r2Url,
        preparedSelfie1Url,
        directorResult.resolvedSlot === "duo_both"
          ? preparedSelfie2Url
          : undefined,
      ].filter((u): u is string => Boolean(u && u.trim().length > 0));

      const videoResult = await withRetry(
        () =>
          videoProvider.generateVideo({
            imageUrl: currentFrameUrl,
            startImageUrl: currentFrameUrl,
            referenceImageUrls: klingReferenceUrls,
            prompt: videoPrompt,
            durationSeconds,
            resolution: workerConfig.falVideoResolution,
            targetAspectRatio,
            clipIndex: i,
            workDir: workDir!,
            gradientFrom: template.gradientFrom,
            gradientTo: template.gradientTo,
          }),
        {
          maxRetries: 2,
          baseDelayMs: 1500,
          label: `video-clip-${i + 1}`,
          shouldRetry: isRetryableUpstreamError,
        }
      );

      const localClipPath =
        videoResult.localFilePath ?? path.join(workDir, `clip-${i}.mp4`);
      if (!videoResult.localFilePath && videoResult.remoteUrl) {
        await downloadUrlToFile(videoResult.remoteUrl, localClipPath);
      }
      clipPaths.push(localClipPath);

      if (i < clipDurations.length - 1) {
        const lastFramePath = path.join(workDir, `last-frame-${i + 1}.jpg`);
        await extractLastFrame(localClipPath, lastFramePath);
        const frameUpload = await uploadFileToR2({
          key: `uploads/raw/${job.userId}/${job.id}-frame-${i + 1}.jpg`,
          filePath: lastFramePath,
          contentType: "image/jpeg",
          cacheControl: "private, max-age=86400",
        });
        currentFrameUrl = frameUpload.publicUrl;
      }

      const videoProgress =
        45 + Math.round(((i + 1) / clipDurations.length) * 30);
      await updateJob(job.id, {
        progress: videoProgress,
      });
    }

    // Step 3: FFmpeg post-processing (aspect ratio normalization + audio + optional watermark + faststart)
    await updateJob(job.id, {
      status: "post_processing",
      progress: 80,
    });

    let audioPath: string | null = null;
    if (workerConfig.retroAudioUrl) {
      const candidateAudioPath = path.join(workDir, "retro-audio.mp3");
      try {
        await downloadUrlToFile(workerConfig.retroAudioUrl, candidateAudioPath);
        audioPath = candidateAudioPath;
      } catch (audioErr) {
        console.warn(
          "[pipeline] Optional RETRO_AUDIO_URL download failed; continuing without background mix:",
          audioErr
        );
      }
    }

    const finalMp4Path = path.join(workDir, "final.mp4");
    await postProcessVideo({
      clipPaths,
      outputPath: finalMp4Path,
      aspectRatio: targetAspectRatio,
      audioPath,
      watermark: workerConfig.enablePreviewWatermark,
    });

    const posterPath = path.join(workDir, "thumbnail.jpg");
    await extractPosterThumbnail(finalMp4Path, posterPath);

    const [finalVideoUpload, posterUpload] = await Promise.all([
      uploadFileToR2({
        key: `outputs/${job.userId}/${job.id}/final.mp4`,
        filePath: finalMp4Path,
        contentType: "video/mp4",
      }),
      uploadFileToR2({
        key: `outputs/${job.userId}/${job.id}/thumbnail.jpg`,
        filePath: posterPath,
        contentType: "image/jpeg",
      }),
    ]);

    await updateJob(job.id, {
      progress: 92,
    });

    // Step 4: Mark completed & notify user
    const completedAt = new Date().toISOString();
    await updateJob(job.id, {
      status: "completed",
      progress: 100,
      outputUrls: [finalVideoUpload.publicUrl],
      thumbnailUrl: posterUpload.publicUrl,
      completedAt,
    });

    await sendCompletionEmailSafely(
      job.userEmail,
      template.name,
      job.outputType,
      finalVideoUpload.publicUrl
    );
  } catch (error) {
    const rawMessage =
      error instanceof Error ? error.message : "Worker pipeline execution failed";
    const safeMessage = rawMessage.slice(0, 400);
    console.error(`[pipeline] Job ${jobId} permanently failed:`, error);

    try {
      const refundResult = await markJobFailedAndRefund(jobId, safeMessage);
      console.log(
        `[pipeline] Job ${jobId} marked failed. Refunded: ${refundResult.refunded} (${refundResult.creditsRefunded} credits)`
      );
    } catch (refundError) {
      console.error(
        `[pipeline] Failed to mark/refund job ${jobId}:`,
        refundError
      );
    }
  } finally {
    activeJobs.delete(jobId);
    if (workDir) {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

async function sendCompletionEmailSafely(
  to: string,
  templateName: string,
  outputType: OutputType,
  primaryMediaUrl: string
): Promise<void> {
  try {
    await emailService.sendJobCompletedEmail({
      to,
      templateName,
      outputType,
      primaryMediaUrl,
    });
  } catch (emailErr) {
    console.warn(
      "[pipeline] Completion email delivery failed (job remains completed):",
      emailErr
    );
  }
}
