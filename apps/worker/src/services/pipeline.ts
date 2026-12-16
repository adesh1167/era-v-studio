import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getTemplatePlacementConfig,
  inferAspectRatioFromDimensions,
  type ImageGenerationDebugCall,
  type JobDryRunResult,
  type OutputType,
  type TemplateAssetAnnotation,
  type VideoGenerationDebugCall,
} from "@retro-studio/shared";
import { workerConfig } from "../config";
import { getLiveTemplateContext } from "./manifestCache";
import {
  adaptPromptForModel,
  FalImageProvider,
  FalVideoProvider,
  ModerationRejectionError,
} from "../providers/fal";
import { MockImageProvider, MockVideoProvider } from "../providers/mock";
import type {
  ImageGenerationDebugMetadata,
  ImageGenerationResult,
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

function extensionForImageContentType(
  contentType: string | undefined
): "jpg" | "webp" | "png" {
  const normalized = contentType?.trim().toLowerCase() ?? "";
  if (normalized.includes("jpeg") || normalized.includes("jpg")) {
    return "jpg";
  }
  if (normalized.includes("webp")) {
    return "webp";
  }
  return "png";
}

function buildTwoPassCoupleAdditionPrompts(params: {
  baseAnnotation?: TemplateAssetAnnotation;
  fallbackScene: string;
  baseCharacterCount: number;
}): { pass1Prompt: string; pass2Prompt: string } {
  const { baseAnnotation, fallbackScene, baseCharacterCount } = params;
  const isPhotorealistic =
    !baseAnnotation || baseAnnotation.style === "photorealistic";
  const sceneSummary = baseAnnotation?.sceneSummary || fallbackScene;
  const lensFeel =
    baseAnnotation?.cameraGeometry?.lensFeel ||
    "wide-angle smartphone selfie";
  const faces = baseAnnotation?.detectedFaces ?? [];

  const originalCastDescriptions = faces
    .map((f) => `${f.label} in ${f.clothing}`)
    .join("; ");

  const includeBaseSentence =
    faces.length > 0
      ? ` Include all ${faces.length} ${faces.length === 1 ? "person" : "people"} from @image1 with their exact faces, hairstyles and outfits: ${originalCastDescriptions}.`
      : baseCharacterCount > 0
        ? ` Include all ${baseCharacterCount} people from @image1 with their exact faces, hairstyles and outfits.`
        : "";

  const isSelfieScene =
    lensFeel.toLowerCase().includes("selfie") ||
    sceneSummary.toLowerCase().includes("selfie");
  const cameraPhrase = isPhotorealistic
    ? isSelfieScene
      ? "Photorealistic wide-angle smartphone selfie"
      : "Photorealistic 35mm candid photo"
    : "Stylized game-art illustration matching the exact brushwork and palette of @image1";

  const closerSentence = isPhotorealistic
    ? `${cameraPhrase}, consistent lighting and color across everyone, natural skin texture, everyone fully in frame.`
    : `${cameraPhrase}, consistent lighting and color across everyone, cohesive painted texture, everyone fully in frame.`;

  const pass1Total = baseCharacterCount + 1;
  const pass2Total = baseCharacterCount + 2;

  const pass1Prompt = `Create a new, natural, jolly group ${isSelfieScene ? "selfie " : ""}photo of ${pass1Total} friends. Use the exact background from @image1: ${sceneSummary}.${includeBaseSentence} Add the person from @image2 with their exact face, skin tone and features, wearing their visible outfit. All ${pass1Total} are close together, arms around each other's shoulders, laughing and smiling genuinely, peace signs and thumbs up, relaxed candid friendship energy. ${closerSentence}`;

  const pass2Prompt = `Create a new, natural, jolly group ${isSelfieScene ? "selfie " : ""}photo of ${pass2Total} friends. Use the exact background from @image1: ${sceneSummary}. Include all ${pass1Total} people from @image1 with their exact faces, hairstyles and outfits. Add the person from @image2 with their exact face, skin tone and features, wearing their visible outfit. All ${pass2Total} are close together, arms around each other's shoulders, laughing and smiling genuinely, peace signs and thumbs up, relaxed candid friendship energy. ${closerSentence}`;

  return { pass1Prompt, pass2Prompt };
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
    const baseImageDimensions =
      baseAnnotation?.width && baseAnnotation?.height
        ? { width: baseAnnotation.width, height: baseAnnotation.height }
        : undefined;
    const targetAspectRatio =
      (baseImageDimensions
        ? inferAspectRatioFromDimensions(
            baseImageDimensions.width,
            baseImageDimensions.height
          )
        : undefined) ??
      (baseAnnotation?.aspectRatio && baseAnnotation.aspectRatio !== "auto"
        ? baseAnnotation.aspectRatio
        : undefined) ??
      (job.targetAspectRatio && job.targetAspectRatio !== "auto"
        ? job.targetAspectRatio
        : undefined) ??
      liveContext.targetAspectRatio;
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

    // Route Character Addition and Couples Mode (duo_both) to the dedicated
    // multi-subject/addition model (Nano Banana), keeping FLUX.2 for solo replacement.
    const useAdditionModel =
      placementAction === "add" || directorResult.resolvedSlot === "duo_both";
    const selectedImageModel = useAdditionModel
      ? workerConfig.falImageAdditionModel
      : workerConfig.falImageModel;

    if (job.dryRun === true) {
      const isNanoBanana = selectedImageModel.includes("nano-banana");
      const adaptedPrompts = directorResult.fluxPrompts.map((p) =>
        adaptPromptForModel(p, isNanoBanana)
      );
      const dryRunResult: JobDryRunResult = {
        selectedImageModel,
        resolvedSlot: directorResult.resolvedSlot,
        prompts: directorResult.fluxPrompts,
        adaptedPrompts,
        klingPrompt: directorResult.klingPrompt,
        ...(directorResult.klingPrompts
          ? { klingPrompts: directorResult.klingPrompts }
          : {}),
      };
      const completedAt = new Date().toISOString();

      tracer.addEvent({
        stage: "image_generation",
        status: "skipped",
        timestamp: completedAt,
        details: {
          dryRun: true,
          selectedImageModel,
          promptCount: directorResult.fluxPrompts.length,
          adaptedPrompts,
          klingPrompt: directorResult.klingPrompt,
          klingPrompts: directorResult.klingPrompts ?? null,
        },
      });

      await updateJob(job.id, {
        status: "completed",
        progress: 100,
        resolvedSlot: directorResult.resolvedSlot,
        targetAspectRatio,
        outputUrls: [],
        completedAt,
        warningMessage:
          "Admin dry run completed — stopped after prompt generation (no images/video generated).",
        dryRunResult,
      });

      tracer.markCompleted();
      await tracer.flush();
      console.log(
        `[pipeline] Admin dry run completed for job ${job.id} (${directorResult.fluxPrompts.length} prompt(s), model=${selectedImageModel}).`
      );
      return;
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

    // Crop customer selfies tightly to head/hair/neck in Replacement Mode (or when
    // ENABLE_ADD_HEAD_CROP=true) so raw selfie backgrounds/clothing don't bleed into FLUX.2.
    // In Addition Mode by default, keep the full <= 1 MP prepared selfie so the image model
    // sees the customer's natural hair, shoulders, and exact visible outfit.
    let fluxSelfie1Url = preparedSelfie1Url;
    let fluxSelfie2Url = preparedSelfie2Url;
    const shouldCropSelfies =
      Boolean(baseAnnotation?.r2Url) &&
      !workerConfig.aiMockMode &&
      (placementAction === "replace" || workerConfig.enableAddHeadCrop);
    if (shouldCropSelfies) {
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

    const useTwoPassCoupleAddition =
      placementAction === "add" &&
      directorResult.resolvedSlot === "duo_both" &&
      Boolean(baseAnnotation?.r2Url) &&
      Boolean(fluxSelfie2Url) &&
      (workerConfig.enableTwoPassCoupleAddition ||
        process.env.ENABLE_TWO_PASS_COUPLE_ADDITION === "true");

    const runSingleImageAttempt = async (params: {
      kind: "selfie_pack" | "hero_image";
      variationIndex: number;
      attempt: number;
      imageUrls: string[];
      prompt: string;
      seed: number;
      callPlacementAction?: typeof placementAction;
      callExpectedTotalPeople?: number;
      callFrozenCastCount?: number;
    }) => {
      const attemptStart = Date.now();
      try {
        const res = await imageProvider.generateImage({
          referenceImageUrl: params.imageUrls[1] ?? fluxSelfie1Url,
          imageUrls: params.imageUrls,
          prompt: params.prompt,
          negativePrompt: template.negativePrompt,
          variationIndex: params.variationIndex,
          seed: params.seed,
          targetAspectRatio,
          baseImageDimensions,
          placementAction: params.callPlacementAction,
          expectedTotalPeople: params.callExpectedTotalPeople,
          frozenCastCount: params.callFrozenCastCount,
          workDir: workDir!,
          gradientFrom: template.gradientFrom,
          gradientTo: template.gradientTo,
          accentHex: template.accentHex,
        });
        const callDebug: ImageGenerationDebugCall = {
          kind: params.kind,
          variationIndex: params.variationIndex,
          attempt: params.attempt,
          provider: res.debug?.provider ?? imageProvider.name,
          model: res.debug?.model ?? selectedImageModel,
          directorPrompt: res.debug?.directorPrompt ?? params.prompt,
          finalPrompt: res.debug?.finalPrompt ?? params.prompt,
          guardrailApplied: res.debug?.guardrailApplied ?? false,
          requestPayload: res.debug?.requestPayload ?? {},
          falRequestId: res.debug?.falRequestId ?? null,
          rawResponse: res.debug?.rawResponse,
          remoteUrl: res.remoteUrl ?? null,
          latencyMs: res.debug?.latencyMs ?? Date.now() - attemptStart,
        };
        tracer?.addImageGenerationCall(callDebug);
        return { res, callDebug };
      } catch (err) {
        const pDebug = (err as ProviderErrorWithDebug).providerDebug as
          | ImageGenerationDebugMetadata
          | undefined;
        tracer?.addImageGenerationCall({
          kind: params.kind,
          variationIndex: params.variationIndex,
          attempt: params.attempt,
          provider: pDebug?.provider ?? imageProvider.name,
          model: pDebug?.model ?? selectedImageModel,
          directorPrompt: pDebug?.directorPrompt ?? params.prompt,
          finalPrompt: pDebug?.finalPrompt ?? params.prompt,
          guardrailApplied: pDebug?.guardrailApplied ?? false,
          requestPayload: pDebug?.requestPayload ?? {},
          falRequestId: pDebug?.falRequestId ?? null,
          rawResponse: pDebug?.rawResponse,
          latencyMs: pDebug?.latencyMs ?? Date.now() - attemptStart,
          error: serializeDebugError(err),
        });
        throw err;
      }
    };

    const generateMasterShotWithOptionalTwoPass = async (params: {
      kind: "selfie_pack" | "hero_image";
      variationIndex?: number;
      masterPrompt: string;
      seed: number;
      label: string;
    }): Promise<{
      generated: ImageGenerationResult;
      lastRecordedCall: ImageGenerationDebugCall | null;
      effectivePrompt: string;
    }> => {
      const varIdx = params.variationIndex ?? 0;

      if (!useTwoPassCoupleAddition) {
        let lastRecordedCall: ImageGenerationDebugCall | null = null;
        const generated = await withRetry(
          async (attempt) => {
            const { res, callDebug } = await runSingleImageAttempt({
              kind: params.kind,
              variationIndex: varIdx,
              attempt,
              imageUrls: orderedFluxUrls,
              prompt: params.masterPrompt,
              seed: params.seed,
              callPlacementAction: placementAction,
              callExpectedTotalPeople: expectedTotalPeople,
              callFrozenCastCount:
                placementAction === "add" ? baseCharacterCount : undefined,
            });
            lastRecordedCall = callDebug;
            return res;
          },
          {
            maxRetries: 2,
            baseDelayMs: 1200,
            label: params.label,
            shouldRetry: isRetryableUpstreamError,
          }
        );
        return {
          generated,
          lastRecordedCall,
          effectivePrompt: params.masterPrompt,
        };
      }

      const { pass1Prompt, pass2Prompt } = buildTwoPassCoupleAdditionPrompts({
        baseAnnotation,
        fallbackScene: template.imagePrompt,
        baseCharacterCount,
      });

      const pass1Res = await withRetry(
        async (attempt) => {
          const { res } = await runSingleImageAttempt({
            kind: params.kind,
            variationIndex: varIdx,
            attempt,
            imageUrls: [baseAnnotation!.r2Url!, fluxSelfie1Url],
            prompt: pass1Prompt,
            seed: params.seed,
            callPlacementAction: "add",
            callExpectedTotalPeople: baseCharacterCount + 1,
            callFrozenCastCount: baseCharacterCount,
          });
          return res;
        },
        {
          maxRetries: 2,
          baseDelayMs: 1200,
          label: `${params.label}-pass1`,
          shouldRetry: isRetryableUpstreamError,
        }
      );

      const pass1LocalPath =
        pass1Res.localFilePath ??
        path.join(workDir!, `couple-pass1-${varIdx}.png`);
      if (!pass1Res.localFilePath && pass1Res.remoteUrl) {
        await downloadUrlToFile(pass1Res.remoteUrl, pass1LocalPath);
      }
      const pass1Upload = await uploadFileToR2({
        key: `uploads/raw/${job.userId}/${job.id}-couple-pass1-${varIdx}.png`,
        filePath: pass1LocalPath,
        contentType: pass1Res.contentType || "image/png",
        cacheControl: "private, max-age=86400",
      });

      tracer?.addEvent({
        stage: "image_generation",
        status: "completed",
        timestamp: new Date().toISOString(),
        details: {
          twoPassCoupleAddition: true,
          variationIndex: varIdx,
          pass: 1,
          pass1Url: pass1Upload.publicUrl,
        },
      });

      let lastPass2Call: ImageGenerationDebugCall | null = null;
      const pass2Res = await withRetry(
        async (attempt) => {
          const { res, callDebug } = await runSingleImageAttempt({
            kind: params.kind,
            variationIndex: varIdx,
            attempt,
            imageUrls: [pass1Upload.publicUrl, fluxSelfie2Url!],
            prompt: pass2Prompt,
            seed: params.seed + 101,
            callPlacementAction: "add",
            callExpectedTotalPeople: baseCharacterCount + 2,
            callFrozenCastCount: baseCharacterCount + 1,
          });
          lastPass2Call = callDebug;
          return res;
        },
        {
          maxRetries: 2,
          baseDelayMs: 1200,
          label: `${params.label}-pass2`,
          shouldRetry: isRetryableUpstreamError,
        }
      );

      return {
        generated: pass2Res,
        lastRecordedCall: lastPass2Call,
        effectivePrompt: pass2Prompt,
      };
    };

    if (job.outputType === "selfie_pack") {
      const SELFIE_PACK_COUNT = 3;
      const MIN_SELFIE_PACK_SUCCESS = 2;
      const selfieProgressSteps = [35, 65, 90];
      let settledCount = 0;

      const generateIndependentVariation = async (i: number): Promise<string> => {
        const prompt =
          directorResult.fluxPrompts[i] ?? directorResult.fluxPrompts[0];
        const seed = 12000 + i * 733;

        try {
          const masterRes = await generateMasterShotWithOptionalTwoPass({
            kind: "selfie_pack",
            variationIndex: i,
            masterPrompt: prompt,
            seed,
            label: `image-${i + 1}`,
          });

          let lastCall: ImageGenerationDebugCall | null =
            masterRes.lastRecordedCall;
          const imgExt = extensionForImageContentType(
            masterRes.generated.contentType
          );
          const localPath =
            masterRes.generated.localFilePath ??
            path.join(workDir!, `selfie-${i + 1}.${imgExt}`);
          if (
            !masterRes.generated.localFilePath &&
            masterRes.generated.remoteUrl
          ) {
            await downloadUrlToFile(masterRes.generated.remoteUrl, localPath);
          }

          if (
            i === 0 &&
            placementAction === "add" &&
            !workerConfig.aiMockMode &&
            baseCharacterCount >= 1
          ) {
            const firstBuffer = await fs.readFile(localPath);
            const qa = await verifyAddedCastOutput({
              imageBuffer: firstBuffer,
              expectedPersonCount: expectedTotalPeople,
              baseCharacterCount,
              sceneSummary: baseAnnotation?.sceneSummary,
            });
            if (qa) {
              tracer?.addEvent({
                stage: "image_generation",
                status: qa.passed ? "completed" : "failed",
                timestamp: new Date().toISOString(),
                details: {
                  qaCheckForVariation: 0,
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
                `[pipeline] Add-mode QA failed on selfie-1 for job ${job.id} (detected=${qa.detectedPersonCount}/${qa.expectedPersonCount}, dup=${qa.hasDuplicatePerson}, bg=${qa.backgroundPreserved}): ${qa.issueSummary ?? "retrying"}`
              );
              tracer?.addEvent({
                stage: "image_generation",
                status: "started",
                timestamp: new Date().toISOString(),
                details: {
                  qaRetryForVariation: 0,
                  detectedPersonCount: qa.detectedPersonCount,
                  expectedPersonCount: qa.expectedPersonCount,
                  hasDuplicatePerson: qa.hasDuplicatePerson,
                  backgroundPreserved: qa.backgroundPreserved,
                  issueSummary: qa.issueSummary,
                },
              });
              try {
                const correctivePrompt = `${masterRes.effectivePrompt} Ensure all ${expectedTotalPeople} people are close together with every face clearly visible and everyone fully in frame, using the exact background from @image1.`;
                const { res: retryRes, callDebug: retryCallDebug } =
                  await runSingleImageAttempt({
                    kind: "selfie_pack",
                    variationIndex: 0,
                    attempt: 99,
                    imageUrls: orderedFluxUrls,
                    prompt: correctivePrompt,
                    seed: seed + 7919,
                    callPlacementAction: placementAction,
                    callExpectedTotalPeople: expectedTotalPeople,
                    callFrozenCastCount: baseCharacterCount,
                  });
                if (retryRes.remoteUrl) {
                  await withRetry(
                    () => downloadUrlToFile(retryRes.remoteUrl!, localPath),
                    {
                      maxRetries: 3,
                      baseDelayMs: 1000,
                      label: "qa-retry-download-1",
                    }
                  );
                  lastCall = retryCallDebug;
                }
              } catch (qaRetryErr) {
                const errMsg =
                  qaRetryErr instanceof Error
                    ? qaRetryErr.message
                    : String(qaRetryErr);
                console.warn(
                  `[pipeline] Non-fatal Add-mode QA retry failed on selfie-1 for job ${job.id}; keeping initial render:`,
                  errMsg
                );
                tracer?.addEvent({
                  stage: "image_generation",
                  status: "failed",
                  timestamp: new Date().toISOString(),
                  details: {
                    qaRetryFailedForVariation: 0,
                    error: errMsg,
                  },
                });
              }
            }
          }

          const r2Key = `outputs/${job.userId}/${job.id}/selfie-${i + 1}.${imgExt}`;
          const uploaded = await uploadFileToR2({
            key: r2Key,
            filePath: localPath,
            contentType: masterRes.generated.contentType || "image/png",
          });

          if (lastCall !== null) {
            lastCall.r2Key = r2Key;
            lastCall.uploadedUrl = uploaded.publicUrl;
          }

          return uploaded.publicUrl;
        } finally {
          settledCount += 1;
          const nextProgress =
            selfieProgressSteps[
              Math.min(settledCount - 1, selfieProgressSteps.length - 1)
            ] ?? 90;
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

      const variationIndices = [0, 1, 2];
      const settledResults = await Promise.allSettled(
        variationIndices.map((i) => generateIndependentVariation(i))
      );

      const outputUrls: string[] = [];
      const failedVariations: Array<{ index: number; error: unknown }> = [];

      settledResults.forEach((result, offset) => {
        const variationIndex = variationIndices[offset];
        if (result.status === "fulfilled") {
          outputUrls.push(result.value);
        } else {
          failedVariations.push({
            index: variationIndex,
            error: result.reason,
          });
          console.warn(
            `[pipeline] selfie-${variationIndex + 1} failed for job ${job.id}:`,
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
      // 3/3 -> full delivery, 0 refund
      // 2/3 -> deliver 2 images, 1 credit partial refund
      const failedCount = SELFIE_PACK_COUNT - outputUrls.length;
      let partialRefundCredits = 0;
      let warningMessage: string | undefined;

      if (outputUrls.length === 2) {
        partialRefundCredits = 1;
        warningMessage =
          "2 of 3 portraits generated; 1 variation encountered an upstream error. 1 credit has been automatically refunded.";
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
    const heroMasterRes = await generateMasterShotWithOptionalTwoPass({
      kind: "hero_image",
      masterPrompt: directorResult.fluxPrompts[0],
      seed: 42424,
      label: "hero-image",
    });
    const heroResult = heroMasterRes.generated;
    let lastHeroCall: ImageGenerationDebugCall | null =
      heroMasterRes.lastRecordedCall;

    const heroExt = extensionForImageContentType(heroResult.contentType);
    const heroLocalPath =
      heroResult.localFilePath ?? path.join(workDir, `hero.${heroExt}`);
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
        sceneSummary: baseAnnotation?.sceneSummary,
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
          const correctiveHeroPrompt = `${heroMasterRes.effectivePrompt} Ensure all ${expectedTotalPeople} people are close together with every face clearly visible and everyone fully in frame, using the exact background from @image1.`;
          const { res: retryHero, callDebug: retryHeroDebug } =
            await runSingleImageAttempt({
              kind: "hero_image",
              variationIndex: 0,
              attempt: 99,
              imageUrls: orderedFluxUrls,
              prompt: correctiveHeroPrompt,
              seed: 42424 + 7919,
              callPlacementAction: placementAction,
              callExpectedTotalPeople: expectedTotalPeople,
              callFrozenCastCount: baseCharacterCount,
            });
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
            qaRetryErr instanceof Error
              ? qaRetryErr.message
              : String(qaRetryErr);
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

    const heroR2Key = `outputs/${job.userId}/${job.id}/hero.${heroExt}`;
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
    const clipPrompts =
      directorResult.klingPrompts && directorResult.klingPrompts.length > 0
        ? directorResult.klingPrompts
        : [directorResult.klingPrompt || template.videoMotionPrompt];
    const clipPaths: string[] = [];
    let currentFrameUrl = heroUpload.publicUrl;

    for (let i = 0; i < clipDurations.length; i++) {
      const durationSeconds = clipDurations[i];
      const clipVideoPrompt =
        clipPrompts[i] ||
        clipPrompts[0] ||
        directorResult.klingPrompt ||
        template.videoMotionPrompt;

      // Omit destination image on video_5s (World A farewell only) and on video_30s Act 1
      // (World A send-off ending on open sky) so World B never bleeds into the farewell scene.
      const includeDestinationForClip =
        Boolean(destinationAnnotation?.r2Url) &&
        job.outputType !== "video_5s" &&
        !(job.outputType === "video_30s" && i === 0);

      // Always pass the original customer selfie image(s) (uncropped <=1MP WebP or raw fallback)
      // as ground-truth facial identity references so the video prompt's Image 2 / Image 3 / Image 4
      // references match the customer's full original photo.
      const videoSelfie1Url = preparedSelfie1Url || rawSelfie1Url;
      const videoSelfie2Url =
        directorResult.resolvedSlot === "duo_both"
          ? preparedSelfie2Url || rawSelfie2Url
          : undefined;

      // Ordered video reference_image_urls:
      // Image 1 = startHeroOrFrame
      // Image 2 = destinationScene (when included), else original customer selfie 1
      // Image 3 = original customer selfie 1 (when destination included), else original customer selfie 2 (duo_both)
      // Image 4 = original customer selfie 2 (duo_both when destination included)
      const videoReferenceUrls = [
        currentFrameUrl,
        includeDestinationForClip ? destinationAnnotation?.r2Url : undefined,
        videoSelfie1Url,
        videoSelfie2Url,
      ].filter((u): u is string => Boolean(u && u.trim().length > 0));

      let lastVideoCall: VideoGenerationDebugCall | null = null;
      const videoResult = await withRetry(
        async (attempt) => {
          const attemptStart = Date.now();
          try {
            const res = await videoProvider.generateVideo({
              imageUrl: currentFrameUrl,
              startImageUrl: currentFrameUrl,
              referenceImageUrls: videoReferenceUrls,
              prompt: clipVideoPrompt,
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
