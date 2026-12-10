import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  CharacterSlotSchema,
  getGenerationCost,
  getTemplateById,
  getTemplateTargetAspectRatio,
  isTemplateDuoCapable,
  type CharacterSlot,
  type OutputType,
} from "@retro-studio/shared";
import {
  ensureUserProfile,
  getAdminDb,
  verifyBearerToken,
} from "@/lib/firebase/admin";
import { getR2PublicUrl, uploadBufferToR2 } from "@/lib/r2";

const MAX_SELFIE_BYTES = 10 * 1024 * 1024;
const DEFAULT_WORKER_DISPATCH_TIMEOUT_MS = 20_000;
const WORKER_DISPATCH_RETRY_DELAY_MS = 600;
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

function isValidImageMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 12) {
    return false;
  }

  if (mimeType === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }

  if (mimeType === "image/png") {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }

  if (mimeType === "image/webp") {
    return (
      buf.toString("ascii", 0, 4) === "RIFF" &&
      buf.toString("ascii", 8, 12) === "WEBP"
    );
  }

  return false;
}

function getExtensionForMime(mimeType: string): "jpg" | "png" | "webp" {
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
): Promise<{ ok: true; file: File; buffer: Buffer } | { ok: false; error: string }> {
  if (!(entry instanceof File)) {
    return { ok: false, error: `${label} image file is required.` };
  }
  if (entry.size <= 0 || entry.size > MAX_SELFIE_BYTES) {
    return {
      ok: false,
      error: `${label} file must be between 1 byte and 10 MB.`,
    };
  }
  if (!ALLOWED_MIME_TYPES.has(entry.type)) {
    return {
      ok: false,
      error: `${label}: Only JPEG, PNG, and WebP images are supported.`,
    };
  }
  const buffer = Buffer.from(await entry.arrayBuffer());
  if (!isValidImageMagicBytes(buffer, entry.type)) {
    return {
      ok: false,
      error: `${label}: Uploaded file contents do not match a valid JPEG, PNG, or WebP image.`,
    };
  }
  return { ok: true, file: entry, buffer };
}

