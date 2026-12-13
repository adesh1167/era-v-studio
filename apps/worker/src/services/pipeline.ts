import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getTemplatePlacementConfig,
  type ImageGenerationDebugCall,
  type OutputType,
  type VideoGenerationDebugCall,
} from "@retro-studio/shared";
import { workerConfig } from "../config";
import { getLiveTemplateContext } from "./manifestCache";
import {
  FalImageProvider,
  FalVideoProvider,
  ModerationRejectionError,
} from "../providers/fal";
import { MockImageProvider, MockVideoProvider } from "../providers/mock";
import type {
  ImageGenerationDebugMetadata,
  ImageProvider,
  ProviderErrorWithDebug,
  VideoGenerationDebugMetadata,
  VideoProvider,
} from "../providers/types";
import { withRetry } from "../utils/retry";
import {
  JobDebugTracer,
  serializeDebugError,
} from "./debugTrace";
import { EmailService } from "./email";
import {
  extractLastFrame,
  extractPosterThumbnail,
  postProcessVideo,
} from "./ffmpeg";
import {
  claimJobForProcessing,
  completeJobWithOptionalPartialRefund,
  markJobFailedAndRefund,
  updateJob,
} from "./firebase";
import {
  cropHeadPortraitForAddition,
  prepareImageForAi,
} from "./imagePrep";
import {
  directPromptsWithTrace,
  verifyAddedCastOutput,
  type ErrorWithDirectorTrace,
} from "./promptDirector";
import {
  downloadUrlToFile,
  getR2PublicUrl,
  uploadFileToR2,
} from "./r2";

const activeJobs = new Set<string>();
const emailService = new EmailService();

function createImageProvider(model?: string): ImageProvider {
  if (workerConfig.aiMockMode) {
    return new MockImageProvider();
  }
  return new FalImageProvider(model ?? workerConfig.falImageModel);
}

