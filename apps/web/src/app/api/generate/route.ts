import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  CharacterPlacementActionSchema,
  CharacterSlotSchema,
  SHARED_VERSION,
  getGenerationCost,
  getTemplatePlacementConfig,
  getTemplateTargetAspectRatio,
  inferAspectRatioFromDimensions,
  type CharacterPlacementAction,
  type CharacterSlot,
  type JobDebugTrace,
  type OutputType,
} from "@retro-studio/shared";
import {
  ensureUserProfile,
  getAdminDb,
  verifyBearerToken,
} from "@/lib/firebase/admin";
import { verifyAdminRequest } from "@/lib/adminAuth";
import { getR2PublicUrl, uploadBufferToR2 } from "@/lib/r2";
import { getServerCouplesExtraCredits } from "@/lib/couplesPricing";
import { getSystemRuntimeSettings } from "@/lib/systemSettings";
import { getDynamicTemplateById } from "@/lib/templateCatalog";
import {
  dispatchJobToWorker,
  extractDispatchDiagnostics,
  getWorkerConfig,
} from "@/lib/workerDispatch";

const MAX_SELFIE_BYTES = 10 * 1024 * 1024;
const USER_FRIENDLY_DISPATCH_ERROR =
  "We could not queue your job with the media worker. Your credits have been automatically refunded.";
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const ALLOWED_OUTPUT_TYPES = new Set<OutputType>([
  "selfie_pack",
  "video_5s",
  "video_10s",
  "video_30s",
]);

class InsufficientCreditsError extends Error {
  constructor(
    public readonly requiredCredits: number,
    public readonly availableCredits: number
  ) {
    super("Insufficient credits.");
  }
}

type AllowedImageMime = "image/jpeg" | "image/png" | "image/webp";

function detectImageMimeFromMagicBytes(buf: Buffer): AllowedImageMime | null {
  if (buf.length < 12) {
    return null;
  }

  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }

  if (
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

function normalizeDeclaredImageMime(rawType: string): string {
  const normalized = rawType.trim().toLowerCase();
  if (normalized === "image/jpg") {
    return "image/jpeg";
  }
  return normalized;
}

function getExtensionForMime(mimeType: AllowedImageMime): "jpg" | "png" | "webp" {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return "jpg";
  }
}

async function validateUploadedSelfie(
  entry: FormDataEntryValue | null,
  label: string
): Promise<
  | { ok: true; file: File; buffer: Buffer; mimeType: AllowedImageMime }
  | { ok: false; error: string }
> {
  if (!(entry instanceof File)) {
    return { ok: false, error: `${label} image file is required.` };
  }
  if (entry.size <= 0 || entry.size > MAX_SELFIE_BYTES) {
    return {
      ok: false,
      error: `${label} file must be between 1 byte and 10 MB.`,
    };
  }
  const declaredType = normalizeDeclaredImageMime(entry.type);
  if (
    declaredType &&
    declaredType !== "application/octet-stream" &&
    !ALLOWED_MIME_TYPES.has(declaredType)
  ) {
    return {
      ok: false,
      error: `${label}: Only JPEG, PNG, and WebP images are supported.`,
    };
  }
  const buffer = Buffer.from(await entry.arrayBuffer());
  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (
    !detectedMime ||
    (declaredType &&
      declaredType !== "application/octet-stream" &&
      declaredType !== detectedMime)
  ) {
    return {
      ok: false,
      error: `${label}: Uploaded file contents do not match a valid JPEG, PNG, or WebP image.`,
    };
  }
  return { ok: true, file: entry, buffer, mimeType: detectedMime };
}