function getCouplesExtraCredits(): number {
  const parsed = Number.parseInt(
    process.env.COUPLES_MODE_EXTRA_CREDITS ?? "0",
    10
  );
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function getWorkerDispatchTimeoutMs(): number {
  const parsed = Number.parseInt(
    process.env.WORKER_DISPATCH_TIMEOUT_MS ?? "",
    10
  );
  if (!Number.isFinite(parsed)) {
    return DEFAULT_WORKER_DISPATCH_TIMEOUT_MS;
  }
  return Math.min(60_000, Math.max(3_000, parsed));
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

function isTransientDispatchError(error: unknown, status?: number): boolean {
  if (typeof status === "number") {
    return status === 502 || status === 503 || status === 504;
  }
  return !isTimeoutError(error);
}

function extractDispatchDiagnostics(error: unknown): {
  name: string;
  message: string;
  causeCode?: string;
} {
  if (!(error instanceof Error)) {
    return { name: "UnknownError", message: String(error) };
  }
  const cause = (error as { cause?: unknown }).cause;
  const causeCode =
    cause &&
    typeof cause === "object" &&
    "code" in cause &&
    typeof (cause as { code?: unknown }).code === "string"
      ? (cause as { code: string }).code
      : undefined;

  return {
    name: error.name,
    message: error.message,
    ...(causeCode ? { causeCode } : {}),
  };
}

async function dispatchJobToWorker(
  workerUrl: string,
  workerSecret: string,
  jobId: string
): Promise<void> {
  const timeoutMs = getWorkerDispatchTimeoutMs();

  for (let attempt = 0; attempt < 2; attempt++) {
    let response: Response;
    try {
      response = await fetch(`${workerUrl}/process-job`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Worker-Secret": workerSecret,
        },
        body: JSON.stringify({ jobId }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (networkError) {
      if (attempt === 0 && isTransientDispatchError(networkError)) {
        await new Promise((resolve) =>
          setTimeout(resolve, WORKER_DISPATCH_RETRY_DELAY_MS)
        );
        continue;
      }
      throw networkError;
    }

    if (response.ok) {
      return;
    }

    const detail = await response.text().catch(() => "");
    const statusErr = new Error(
      `Worker returned ${response.status}: ${detail.slice(0, 200)}`
    );
    if (attempt === 0 && isTransientDispatchError(statusErr, response.status)) {
      await new Promise((resolve) =>
        setTimeout(resolve, WORKER_DISPATCH_RETRY_DELAY_MS)
      );
      continue;
    }
    throw statusErr;
  }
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
      { error: "Invalid or expired session token." },
      { status: 401 }
    );
  }

  if (!decoded) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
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

  const template = getTemplateById(templateId);
  if (!template) {
    return NextResponse.json(
      { error: "Invalid preset template selected." },
      { status: 400 }
    );
  }

  if (!ALLOWED_OUTPUT_TYPES.has(outputTypeRaw as OutputType)) {
    return NextResponse.json(
      { error: "Invalid output format selected." },
      { status: 400 }
    );
  }
  const outputType = outputTypeRaw as OutputType;

  const slotResult = CharacterSlotSchema.safeParse(characterSlotRaw);
  if (!slotResult.success) {
    return NextResponse.json(
      { error: "Invalid character slot selection." },
      { status: 400 }
    );
  }
  const characterSlot: CharacterSlot = slotResult.data;

  const duoCapable = isTemplateDuoCapable(template.id);
  if (characterSlot === "duo_both" && !duoCapable) {
    return NextResponse.json(
      { error: "Couples Mode is not supported for the selected scene." },
      { status: 400 }
    );
  }

  const selfie1Check = await validateUploadedSelfie(file, "Selfie");
  if (!selfie1Check.ok) {
    return NextResponse.json({ error: selfie1Check.error }, { status: 400 });
  }
  const fileBuffer = selfie1Check.buffer;
  const selfie1File = selfie1Check.file;

  let selfie2File: File | null = null;
  let selfie2Buffer: Buffer | null = null;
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
    selfie2File = selfie2Check.file;
    selfie2Buffer = selfie2Check.buffer;
  }

  const workerUrl = process.env.WORKER_URL?.trim().replace(/\/+$/, "");
  const workerSecret = process.env.WORKER_SHARED_SECRET?.trim();
  if (!workerUrl || !workerSecret) {
    return NextResponse.json(
      { error: "Generation worker is not configured yet." },
      { status: 503 }
    );
  }

  await ensureUserProfile(decoded);

  const adminDb = getAdminDb();
  const baseCredits = getGenerationCost(outputType);
  const couplesExtraCredits =
    characterSlot === "duo_both" ? getCouplesExtraCredits() : 0;
  const requiredCredits = baseCredits + couplesExtraCredits;
  const targetAspectRatio = getTemplateTargetAspectRatio(
    template.id,
    outputType
  );
  const jobRef = adminDb.collection("jobs").doc();
  const jobId = jobRef.id;
  const ext = getExtensionForMime(selfie1File.type);
  const rawImageKey = `uploads/raw/${decoded.uid}/${jobId}.${ext}`;
  const rawImageUrl = getR2PublicUrl(rawImageKey);

  const ext2 = selfie2File ? getExtensionForMime(selfie2File.type) : null;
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

      if (currentCredits < requiredCredits) {
        throw new InsufficientCreditsError(requiredCredits, currentCredits);
      }

      remainingCredits = currentCredits - requiredCredits;
      const nowIso = new Date().toISOString();

      tx.update(userRef, {
        credits: FieldValue.increment(-requiredCredits),
        updatedAt: FieldValue.serverTimestamp(),
      });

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
        requestedSlot: characterSlot,
        targetAspectRatio,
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
          error: "Insufficient credits for this generation.",
          requiredCredits: error.requiredCredits,
          availableCredits: error.availableCredits,
        },
        { status: 402 }
      );
    }

    console.error("Failed to create generation job transaction:", error);
    return NextResponse.json(
      { error: "Unable to reserve credits for generation. Please try again." },
      { status: 500 }
    );
  }

  try {
    await uploadBufferToR2({
      key: rawImageKey,
      body: fileBuffer,
      contentType: selfie1File.type,
      cacheControl: "private, max-age=86400",
    });

    if (rawSelfieKey2 && selfie2Buffer && selfie2File) {
      await uploadBufferToR2({
        key: rawSelfieKey2,
        body: selfie2Buffer,
        contentType: selfie2File.type,
        cacheControl: "private, max-age=86400",
      });
    }

    await dispatchJobToWorker(workerUrl, workerSecret, jobId);
  } catch (dispatchError) {
    console.error("Rolling back job after worker dispatch error:", {
      jobId,
      workerUrl,
      ...extractDispatchDiagnostics(dispatchError),
    });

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
    },
    { status: 202 }
  );
}