function createVideoProvider(): VideoProvider {
  if (workerConfig.aiMockMode) {
    return new MockVideoProvider();
  }
  return new FalVideoProvider();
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
  let tracer: JobDebugTracer | null = null;
  let currentStage = "claim";

  try {
    const claim = await claimJobForProcessing(jobId);
    if (!claim.claimed) {
      console.log(
        `[pipeline] Skipping job ${jobId} (${claim.reason}${claim.status ? `: ${claim.status}` : ""}).`
      );
      return;
    }

    const job = claim.job;
    tracer = new JobDebugTracer({ job, enabled: workerConfig.enableDebugTraces });
    await tracer.init();

    currentStage = "template_context";
    tracer.setStage(currentStage);
    const stageTemplateStart = Date.now();
    tracer.addEvent({
      stage: "template_context",
      status: "started",
      timestamp: new Date(stageTemplateStart).toISOString(),
    });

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
    const baseImageDimensions =
      baseAnnotation?.width && baseAnnotation?.height
        ? { width: baseAnnotation.width, height: baseAnnotation.height }
        : undefined;
    const requestedSlot = job.requestedSlot ?? "auto";
    const placementAction =
      job.placementAction ??
      getTemplatePlacementConfig(template).defaultAction;
    const videoProvider = createVideoProvider();

    tracer.setTemplateContext(
      template,
      baseAnnotation,
      destinationAnnotation,
      liveContext.baseMasterBuffer?.length
    );
    tracer.addEvent({
      stage: "template_context",
      status: "completed",
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - stageTemplateStart,
      details: {
        hasBaseAnnotation: Boolean(baseAnnotation),
        hasDestinationAnnotation: Boolean(destinationAnnotation),
        targetAspectRatio,
        placementAction,
      },
    });
    await tracer.flush();

    const rawSelfie1Url = job.rawImageUrl || getR2PublicUrl(job.rawImageKey);
    const rawSelfie2Url =
      job.rawSelfieUrl2 ||
      (job.rawSelfieKey2 ? getR2PublicUrl(job.rawSelfieKey2) : undefined);

    console.log(
      `[pipeline] Starting job ${job.id} (${job.outputType}, placement=${placementAction}, aspect=${targetAspectRatio}, slot=${requestedSlot})`
    );

    // Step 0: Sharp <= 1 MP prep & Gemini Prompt Director gatekeeper
    currentStage = "image_prep";
    tracer.setStage(currentStage);
    const stagePrepStart = Date.now();
    tracer.addEvent({
      stage: "image_prep",
      status: "started",
      timestamp: new Date(stagePrepStart).toISOString(),
    });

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
      tracer.addImagePrep({
        label: "selfie1",
        sourceUrl: rawSelfie1Url,
        preparedUrl: prep1.publicUrl,
        r2Key: prep1.r2Key,
        width: prep1.width,
        height: prep1.height,
        bytes: prep1.buffer.length,
      });
    } catch (prepErr) {
      if (!workerConfig.aiMockMode) {
        tracer.addImagePrep({
          label: "selfie1",
          sourceUrl: rawSelfie1Url,
          error: serializeDebugError(prepErr),
        });
        await tracer.flush();
        throw prepErr;
      }
      console.warn(
        `[pipeline] Mock mode bypassing unreachable selfie1 prep for job ${job.id}.`
      );
      tracer.addImagePrep({
        label: "selfie1",
        sourceUrl: rawSelfie1Url,
        bypassedInMock: true,
        error: serializeDebugError(prepErr),
      });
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
        tracer.addImagePrep({
          label: "selfie2",
          sourceUrl: rawSelfie2Url,
          preparedUrl: prep2.publicUrl,
          r2Key: prep2.r2Key,
          width: prep2.width,
          height: prep2.height,
          bytes: prep2.buffer.length,
        });
      } catch (prepErr) {
        if (!workerConfig.aiMockMode) {
          tracer.addImagePrep({
            label: "selfie2",
            sourceUrl: rawSelfie2Url,
            error: serializeDebugError(prepErr),
          });
          await tracer.flush();
          throw prepErr;
        }
        console.warn(
          `[pipeline] Mock mode bypassing unreachable selfie2 prep for job ${job.id}.`
        );
        tracer.addImagePrep({
          label: "selfie2",
          sourceUrl: rawSelfie2Url,
          bypassedInMock: true,
          error: serializeDebugError(prepErr),
        });
      }
    }

    tracer.addEvent({
      stage: "image_prep",
      status: "completed",
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - stagePrepStart,
    });
    await tracer.flush();

    currentStage = "prompt_director";
    tracer.setStage(currentStage);
    const stageDirectorStart = Date.now();
    tracer.addEvent({
      stage: "prompt_director",
      status: "started",
      timestamp: new Date(stageDirectorStart).toISOString(),
    });

    let directorResult;
    try {
      const directorWithTrace = await directPromptsWithTrace({
        template,
        outputType: job.outputType,
        requestedSlot,
        placementAction,
        selectedFaceIds: job.selectedFaceIds,
        targetAspectRatio,
        baseAnnotation,
        templateBaseBuffer: liveContext.baseMasterBuffer,
        destinationAnnotation,
        selfie1Buffer: preparedSelfie1Buffer,
        selfie2Buffer: preparedSelfie2Buffer,
        hasSecondSelfie: Boolean(rawSelfie2Url),
      });
      directorResult = directorWithTrace.result;
      tracer.setPromptDirector(directorWithTrace.trace);
    } catch (directorErr) {
      const maybeTrace = (directorErr as ErrorWithDirectorTrace).directorTrace;
      if (maybeTrace) {
        tracer.setPromptDirector(maybeTrace);
      }
      await tracer.flush();
      throw directorErr;
    }

    tracer.addEvent({
      stage: "prompt_director",
      status: directorResult.validUpload ? "completed" : "failed",
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - stageDirectorStart,
      details: {
        validUpload: directorResult.validUpload,
        resolvedSlot: directorResult.resolvedSlot,
        fluxPromptCount: directorResult.fluxPrompts.length,
        hasKlingPrompt: Boolean(directorResult.klingPrompt),
      },
    });
    await tracer.flush();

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

    const detectedFaces = baseAnnotation?.detectedFaces ?? [];
    const baseCharacterCount =
      detectedFaces.length > 0
        ? detectedFaces.length
        : (baseAnnotation?.replaceableSlots.length ?? 0);
    const addedCount = directorResult.resolvedSlot === "duo_both" ? 2 : 1;
    const expectedTotalPeople =
      placementAction === "add"
        ? baseCharacterCount + addedCount
        : baseCharacterCount;

    // Crop customer selfies tightly to head/hair/neck using the Director's face boxes
    // in BOTH Addition and Replacement modes when an R2 template master exists, so raw
    // selfie graphic shirts/logos and indoor backgrounds cannot bleed into FLUX.2.
    let fluxSelfie1Url = preparedSelfie1Url;
    let fluxSelfie2Url = preparedSelfie2Url;
    if (Boolean(baseAnnotation?.r2Url) && !workerConfig.aiMockMode) {
      if (preparedSelfie1Buffer && directorResult.selfie1FaceBox) {
        try {
          const headCrop1 = await cropHeadPortraitForAddition({
            sourceBuffer: preparedSelfie1Buffer,
            faceBox: directorResult.selfie1FaceBox,
            userId: job.userId,
            jobId: job.id,
            label: "selfie1",
            workDir,
          });
          if (headCrop1) {
            fluxSelfie1Url = headCrop1.publicUrl;
            tracer.addImagePrep({
              label: "selfie1_headcrop",
              sourceUrl: preparedSelfie1Url,
              preparedUrl: headCrop1.publicUrl,
              r2Key: headCrop1.r2Key,
              width: headCrop1.width,
              height: headCrop1.height,
              bytes: headCrop1.buffer.length,
            });
          }
        } catch (cropErr) {
          console.warn(
            `[pipeline] Non-fatal selfie1 head-crop failed for job ${job.id}:`,
            cropErr instanceof Error ? cropErr.message : cropErr
          );
        }
      }

      if (
        directorResult.resolvedSlot === "duo_both" &&
        preparedSelfie2Buffer &&
        directorResult.selfie2FaceBox
      ) {
        try {
          const headCrop2 = await cropHeadPortraitForAddition({
            sourceBuffer: preparedSelfie2Buffer,
            faceBox: directorResult.selfie2FaceBox,
            userId: job.userId,
            jobId: job.id,
            label: "selfie2",
            workDir,
          });
          if (headCrop2) {
            fluxSelfie2Url = headCrop2.publicUrl;
            tracer.addImagePrep({
              label: "selfie2_headcrop",
              sourceUrl: preparedSelfie2Url ?? rawSelfie2Url ?? "",
              preparedUrl: headCrop2.publicUrl,
              r2Key: headCrop2.r2Key,
              width: headCrop2.width,
              height: headCrop2.height,
              bytes: headCrop2.buffer.length,
            });
          }
        } catch (cropErr) {
          console.warn(
            `[pipeline] Non-fatal selfie2 head-crop failed for job ${job.id}:`,
            cropErr instanceof Error ? cropErr.message : cropErr
          );
        }
      }
      await tracer.flush();
    }

    // Ordered FLUX.2 image_urls: [templateMaster?, selfie1, selfie2?]
    const orderedFluxUrls = [
      baseAnnotation?.r2Url,
      fluxSelfie1Url,
      directorResult.resolvedSlot === "duo_both" ? fluxSelfie2Url : undefined,
    ].filter((u): u is string => Boolean(u && u.trim().length > 0));

    // Route Character Addition and Couples Mode (duo_both) to the dedicated
    // multi-subject/addition model (Nano Banana), keeping FLUX.2 for solo replacement.
    const useAdditionModel =
      placementAction === "add" || directorResult.resolvedSlot === "duo_both";
    const selectedImageModel = useAdditionModel
      ? workerConfig.falImageAdditionModel
      : workerConfig.falImageModel;
    const imageProvider = createImageProvider(selectedImageModel);
    console.log(
      `[pipeline] Routed job ${job.id} (placement=${placementAction}, resolvedSlot=${directorResult.resolvedSlot}) to ${imageProvider.name}`
    );

    // Step 1: Stylized face-locked image generation
    currentStage = "image_generation";
    tracer.setStage(currentStage);
    const stageImageStart = Date.now();
    tracer.addEvent({
      stage: "image_generation",
      status: "started",
      timestamp: new Date(stageImageStart).toISOString(),
      details: {
        selectedImageModel,
        routingReason:
          placementAction === "add"
            ? "character_addition"
            : directorResult.resolvedSlot === "duo_both"
              ? "couples_replacement"
              : "solo_replacement",
      },
    });

    if (job.outputType === "selfie_pack") {
      const SELFIE_PACK_COUNT = 5;
      const MIN_SELFIE_PACK_SUCCESS = 3;
      const selfieProgressSteps = [25, 40, 55, 70, 85];
      let settledCount = 0;

      const generateSelfieVariation = async (i: number): Promise<string> => {
        const prompt =
          directorResult.fluxPrompts[i] ?? directorResult.fluxPrompts[0];
        let lastRecordedCall: ImageGenerationDebugCall | null = null;

        try {
          const generated = await withRetry(
            async (attempt) => {
              const attemptStart = Date.now();
              try {
                const res = await imageProvider.generateImage({
                  referenceImageUrl: fluxSelfie1Url,
                  imageUrls: orderedFluxUrls,
                  prompt,
                  negativePrompt: template.negativePrompt,
                  variationIndex: i,
                  seed: 12000 + i * 733,
                  targetAspectRatio,
                  baseImageDimensions,
                  placementAction,
                  expectedTotalPeople,
                  frozenCastCount:
                    placementAction === "add" ? baseCharacterCount : undefined,
                  workDir: workDir!,
                  gradientFrom: template.gradientFrom,
                  gradientTo: template.gradientTo,
                  accentHex: template.accentHex,
                });
                const callDebug: ImageGenerationDebugCall = {
                  kind: "selfie_pack",
                  variationIndex: i,
                  attempt,
                  provider: res.debug?.provider ?? imageProvider.name,
                  model: res.debug?.model ?? selectedImageModel,
                  directorPrompt: res.debug?.directorPrompt ?? prompt,
                  finalPrompt: res.debug?.finalPrompt ?? prompt,
                  guardrailApplied: res.debug?.guardrailApplied ?? false,
                  requestPayload: res.debug?.requestPayload ?? {},
                  falRequestId: res.debug?.falRequestId ?? null,
                  rawResponse: res.debug?.rawResponse,
                  remoteUrl: res.remoteUrl ?? null,
                  latencyMs: res.debug?.latencyMs ?? Date.now() - attemptStart,
                };
                lastRecordedCall = callDebug;
                tracer?.addImageGenerationCall(callDebug);
                return res;
              } catch (err) {
                const pDebug = (err as ProviderErrorWithDebug).providerDebug as
                  | ImageGenerationDebugMetadata
                  | undefined;
                tracer?.addImageGenerationCall({
                  kind: "selfie_pack",
                  variationIndex: i,
                  attempt,
                  provider: pDebug?.provider ?? imageProvider.name,
                  model: pDebug?.model ?? selectedImageModel,
                  directorPrompt: pDebug?.directorPrompt ?? prompt,
                  finalPrompt: pDebug?.finalPrompt ?? prompt,
                  guardrailApplied: pDebug?.guardrailApplied ?? false,
                  requestPayload: pDebug?.requestPayload ?? {},
                  falRequestId: pDebug?.falRequestId ?? null,
                  rawResponse: pDebug?.rawResponse,
                  latencyMs: pDebug?.latencyMs ?? Date.now() - attemptStart,
                  error: serializeDebugError(err),
                });
                throw err;
              }
            },
            {
              maxRetries: 2,
              baseDelayMs: 1200,
              label: `image-${i + 1}`,
              shouldRetry: isRetryableUpstreamError,
            }
          );

          const localPath =
            generated.localFilePath ??
            path.join(workDir!, `selfie-${i + 1}.png`);
          if (!generated.localFilePath && generated.remoteUrl) {
            await downloadUrlToFile(generated.remoteUrl, localPath);
          }

          // Addition Mode QA check: verify expected headcount, zero duplication, and preserved background.
          // Always log telemetry; only trigger a second fal.ai retry when ENABLE_ADD_QA_RETRY=true.
          if (
            placementAction === "add" &&
            !workerConfig.aiMockMode &&
            baseCharacterCount >= 1
          ) {
            const firstBuffer = await fs.readFile(localPath);
            const qa = await verifyAddedCastOutput({
              imageBuffer: firstBuffer,
              expectedPersonCount: expectedTotalPeople,
              baseCharacterCount,
            });
            if (qa) {
              tracer?.addEvent({
                stage: "image_generation",
                status: qa.passed ? "completed" : "failed",
                timestamp: new Date().toISOString(),
                details: {
                  qaCheckForVariation: i,
                  passed: qa.passed,
                  detectedPersonCount: qa.detectedPersonCount,
                  expectedPersonCount: qa.expectedPersonCount,
                  hasDuplicatePerson: qa.hasDuplicatePerson,
                  backgroundPreserved: qa.backgroundPreserved,
                  issueSummary: qa.issueSummary,
                  retryEnabled: process.env.ENABLE_ADD_QA_RETRY === "true",
                },
              });
            }
            if (qa && !qa.passed && process.env.ENABLE_ADD_QA_RETRY === "true") {
              console.warn(
                `[pipeline] Add-mode QA failed on selfie-${i + 1} for job ${job.id} (detected=${qa.detectedPersonCount}/${qa.expectedPersonCount}, dup=${qa.hasDuplicatePerson}, bg=${qa.backgroundPreserved}): ${qa.issueSummary ?? "retrying"}`
              );
              tracer?.addEvent({
                stage: "image_generation",
                status: "started",
                timestamp: new Date().toISOString(),
                details: {
                  qaRetryForVariation: i,
                  detectedPersonCount: qa.detectedPersonCount,
                  expectedPersonCount: qa.expectedPersonCount,
                  hasDuplicatePerson: qa.hasDuplicatePerson,
                  backgroundPreserved: qa.backgroundPreserved,
                  issueSummary: qa.issueSummary,
                },
              });
              try {
                const correctivePrompt = `${prompt} FINAL VERIFICATION: Keep @image1 as the base image with all ${baseCharacterCount} original @image1 characters and exact background landmarks 100% untouched, place the ${addedCount} newly added person(s) naturally into the open left/right space flanking them, and ensure the final result is a realistic group photo of all ${expectedTotalPeople} distinct people with zero replacement and zero duplicate faces.`;
                const retryStart = Date.now();
                const retryRes = await imageProvider.generateImage({
                  referenceImageUrl: fluxSelfie1Url,
                  imageUrls: orderedFluxUrls,
                  prompt: correctivePrompt,
                  negativePrompt: template.negativePrompt,
                  variationIndex: i,
                  seed: 12000 + i * 733 + 7919,
                  targetAspectRatio,
                  baseImageDimensions,
                  placementAction,
                  expectedTotalPeople,
                  frozenCastCount: baseCharacterCount,
                  workDir: workDir!,
                  gradientFrom: template.gradientFrom,
                  gradientTo: template.gradientTo,
                  accentHex: template.accentHex,
                });
                const retryCallDebug: ImageGenerationDebugCall = {
                  kind: "selfie_pack",
                  variationIndex: i,
                  attempt: 99,
                  provider: retryRes.debug?.provider ?? imageProvider.name,
                  model: retryRes.debug?.model ?? selectedImageModel,
                  directorPrompt:
                    retryRes.debug?.directorPrompt ?? correctivePrompt,
                  finalPrompt: retryRes.debug?.finalPrompt ?? correctivePrompt,
                  guardrailApplied: retryRes.debug?.guardrailApplied ?? false,
                  requestPayload: retryRes.debug?.requestPayload ?? {},
                  falRequestId: retryRes.debug?.falRequestId ?? null,
                  rawResponse: retryRes.debug?.rawResponse,
                  remoteUrl: retryRes.remoteUrl ?? null,
                  latencyMs:
                    retryRes.debug?.latencyMs ?? Date.now() - retryStart,
                };
                tracer?.addImageGenerationCall(retryCallDebug);
                if (retryRes.remoteUrl) {
                  await withRetry(
                    () => downloadUrlToFile(retryRes.remoteUrl!, localPath),
                    {
                      maxRetries: 3,
                      baseDelayMs: 1000,
                      label: `qa-retry-download-${i + 1}`,
                    }
                  );
                  lastRecordedCall = retryCallDebug;
                }
              } catch (qaRetryErr) {
                const errMsg =
                  qaRetryErr instanceof Error
                    ? qaRetryErr.message
                    : String(qaRetryErr);
                console.warn(
                  `[pipeline] Non-fatal Add-mode QA retry failed on selfie-${i + 1} for job ${job.id}; keeping initial render:`,
                  errMsg
                );
                tracer?.addEvent({
                  stage: "image_generation",
                  status: "failed",
                  timestamp: new Date().toISOString(),
                  details: {
                    qaRetryFailedForVariation: i,
                    error: errMsg,
                  },
                });
              }
            }
          }

          const r2Key = `outputs/${job.userId}/${job.id}/selfie-${i + 1}.png`;
          const uploaded = await uploadFileToR2({
            key: r2Key,
            filePath: localPath,
            contentType: generated.contentType || "image/png",
          });

          if (lastRecordedCall !== null) {
            const callRef = lastRecordedCall as ImageGenerationDebugCall;
            callRef.r2Key = r2Key;
            callRef.uploadedUrl = uploaded.publicUrl;
          }

          return uploaded.publicUrl;
        } finally {
          settledCount += 1;
          const nextProgress =
            selfieProgressSteps[
              Math.min(settledCount - 1, selfieProgressSteps.length - 1)
            ] ?? 85;
          try {
            await updateJob(job.id, { progress: nextProgress });
          } catch (progressErr) {
            console.warn(
              `[pipeline] Non-fatal progress update failed for job ${job.id}:`,
              progressErr instanceof Error ? progressErr.message : progressErr
            );
          }
        }
      };

      const settledResults = await Promise.allSettled(
        Array.from({ length: SELFIE_PACK_COUNT }, (_, i) =>
          generateSelfieVariation(i)
        )
      );

      const outputUrls: string[] = [];
      const failedVariations: Array<{ index: number; error: unknown }> = [];

      settledResults.forEach((result, i) => {
        if (result.status === "fulfilled") {
          outputUrls.push(result.value);
        } else {
          failedVariations.push({ index: i, error: result.reason });
          console.warn(
            `[pipeline] selfie-${i + 1} failed for job ${job.id}:`,
            result.reason instanceof Error
              ? result.reason.message
              : result.reason
          );
        }
      });

      if (outputUrls.length < MIN_SELFIE_PACK_SUCCESS) {
        tracer.addEvent({
          stage: "image_generation",
          status: "failed",
          timestamp: new Date().toISOString(),
          durationMs: Date.now() - stageImageStart,
          details: {
            outputCount: outputUrls.length,
            failedCount: failedVariations.length,
            failedIndices: failedVariations.map((f) => f.index),
            threshold: MIN_SELFIE_PACK_SUCCESS,
          },
        });
        await tracer.flush();

        const moderationErr = failedVariations.find(
          (f) => f.error instanceof ModerationRejectionError
        )?.error;
        if (moderationErr instanceof ModerationRejectionError) {
          throw moderationErr;
        }

        const firstErr = failedVariations[0]?.error;
        const firstMsg =
          firstErr instanceof Error
            ? firstErr.message
            : "Upstream image generation failed.";
        throw new Error(
          `Only ${outputUrls.length} of ${SELFIE_PACK_COUNT} portraits generated (${failedVariations.length} failed): ${firstMsg}`
        );
      }

      // Partial-success credit policy:
      // 5/5 -> full delivery, 0 refund
      // 4/5 -> deliver 4 images, 0 credit refund
      // 3/5 -> deliver 3 images, 1 credit partial refund
      const failedCount = SELFIE_PACK_COUNT - outputUrls.length;
      let partialRefundCredits = 0;
      let warningMessage: string | undefined;

      if (outputUrls.length === 4) {
        warningMessage =
          "4 of 5 portraits generated; 1 variation encountered an upstream error.";
      } else if (outputUrls.length === 3) {
        partialRefundCredits = 1;
        warningMessage =
          "3 of 5 portraits generated; 2 variations encountered an upstream error. 1 credit has been automatically refunded.";
      }

      const completedAt = new Date().toISOString();
      const partialRefundRes = await completeJobWithOptionalPartialRefund({
        jobId: job.id,
        outputUrls,
        thumbnailUrl: outputUrls[0],
        completedAt,
        warningMessage,
        partialRefundCredits,
      });

      if (partialRefundRes.refunded) {
        tracer.setRefundResult(partialRefundRes);
      }

      tracer.addEvent({
        stage: "image_generation",
        status: "completed",
        timestamp: new Date().toISOString(),
        durationMs: Date.now() - stageImageStart,
        details: {
          outputCount: outputUrls.length,
          expectedCount: SELFIE_PACK_COUNT,
          failedCount,
          failedIndices: failedVariations.map((f) => f.index),
          partialRefundCredits: partialRefundRes.creditsRefunded,
        },
      });
      tracer.setOutputs({
        outputUrls,
        thumbnailUrl: outputUrls[0],
      });
      tracer.markCompleted();
      await tracer.flush();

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
    let lastHeroCall: ImageGenerationDebugCall | null = null;
    const heroResult = await withRetry(
      async (attempt) => {
        const attemptStart = Date.now();
        try {
          const res = await imageProvider.generateImage({
            referenceImageUrl: fluxSelfie1Url,
            imageUrls: orderedFluxUrls,
            prompt: heroPrompt,
            negativePrompt: template.negativePrompt,
            variationIndex: 0,
            seed: 42424,
            targetAspectRatio,
            baseImageDimensions,
            placementAction,
            expectedTotalPeople,
            frozenCastCount:
              placementAction === "add" ? baseCharacterCount : undefined,
            workDir: workDir!,
            gradientFrom: template.gradientFrom,
            gradientTo: template.gradientTo,
            accentHex: template.accentHex,
          });
          const callDebug: ImageGenerationDebugCall = {
            kind: "hero_image",
            variationIndex: 0,
            attempt,
            provider: res.debug?.provider ?? imageProvider.name,
            model: res.debug?.model ?? selectedImageModel,
            directorPrompt: res.debug?.directorPrompt ?? heroPrompt,
            finalPrompt: res.debug?.finalPrompt ?? heroPrompt,
            guardrailApplied: res.debug?.guardrailApplied ?? false,
            requestPayload: res.debug?.requestPayload ?? {},
            falRequestId: res.debug?.falRequestId ?? null,
            rawResponse: res.debug?.rawResponse,
            remoteUrl: res.remoteUrl ?? null,
            latencyMs: res.debug?.latencyMs ?? Date.now() - attemptStart,
          };
          lastHeroCall = callDebug;
          tracer?.addImageGenerationCall(callDebug);
          return res;
        } catch (err) {
          const pDebug = (err as ProviderErrorWithDebug).providerDebug as
            | ImageGenerationDebugMetadata
            | undefined;
          tracer?.addImageGenerationCall({
            kind: "hero_image",
            variationIndex: 0,
            attempt,
            provider: pDebug?.provider ?? imageProvider.name,
            model: pDebug?.model ?? selectedImageModel,
            directorPrompt: pDebug?.directorPrompt ?? heroPrompt,
            finalPrompt: pDebug?.finalPrompt ?? heroPrompt,
            guardrailApplied: pDebug?.guardrailApplied ?? false,
            requestPayload: pDebug?.requestPayload ?? {},
            falRequestId: pDebug?.falRequestId ?? null,
            rawResponse: pDebug?.rawResponse,
            latencyMs: pDebug?.latencyMs ?? Date.now() - attemptStart,
            error: serializeDebugError(err),
          });
          await tracer?.flush();
          throw err;
        }
      },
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

    if (
      placementAction === "add" &&
      !workerConfig.aiMockMode &&
      baseCharacterCount >= 1
    ) {
      const heroBuffer = await fs.readFile(heroLocalPath);
      const heroQa = await verifyAddedCastOutput({
        imageBuffer: heroBuffer,
        expectedPersonCount: expectedTotalPeople,
        baseCharacterCount,
      });
      if (heroQa && !heroQa.passed) {
        console.warn(
          `[pipeline] Add-mode QA failed on hero image for job ${job.id} (detected=${heroQa.detectedPersonCount}/${heroQa.expectedPersonCount}, dup=${heroQa.hasDuplicatePerson}, bg=${heroQa.backgroundPreserved}): ${heroQa.issueSummary ?? "retrying"}`
        );
        tracer.addEvent({
          stage: "image_generation",
          status: "started",
          timestamp: new Date().toISOString(),
          details: {
            qaRetryForHero: true,
            detectedPersonCount: heroQa.detectedPersonCount,
            expectedPersonCount: heroQa.expectedPersonCount,
            hasDuplicatePerson: heroQa.hasDuplicatePerson,
            backgroundPreserved: heroQa.backgroundPreserved,
            issueSummary: heroQa.issueSummary,
          },
        });
        try {
          const correctiveHeroPrompt = `${heroPrompt} FINAL VERIFICATION: Keep @image1 as the base image with all ${baseCharacterCount} original @image1 characters and exact background landmarks 100% untouched, place the ${addedCount} newly added person(s) naturally into the open left/right space flanking them, and ensure the final result is a realistic group photo of all ${expectedTotalPeople} distinct people with zero replacement and zero duplicate faces.`;
          const retryStart = Date.now();
          const retryHero = await imageProvider.generateImage({
            referenceImageUrl: fluxSelfie1Url,
            imageUrls: orderedFluxUrls,
            prompt: correctiveHeroPrompt,
            negativePrompt: template.negativePrompt,
            variationIndex: 0,
            seed: 42424 + 7919,
            targetAspectRatio,
            baseImageDimensions,
            placementAction,
            expectedTotalPeople,
            frozenCastCount: baseCharacterCount,
            workDir: workDir!,
            gradientFrom: template.gradientFrom,
            gradientTo: template.gradientTo,
            accentHex: template.accentHex,
          });
          const retryHeroDebug: ImageGenerationDebugCall = {
            kind: "hero_image",
            variationIndex: 0,
            attempt: 99,
            provider: retryHero.debug?.provider ?? imageProvider.name,
            model: retryHero.debug?.model ?? selectedImageModel,
            directorPrompt: retryHero.debug?.directorPrompt ?? correctiveHeroPrompt,
            finalPrompt: retryHero.debug?.finalPrompt ?? correctiveHeroPrompt,
            guardrailApplied: retryHero.debug?.guardrailApplied ?? false,
            requestPayload: retryHero.debug?.requestPayload ?? {},
            falRequestId: retryHero.debug?.falRequestId ?? null,
            rawResponse: retryHero.debug?.rawResponse,
            remoteUrl: retryHero.remoteUrl ?? null,
            latencyMs: retryHero.debug?.latencyMs ?? Date.now() - retryStart,
          };
          tracer.addImageGenerationCall(retryHeroDebug);
          if (retryHero.remoteUrl) {
            await withRetry(
              () => downloadUrlToFile(retryHero.remoteUrl!, heroLocalPath),
              {
                maxRetries: 3,
                baseDelayMs: 1000,
                label: "qa-retry-download-hero",
              }
            );
            lastHeroCall = retryHeroDebug;
          }
        } catch (qaRetryErr) {
          const errMsg =
            qaRetryErr instanceof Error ? qaRetryErr.message : String(qaRetryErr);
          console.warn(
            `[pipeline] Non-fatal Add-mode hero QA retry failed for job ${job.id}; keeping initial hero:`,
            errMsg
          );
          tracer.addEvent({
            stage: "image_generation",
            status: "failed",
            timestamp: new Date().toISOString(),
            details: {
              qaRetryFailedForHero: true,
              error: errMsg,
            },
          });
        }
      }
    }

    const heroR2Key = `outputs/${job.userId}/${job.id}/hero.png`;
    const heroUpload = await uploadFileToR2({
      key: heroR2Key,
      filePath: heroLocalPath,
      contentType: heroResult.contentType || "image/png",
    });

    if (lastHeroCall !== null) {
      const heroCallRef = lastHeroCall as ImageGenerationDebugCall;
      heroCallRef.r2Key = heroR2Key;
      heroCallRef.uploadedUrl = heroUpload.publicUrl;
    }
    tracer.addEvent({
      stage: "image_generation",
      status: "completed",
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - stageImageStart,
      details: { heroImageUrl: heroUpload.publicUrl },
    });
    tracer.setOutputs({
      outputUrls: [],
      heroImageUrl: heroUpload.publicUrl,
    });
    await tracer.flush();

    await updateJob(job.id, {
      progress: 30,
    });

    // Step 2: Reference-to-Video generation (1 clip for 5s/10s, 3 chained clips for 30s)
    currentStage = "video_generation";
    tracer.setStage(currentStage);
    const stageVideoStart = Date.now();
    tracer.addEvent({
      stage: "video_generation",
      status: "started",
      timestamp: new Date(stageVideoStart).toISOString(),
    });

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
        fluxSelfie1Url,
        directorResult.resolvedSlot === "duo_both"
          ? fluxSelfie2Url
          : undefined,
      ].filter((u): u is string => Boolean(u && u.trim().length > 0));

      let lastVideoCall: VideoGenerationDebugCall | null = null;
      const videoResult = await withRetry(
        async (attempt) => {
          const attemptStart = Date.now();
          try {
            const res = await videoProvider.generateVideo({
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
            });
            const callDebug: VideoGenerationDebugCall = {
              clipIndex: i,
              durationSeconds,
              attempt,
              provider: res.debug?.provider ?? videoProvider.name,
              model: res.debug?.model ?? workerConfig.falVideoModel,
              requestPayload: res.debug?.requestPayload ?? {},
              falRequestId: res.debug?.falRequestId ?? null,
              rawResponse: res.debug?.rawResponse,
              remoteUrl: res.remoteUrl ?? null,
              latencyMs: res.debug?.latencyMs ?? Date.now() - attemptStart,
            };
            lastVideoCall = callDebug;
            tracer?.addVideoGenerationCall(callDebug);
            return res;
          } catch (err) {
            const pDebug = (err as ProviderErrorWithDebug).providerDebug as
              | VideoGenerationDebugMetadata
              | undefined;
            tracer?.addVideoGenerationCall({
              clipIndex: i,
              durationSeconds,
              attempt,
              provider: pDebug?.provider ?? videoProvider.name,
              model: pDebug?.model ?? workerConfig.falVideoModel,
              requestPayload: pDebug?.requestPayload ?? {},
              falRequestId: pDebug?.falRequestId ?? null,
              rawResponse: pDebug?.rawResponse,
              latencyMs: pDebug?.latencyMs ?? Date.now() - attemptStart,
              error: serializeDebugError(err),
            });
            await tracer?.flush();
            throw err;
          }
        },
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
        if (lastVideoCall !== null) {
          (lastVideoCall as VideoGenerationDebugCall).extractedLastFrameUrl =
            frameUpload.publicUrl;
        }
      }

      await tracer.flush();

      const videoProgress =
        45 + Math.round(((i + 1) / clipDurations.length) * 30);
      await updateJob(job.id, {
        progress: videoProgress,
      });
    }

    tracer.addEvent({
      stage: "video_generation",
      status: "completed",
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - stageVideoStart,
      details: { clipCount: clipPaths.length },
    });
    await tracer.flush();

    // Step 3: FFmpeg post-processing (aspect ratio normalization + audio + optional watermark + faststart)
    currentStage = "post_processing";
    tracer.setStage(currentStage);
    const stagePostStart = Date.now();
    tracer.addEvent({
      stage: "post_processing",
      status: "started",
      timestamp: new Date(stagePostStart).toISOString(),
    });

    await updateJob(job.id, {
      status: "post_processing",
      progress: 80,
    });

    let audioPath: string | null = null;
    let audioDownloadError: string | null = null;
    if (workerConfig.retroAudioUrl) {
      const candidateAudioPath = path.join(workDir, "retro-audio.mp3");
      try {
        await downloadUrlToFile(workerConfig.retroAudioUrl, candidateAudioPath);
        audioPath = candidateAudioPath;
      } catch (audioErr) {
        audioDownloadError =
          audioErr instanceof Error ? audioErr.message : String(audioErr);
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
      baseDimensions: baseImageDimensions,
      audioPath,
      watermark: workerConfig.enablePreviewWatermark,
    });

    const finalStat = await fs.stat(finalMp4Path).catch(() => null);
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

    tracer.setPostProcessing({
      clipCount: clipPaths.length,
      aspectRatio: targetAspectRatio,
      retroAudioUrlConfigured: Boolean(workerConfig.retroAudioUrl),
      audioMixed: Boolean(audioPath),
      audioDownloadError,
      watermarkEnabled: workerConfig.enablePreviewWatermark,
      finalVideoUrl: finalVideoUpload.publicUrl,
      thumbnailUrl: posterUpload.publicUrl,
      ...(finalStat ? { finalVideoBytes: finalStat.size } : {}),
      latencyMs: Date.now() - stagePostStart,
    });
    tracer.addEvent({
      stage: "post_processing",
      status: "completed",
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - stagePostStart,
    });
    tracer.setOutputs({
      outputUrls: [finalVideoUpload.publicUrl],
      thumbnailUrl: posterUpload.publicUrl,
      heroImageUrl: heroUpload.publicUrl,
    });
    tracer.markCompleted();
    await tracer.flush();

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

    let refundResult: { refunded: boolean; creditsRefunded: number } | undefined;
    try {
      refundResult = await markJobFailedAndRefund(jobId, safeMessage);
      console.log(
        `[pipeline] Job ${jobId} marked failed. Refunded: ${refundResult.refunded} (${refundResult.creditsRefunded} credits)`
      );
    } catch (refundError) {
      console.error(
        `[pipeline] Failed to mark/refund job ${jobId}:`,
        refundError
      );
    }

    if (tracer) {
      if (refundResult) {
        tracer.setRefundResult(refundResult);
      }
      tracer.markFailed(currentStage, error);
      await tracer.flush();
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