async function refundFailedDispatch(
  jobId: string,
  userId: string,
  creditsToRefund: number,
  userFacingReason: string
): Promise<void> {
  const adminDb = getAdminDb();
  const jobRef = adminDb.collection("jobs").doc(jobId);
  const userRef = adminDb.collection("users").doc(userId);

  await adminDb.runTransaction(async (tx) => {
    const jobSnap = await tx.get(jobRef);
    if (!jobSnap.exists) {
      return;
    }

    const jobData = jobSnap.data() ?? {};
    if (jobData.status && jobData.status !== "queued") {
      return;
    }

    const nowIso = new Date().toISOString();

    if (!jobData.refunded && creditsToRefund > 0) {
      tx.update(userRef, {
        credits: FieldValue.increment(creditsToRefund),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.update(jobRef, {
        status: "failed",
        errorMessage: userFacingReason.slice(0, 400),
        refunded: true,
        updatedAt: nowIso,
      });
    } else {
      tx.update(jobRef, {
        status: "failed",
        errorMessage: userFacingReason.slice(0, 400),
        updatedAt: nowIso,
      });
    }
  });
}

export async function POST(req: NextRequest) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return NextResponse.json(
      { error: "Your session expired. Please sign in again." },
      { status: 401 }
    );
  }

  if (!decoded) {
    return NextResponse.json(
      { error: "Please sign in to continue." },
      { status: 401 }
    );
  }

  const runtimeSettings = await getSystemRuntimeSettings();
  if (runtimeSettings.pauseJobDispatch) {
    return NextResponse.json(
      {
        error:
          runtimeSettings.maintenanceBanner ||
          "Generation is temporarily paused for maintenance. Please try again shortly.",
      },
      { status: 503 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data upload." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  const selfie2Entry = formData.get("selfie2");
  const templateId = String(formData.get("templateId") ?? "").trim();
  const outputTypeRaw = String(formData.get("outputType") ?? "").trim();
  const characterSlotRaw = String(
    formData.get("characterSlot") ?? "auto"
  ).trim();
  const placementActionRaw = String(
    formData.get("placementAction") ?? ""
  ).trim();
  const selectedFaceIdsRaw = formData.get("selectedFaceIds");
  const dryRunRequested =
    String(formData.get("dryRun") ?? "").trim().toLowerCase() === "true";

  if (dryRunRequested) {
    const adminAuth = await verifyAdminRequest(req);
    if (!adminAuth.ok) {
      return NextResponse.json(
        { error: "Admin privileges required for prompt dry-run mode." },
        { status: 403 }
      );
    }
  }

  const template = await getDynamicTemplateById(templateId, {
    includeNonLive: false,
  });
  if (!template) {
    return NextResponse.json(
      { error: "Please pick a scene." },
      { status: 400 }
    );
  }

  if (!ALLOWED_OUTPUT_TYPES.has(outputTypeRaw as OutputType)) {
    return NextResponse.json(
      { error: "Please pick a format." },
      { status: 400 }
    );
  }
  const outputType = outputTypeRaw as OutputType;

  const hasDestinationImage = Boolean(
    template.annotations?.destination?.r2Url ||
      template.annotations?.destination?.localPath
  );
  if (
    (outputType === "video_10s" || outputType === "video_30s") &&
    !hasDestinationImage
  ) {
    return NextResponse.json(
      {
        error:
          "10s and 30s videos are locked for scenes without a base destination image. Please choose Selfie Pack or 5s Video.",
      },
      { status: 400 }
    );
  }

  const slotResult = CharacterSlotSchema.safeParse(characterSlotRaw);
  if (!slotResult.success) {
    return NextResponse.json(
      { error: "Invalid character slot selection." },
      { status: 400 }
    );
  }
  const characterSlot: CharacterSlot = slotResult.data;

  const duoCapable = Boolean(template.supportsCouplesMode);
  if (characterSlot === "duo_both" && !duoCapable) {
    return NextResponse.json(
      { error: "This scene does not support Couples Mode." },
      { status: 400 }
    );
  }

  const placementConfig = getTemplatePlacementConfig(template);
  let placementAction: CharacterPlacementAction = placementConfig.defaultAction;
  if (placementActionRaw) {
    const placementParsed =
      CharacterPlacementActionSchema.safeParse(placementActionRaw);
    if (!placementParsed.success) {
      return NextResponse.json(
        { error: "Invalid character placement mode selected." },
        { status: 400 }
      );
    }
    placementAction = placementParsed.data;
  }

  if (placementConfig.support === "add" && placementAction === "replace") {
    return NextResponse.json(
      {
        error:
          "This scene only supports adding your character alongside the crew.",
      },
      { status: 400 }
    );
  }
  if (placementConfig.support === "replace" && placementAction === "add") {
    return NextResponse.json(
      { error: "This scene only supports character replacement." },
      { status: 400 }
    );
  }

  let selectedFaceIds: string[] = [];
  if (typeof selectedFaceIdsRaw === "string" && selectedFaceIdsRaw.trim()) {
    let parsedIds: unknown;
    try {
      parsedIds = JSON.parse(selectedFaceIdsRaw);
    } catch {
      return NextResponse.json(
        { error: "Invalid selectedFaceIds payload." },
        { status: 400 }
      );
    }
    if (
      !Array.isArray(parsedIds) ||
      parsedIds.some((id) => typeof id !== "string" || !id.trim())
    ) {
      return NextResponse.json(
        { error: "selectedFaceIds must be an array of face IDs." },
        { status: 400 }
      );
    }
    selectedFaceIds = Array.from(
      new Set(parsedIds.map((id) => id.trim()))
    );
  }

  if (placementAction === "replace") {
    const detectedFaces = template.annotations?.base?.detectedFaces ?? [];
    if (detectedFaces.length > 0) {
      if (characterSlot === "duo_both" && detectedFaces.length < 2) {
        return NextResponse.json(
          {
            error:
              "Couples Mode replacement requires at least 2 detected faces in this scene.",
          },
          { status: 400 }
        );
      }

      const validFaceIds = new Set(detectedFaces.map((face) => face.faceId));
      if (selectedFaceIds.some((id) => !validFaceIds.has(id))) {
        return NextResponse.json(
          { error: "One or more selected face IDs are not valid for this scene." },
          { status: 400 }
        );
      }

      const maxSelectable = characterSlot === "duo_both" ? 2 : 1;
      if (selectedFaceIds.length > maxSelectable) {
        return NextResponse.json(
          {
            error: `Too many faces selected (${selectedFaceIds.length}; maximum is ${maxSelectable}).`,
          },
          { status: 400 }
        );
      }
    }
  } else {
    selectedFaceIds = [];
  }

  const selfie1Check = await validateUploadedSelfie(file, "Selfie");
  if (!selfie1Check.ok) {
    return NextResponse.json({ error: selfie1Check.error }, { status: 400 });
  }
  const fileBuffer = selfie1Check.buffer;
  const selfie1MimeType = selfie1Check.mimeType;

  let selfie2MimeType: AllowedImageMime | null = null;
  let selfie2Buffer: Buffer | null = null;
  if (selfie2Entry instanceof File && !duoCapable) {
    return NextResponse.json(
      { error: "This scene does not support Couples Mode." },
      { status: 400 }
    );
  }
  if (characterSlot === "duo_both" || selfie2Entry instanceof File) {
    const selfie2Check = await validateUploadedSelfie(
      selfie2Entry,
      "Second selfie"
    );
    if (!selfie2Check.ok) {
      return NextResponse.json(
        { error: selfie2Check.error },
        { status: 400 }
      );
    }
    selfie2MimeType = selfie2Check.mimeType;
    selfie2Buffer = selfie2Check.buffer;
  }

  const workerCfg = getWorkerConfig();
  if (!workerCfg) {
    return NextResponse.json(
      { error: "The Studio is not available right now. Please try again later." },
      { status: 503 }
    );
  }
  const { workerUrl, workerSecret } = workerCfg;

  await ensureUserProfile(decoded);

  const adminDb = getAdminDb();
  const isCouplesGeneration =
    characterSlot === "duo_both" || Boolean(selfie2Buffer);
  const couplesExtraCredits = getServerCouplesExtraCredits();
  const requiredCredits = dryRunRequested
    ? 0
    : getGenerationCost(outputType, {
        isCouplesMode: isCouplesGeneration,
        couplesExtraCredits,
      });
  const effectiveRequestedSlot: CharacterSlot = isCouplesGeneration
    ? "duo_both"
    : characterSlot;
  const baseAnnotation = template.annotations?.base;
  const inferredBaseAspect =
    baseAnnotation?.width && baseAnnotation?.height
      ? inferAspectRatioFromDimensions(
          baseAnnotation.width,
          baseAnnotation.height
        )
      : baseAnnotation?.aspectRatio && baseAnnotation.aspectRatio !== "auto"
        ? baseAnnotation.aspectRatio
        : undefined;
  const targetAspectRatio =
    inferredBaseAspect ??
    (template.defaultAspectRatio && template.defaultAspectRatio !== "auto"
      ? template.defaultAspectRatio
      : undefined) ??
    getTemplateTargetAspectRatio(template.id, outputType);
  const jobRef = adminDb.collection("jobs").doc();
  const jobId = jobRef.id;
  const ext = getExtensionForMime(selfie1MimeType);
  const rawImageKey = `uploads/raw/${decoded.uid}/${jobId}.${ext}`;
  const rawImageUrl = getR2PublicUrl(rawImageKey);

  const ext2 = selfie2MimeType ? getExtensionForMime(selfie2MimeType) : null;
  const rawSelfieKey2 = ext2
    ? `uploads/raw/${decoded.uid}/${jobId}-2.${ext2}`
    : undefined;
  const rawSelfieUrl2 = rawSelfieKey2 ? getR2PublicUrl(rawSelfieKey2) : undefined;

  let remainingCredits = 0;

  try {
    await adminDb.runTransaction(async (tx) => {
      const userRef = adminDb.collection("users").doc(decoded.uid);
      const userSnap = await tx.get(userRef);
      const userData = userSnap.data() ?? {};
      const currentCredits =
        typeof userData.credits === "number" ? userData.credits : 0;

      if (requiredCredits > 0 && currentCredits < requiredCredits) {
        throw new InsufficientCreditsError(requiredCredits, currentCredits);
      }

      remainingCredits = currentCredits - requiredCredits;
      const nowIso = new Date().toISOString();

      if (requiredCredits > 0) {
        tx.update(userRef, {
          credits: FieldValue.increment(-requiredCredits),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      tx.set(jobRef, {
        id: jobId,
        userId: decoded.uid,
        userEmail: decoded.email ?? "",
        templateId: template.id,
        outputType,
        creditsCharged: requiredCredits,
        status: "queued",
        progress: 5,
        rawImageKey,
        rawImageUrl,
        requestedSlot: effectiveRequestedSlot,
        placementAction,
        ...(selectedFaceIds.length > 0 ? { selectedFaceIds } : {}),
        targetAspectRatio,
        ...(dryRunRequested ? { dryRun: true } : {}),
        ...(rawSelfieKey2 ? { rawSelfieKey2 } : {}),
        ...(rawSelfieUrl2 ? { rawSelfieUrl2 } : {}),
        outputUrls: [],
        refunded: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });
  } catch (error) {
    if (error instanceof InsufficientCreditsError) {
      return NextResponse.json(
        {
          error: "You do not have enough credits for this.",
          requiredCredits: error.requiredCredits,
          availableCredits: error.availableCredits,
        },
        { status: 402 }
      );
    }

    console.error("Failed to create generation job transaction:", error);
    return NextResponse.json(
      { error: "We could not use your credits. Please try again." },
      { status: 500 }
    );
  }

  try {
    await uploadBufferToR2({
      key: rawImageKey,
      body: fileBuffer,
      contentType: selfie1MimeType,
      cacheControl: "private, max-age=86400",
    });

    if (rawSelfieKey2 && selfie2Buffer && selfie2MimeType) {
      await uploadBufferToR2({
        key: rawSelfieKey2,
        body: selfie2Buffer,
        contentType: selfie2MimeType,
        cacheControl: "private, max-age=86400",
      });
    }

    await dispatchJobToWorker(workerUrl, workerSecret, jobId);
  } catch (dispatchError) {
    const dispatchDiagnostics = extractDispatchDiagnostics(dispatchError);
    console.error("Rolling back job after worker dispatch error:", {
      jobId,
      workerUrl,
      ...dispatchDiagnostics,
    });

    try {
      const nowIso = new Date().toISOString();
      const { annotations: _omitAnnotations, ...templateSnapshot } = template;
      void _omitAnnotations;
      const errObj =
        dispatchError instanceof Error
          ? {
              name: dispatchError.name,
              message: dispatchError.message,
              ...(dispatchError.stack ? { stack: dispatchError.stack } : {}),
            }
          : {
              name: "DispatchError",
              message: String(dispatchError),
            };
      const dispatchTrace: JobDebugTrace = {
        jobId,
        runId: `dispatch_${Date.now()}`,
        attemptNumber: 1,
        userId: decoded.uid,
        userEmail: decoded.email ?? "",
        templateId: template.id,
        outputType,
        ...(dryRunRequested ? { dryRun: true } : {}),
        status: "dispatch_failed",
        currentStage: "worker_dispatch",
        failedStage: "worker_dispatch",
        startedAt: nowIso,
        updatedAt: nowIso,
        runtimeConfig: {
          aiMockMode: false,
          geminiDirectorModel: "",
          falImageModel: "",
          falVideoModel: "",
          falVideoResolution: "",
          enablePreviewWatermark: false,
          hasRetroAudioUrl: false,
          sharedVersion: SHARED_VERSION,
        },
        jobSnapshot: {
          id: jobId,
          userId: decoded.uid,
          userEmail: decoded.email ?? "",
          templateId: template.id,
          outputType,
          creditsCharged: requiredCredits,
          rawImageKey,
          rawImageUrl,
          requestedSlot: effectiveRequestedSlot,
          placementAction,
          ...(selectedFaceIds.length > 0 ? { selectedFaceIds } : {}),
          targetAspectRatio,
          ...(dryRunRequested ? { dryRun: true } : {}),
          ...(rawSelfieKey2 ? { rawSelfieKey2 } : {}),
          ...(rawSelfieUrl2 ? { rawSelfieUrl2 } : {}),
        },
        templateSnapshot: JSON.parse(JSON.stringify(templateSnapshot)) as Record<
          string,
          unknown
        >,
        annotationsSnapshot: {
          base: template.annotations?.base ?? null,
          destination: template.annotations?.destination ?? null,
        },
        imagePrep: [],
        imageGeneration: [],
        videoGeneration: [],
        outputs: { outputUrls: [] },
        dispatchDiagnostics: JSON.parse(
          JSON.stringify(dispatchDiagnostics)
        ) as Record<string, unknown>,
        refundResult: {
          refunded: true,
          creditsRefunded: requiredCredits,
        },
        error: errObj,
        events: [
          {
            stage: "worker_dispatch",
            status: "failed",
            timestamp: nowIso,
            details: JSON.parse(
              JSON.stringify(dispatchDiagnostics)
            ) as Record<string, unknown>,
          },
        ],
      };

      await adminDb
        .collection("debug_job_traces")
        .doc(jobId)
        .set(dispatchTrace);
    } catch (traceErr) {
      console.warn(
        `[generate] Failed to write dispatch failure debug trace for ${jobId}:`,
        traceErr
      );
    }

    try {
      await refundFailedDispatch(
        jobId,
        decoded.uid,
        requiredCredits,
        USER_FRIENDLY_DISPATCH_ERROR
      );
    } catch (refundError) {
      console.error(
        `CRITICAL: Failed to auto-refund job ${jobId} after dispatch error:`,
        refundError
      );
    }

    return NextResponse.json(
      {
        error: USER_FRIENDLY_DISPATCH_ERROR,
      },
      { status: 502 }
    );
  }

  return NextResponse.json(
    {
      jobId,
      status: "queued",
      creditsCharged: requiredCredits,
      remainingCredits,
      dryRun: dryRunRequested,
    },
    { status: 202 }
  );
}
