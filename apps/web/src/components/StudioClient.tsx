"use client";

/* eslint-disable @next/next/no-img-element */

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Bell,
  Bug,
  Camera,
  Check,
  CheckCircle2,
  Coins,
  Compass,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import {
  GAME_WORLDS,
  GENERATION_COSTS,
  getGenerationCost,
  getTemplatePlacementConfig,
  type CharacterPlacementAction,
  type CharacterSlot,
  type GenerationJob,
  type OutputType,
} from "@retro-studio/shared";
import { AssetSlot } from "@/components/AssetSlot";
import { FaceTargetPicker } from "@/components/FaceTargetPicker";
import { StudioSkeleton } from "@/components/StudioSkeleton";
import { useAuth } from "@/components/AuthProvider";
import { useMissionProgress } from "@/components/MissionProgressProvider";
import {
  Alert,
  AuthGate,
  Badge,
  Button,
  ButtonLink,
  Card,
  PaginationControls,
  buttonStyles,
} from "@/components/ui";
import { paginateItems } from "@/lib/pagination";

const SCENES_PAGE_SIZE = 6;
import { getTemplateAssetForTemplate, getWorldAsset } from "@/lib/assets";
import { getClientCouplesExtraCredits } from "@/lib/couplesPricing";
import { useLiveTemplates } from "@/lib/useLiveTemplates";
import {
  downloadAllJobImages,
  downloadJobZip,
  downloadSingleJobAsset,
} from "@/lib/downloads";
import {
  JOB_STATUS_LABELS,
  formatJobErrorMessage,
  isJobInProgress,
} from "@/lib/jobs";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const OUTPUT_OPTIONS = [
  GENERATION_COSTS.selfie_pack,
  GENERATION_COSTS.video_5s,
  GENERATION_COSTS.video_10s,
  GENERATION_COSTS.video_30s,
];

const PIPELINE_STEPS = [
  { key: "queued", label: "Queued" },
  { key: "generating_image", label: "Photos" },
  { key: "generating_video", label: "Animation" },
  { key: "post_processing", label: "Finishing" },
  { key: "completed", label: "Ready" },
] as const;

const FACE_TIPS = [
  "Even light on your face, nothing covering it",
  "Just you in the photo, centered",
  "Skip heavy filters and dark sunglasses",
  "JPEG, PNG or WebP, up to 10 MB",
];

const CHARACTER_SLOT_OPTIONS: Array<{
  value: CharacterSlot;
  label: string;
}> = [
  { value: "auto", label: "Auto" },
  { value: "male_lead", label: "Male lead" },
  { value: "female_lead", label: "Female lead" },
  { value: "duo_both", label: "Couples (2 photos)" },
];

const ADDITION_SLOT_OPTIONS: Array<{
  value: CharacterSlot;
  label: string;
}> = [
  { value: "auto", label: "Solo (1 person)" },
  { value: "duo_both", label: "Couples (1 photo each)" },
];

type SupportedSelfieMime = "image/jpeg" | "image/png" | "image/webp";

function detectSelfieMimeFromBytes(
  bytes: Uint8Array
): SupportedSelfieMime | null {
  if (bytes.length < 12) {
    return null;
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

async function normalizeAndValidateSelfieFile(
  file: File
): Promise<{ file: File } | { error: string }> {
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    return { error: "Image must be under 10 MB." };
  }

  let normalizedType = file.type.trim().toLowerCase();
  if (normalizedType === "image/jpg") {
    normalizedType = "image/jpeg";
  }

  if (ALLOWED_TYPES.has(normalizedType)) {
    if (file.type === normalizedType) {
      return { file };
    }
    return {
      file: new File([file], file.name || "selfie.jpg", {
        type: normalizedType,
        lastModified: file.lastModified,
      }),
    };
  }

  // Android gallery/document providers sometimes omit file.type or report application/octet-stream
  if (!normalizedType || normalizedType === "application/octet-stream") {
    try {
      const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      const detectedMime = detectSelfieMimeFromBytes(header);
      if (detectedMime) {
        const ext =
          detectedMime === "image/png"
            ? "png"
            : detectedMime === "image/webp"
              ? "webp"
              : "jpg";
        const safeName = file.name?.trim() || `selfie.${ext}`;
        return {
          file: new File([file], safeName, {
            type: detectedMime,
            lastModified: file.lastModified,
          }),
        };
      }
    } catch {
      // Fall through to validation error
    }
  }

  return { error: "Please upload a JPEG, PNG or WebP photo." };
}

type BriefingStep = 1 | 2 | 3 | 4;

const BRIEFING_TABS: Array<{
  step: BriefingStep;
  code: string;
  label: string;
}> = [
  { step: 1, code: "01", label: "World" },
  { step: 2, code: "02", label: "Scene" },
  { step: 3, code: "03", label: "Your selfie" },
  { step: 4, code: "04", label: "Format" },
];

function getStepIndex(job: GenerationJob): number {
  switch (job.status) {
    case "queued":
      return 0;
    case "generating_image":
      return 1;
    case "generating_video":
      return 2;
    case "post_processing":
      return 3;
    case "completed":
      return 4;
    default:
      return 0;
  }
}

export interface StudioClientProps {
  couplesExtraCredits?: number;
}

export function StudioClient({ couplesExtraCredits }: StudioClientProps = {}) {
  const extraCouplesCredits = getClientCouplesExtraCredits(couplesExtraCredits);
  const searchParams = useSearchParams();
  const { user, profile, adminRole, loading: authLoading, getIdToken } = useAuth();
  const isAdmin = Boolean(adminRole);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInput2Ref = useRef<HTMLInputElement | null>(null);
  const cameraInput2Ref = useRef<HTMLInputElement | null>(null);

  const { templates: liveTemplates, getById: getLiveTemplateById } =
    useLiveTemplates();
  const requestedTemplateId = searchParams.get("template");
  const initialTemplate =
    (requestedTemplateId
      ? getLiveTemplateById(requestedTemplateId)
      : undefined) ?? liveTemplates[0];

  const [activeStep, setActiveStep] = useState<BriefingStep>(
    requestedTemplateId && getLiveTemplateById(requestedTemplateId) ? 3 : 2
  );
  const [visitedStep4, setVisitedStep4] = useState(false);
  const [scenePage, setScenePage] = useState(1);
  const [notifiedWorlds, setNotifiedWorlds] = useState<Record<string, boolean>>(
    {}
  );

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [selectedFile2, setSelectedFile2] = useState<File | null>(null);
  const [previewUrl2, setPreviewUrl2] = useState<string | null>(null);
  const [isDragging2, setIsDragging2] = useState(false);

  const [templateId, setTemplateId] = useState<string>(initialTemplate.id);
  const [placementAction, setPlacementAction] =
    useState<CharacterPlacementAction>(
      () => getTemplatePlacementConfig(initialTemplate).defaultAction
    );
  const [characterSlot, setCharacterSlot] = useState<CharacterSlot>("auto");
  const [faceSelectionState, setFaceSelectionState] = useState<{
    templateId: string;
    mode: "solo" | "duo";
    ids: string[];
  } | null>(null);
  const [outputType, setOutputType] = useState<OutputType>(() => {
    const initialHasDest = Boolean(
      initialTemplate.annotations?.destination?.r2Url ||
        initialTemplate.annotations?.destination?.localPath
    );
    if (
      !initialHasDest &&
      (initialTemplate.recommendedOutput === "video_10s" ||
        initialTemplate.recommendedOutput === "video_30s")
    ) {
      return "selfie_pack";
    }
    return initialTemplate.recommendedOutput;
  });

  const {
    jobs,
    autoJobId,
    pendingLaunch,
    openLaunchOverlay,
    attachLaunchedJob,
    failLaunchOverlay,
  } = useMissionProgress();

  const [submitting, setSubmitting] = useState(false);
  const [dryRun, setDryRun] = useState(false);
  const [copiedDryRunKey, setCopiedDryRunKey] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [downloadingMode, setDownloadingMode] = useState<
    "single" | "all" | "zip" | null
  >(null);
  const [downloadProgressLabel, setDownloadProgressLabel] = useState<
    string | null
  >(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [dismissedJobId, setDismissedJobId] = useState<string | null>(null);

  const requestedJobId = searchParams.get("job");
  const resolvedJobId =
    activeJobId ??
    (requestedJobId && requestedJobId !== dismissedJobId
      ? requestedJobId
      : null) ??
    (autoJobId && autoJobId !== dismissedJobId ? autoJobId : null);

  const activeJob = resolvedJobId
    ? (jobs.find((j) => j.id === resolvedJobId) ?? null)
    : null;

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrl2) {
        URL.revokeObjectURL(previewUrl2);
      }
    };
  }, [previewUrl2]);

  async function applySelfieFile(slotIndex: 1 | 2, file: File | null) {
    setFormError(null);
    setUploadError(null);
    if (!file) {
      return;
    }

    const result = await normalizeAndValidateSelfieFile(file);
    if ("error" in result) {
      setUploadError(result.error);
      setFormError(result.error);
      return;
    }

    const normalizedFile = result.file;

    if (slotIndex === 1) {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      setSelectedFile(normalizedFile);
      setPreviewUrl(URL.createObjectURL(normalizedFile));
    } else {
      if (previewUrl2) {
        URL.revokeObjectURL(previewUrl2);
      }
      setSelectedFile2(normalizedFile);
      setPreviewUrl2(URL.createObjectURL(normalizedFile));
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    void applySelfieFile(1, file);
  }

  function handleFile2Change(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    void applySelfieFile(2, file);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    void applySelfieFile(1, e.dataTransfer.files?.[0] ?? null);
  }

  function handleDrop2(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging2(false);
    void applySelfieFile(2, e.dataTransfer.files?.[0] ?? null);
  }

  function clearSelfie(slotIndex?: 1 | 2) {
    setUploadError(null);
    if (!slotIndex || slotIndex === 1) {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      setSelectedFile(null);
      setPreviewUrl(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      if (cameraInputRef.current) {
        cameraInputRef.current.value = "";
      }
    }
    if (!slotIndex || slotIndex === 2) {
      if (previewUrl2) {
        URL.revokeObjectURL(previewUrl2);
      }
      setSelectedFile2(null);
      setPreviewUrl2(null);
      if (fileInput2Ref.current) {
        fileInput2Ref.current.value = "";
      }
      if (cameraInput2Ref.current) {
        cameraInput2Ref.current.value = "";
      }
    }
  }

  function selectTemplate(nextId: string) {
    setTemplateId(nextId);
    setFaceSelectionState(null);
    const tpl = getLiveTemplateById(nextId);
    if (tpl) {
      const tplHasDestination = Boolean(
        tpl.annotations?.destination?.r2Url ||
          tpl.annotations?.destination?.localPath
      );
      const nextRecommended =
        !tplHasDestination &&
        (tpl.recommendedOutput === "video_10s" ||
          tpl.recommendedOutput === "video_30s")
          ? "selfie_pack"
          : tpl.recommendedOutput;
      setOutputType(nextRecommended);
      const nextPlacement = getTemplatePlacementConfig(tpl);
      setPlacementAction(nextPlacement.defaultAction);
      if (nextPlacement.defaultAction === "add" && characterSlot !== "duo_both") {
        setCharacterSlot("auto");
      }
      const nextFaces = tpl.annotations?.base?.detectedFaces ?? [];
      if (
        nextPlacement.defaultAction === "replace" &&
        nextFaces.length === 1 &&
        characterSlot === "duo_both"
      ) {
        setCharacterSlot("auto");
      }
    }
    if (!tpl?.supportsCouplesMode) {
      setCharacterSlot("auto");
    }
  }

  function goToStep(nextStep: BriefingStep, shouldScroll = true) {
    setActiveStep(nextStep);
    if (nextStep === 4) {
      setVisitedStep4(true);
    }
    if (shouldScroll && typeof window !== "undefined") {
      const prefersReduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      const navEl = document.getElementById("studio-step-nav");
      if (navEl) {
        navEl.scrollIntoView({
          behavior: prefersReduced ? "auto" : "smooth",
          block: "start",
        });
      } else {
        window.scrollTo({
          top: 0,
          behavior: prefersReduced ? "auto" : "smooth",
        });
      }
    }
  }

  async function handleStudioDownload(
    jobId: string,
    mode: "single" | "all" | "zip"
  ) {
    setDownloadError(null);
    const token = await getIdToken();
    if (!token) {
      setDownloadError("Your session expired. Please sign in again.");
      return;
    }

    setDownloadingMode(mode);
    setDownloadProgressLabel(mode === "all" ? "Preparing..." : null);
    try {
      if (mode === "single") {
        await downloadSingleJobAsset({ jobId, index: 0, token });
      } else if (mode === "all") {
        await downloadAllJobImages({
          jobId,
          token,
          onProgress: (current, total) => {
            setDownloadProgressLabel(`${current}/${total}`);
          },
        });
      } else {
        await downloadJobZip({ jobId, token });
      }
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : "Download failed. Please try again."
      );
    } finally {
      setDownloadingMode(null);
      setDownloadProgressLabel(null);
    }
  }

  async function handleGenerate() {
    setFormError(null);

    if (!user) {
      setFormError("Sign in to create your selfie.");
      return;
    }

    const targetTpl = getLiveTemplateById(templateId) ?? liveTemplates[0];
    const targetDetectedFaces =
      targetTpl?.annotations?.base?.detectedFaces ?? [];
    const targetHasDetectedFaces = targetDetectedFaces.length > 0;
    const targetPlacementCfg = getTemplatePlacementConfig(targetTpl);
    const resolvedPlacement: CharacterPlacementAction =
      targetPlacementCfg.support === "add"
        ? "add"
        : targetPlacementCfg.support === "replace"
          ? "replace"
          : placementAction;
    const duoCapable =
      Boolean(targetTpl?.supportsCouplesMode) &&
      (resolvedPlacement !== "replace" ||
        !targetHasDetectedFaces ||
        targetDetectedFaces.length >= 2);
    const couplesActive = duoCapable && characterSlot === "duo_both";

    if (resolvedPlacement === "replace" && targetHasDetectedFaces) {
      const expectedCount = couplesActive ? 2 : 1;
      if (selectedFaceIds.length !== expectedCount) {
        setFormError(
          couplesActive
            ? "Pick 2 faces on the scene in Step 3 for Couples Mode."
            : "Pick the face to replace on the scene in Step 3."
        );
        goToStep(3);
        return;
      }
    }

    if (!selectedFile) {
      setFormError("Upload your selfie in Step 3 first.");
      goToStep(3);
      return;
    }

    if (couplesActive && !selectedFile2) {
      setFormError(
        "Couples Mode needs a second selfie in Step 3."
      );
      goToStep(3);
      return;
    }

    const cost = effectiveDryRun
      ? 0
      : getGenerationCost(outputType, {
          isCouplesMode: couplesActive,
          couplesExtraCredits: extraCouplesCredits,
        });
    const available = profile?.credits ?? 0;
    if (!effectiveDryRun && available < cost) {
      const surchargeNote =
        couplesActive && extraCouplesCredits > 0
          ? ` (includes +${extraCouplesCredits} credits for Couples Mode)`
          : "";
      setFormError(
        `This format costs ${cost} credits${surchargeNote}, and you have ${available}.`
      );
      return;
    }

    setSubmitting(true);
    if (typeof window !== "undefined") {
      const prefersReduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      window.scrollTo({
        top: 0,
        behavior: prefersReduced ? "auto" : "smooth",
      });
    }
    openLaunchOverlay({ templateId, outputType });

    try {
      const token = await getIdToken();
      if (!token) {
        const msg = "Your session expired. Please sign in again.";
        setFormError(msg);
        failLaunchOverlay(msg);
        return;
      }

      const body = new FormData();
      body.append("file", selectedFile);
      if (couplesActive && selectedFile2) {
        body.append("selfie2", selectedFile2);
      }
      body.append("templateId", templateId);
      body.append("outputType", outputType);
      body.append("placementAction", resolvedPlacement);
      if (
        resolvedPlacement === "replace" &&
        targetHasDetectedFaces &&
        selectedFaceIds.length > 0
      ) {
        body.append("selectedFaceIds", JSON.stringify(selectedFaceIds));
      }
      if (effectiveDryRun) {
        body.append("dryRun", "true");
      }
      body.append(
        "characterSlot",
        !duoCapable
          ? "auto"
          : resolvedPlacement === "add" && characterSlot !== "duo_both"
            ? "auto"
            : characterSlot
      );

      const response = await fetch("/api/generate", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body,
      });

      const payload = (await response.json().catch(() => null)) as {
        jobId?: string;
        error?: string;
      } | null;

      if (!response.ok || !payload?.jobId) {
        const msg =
          payload?.error ?? "We couldn't start your creation. Please try again.";
        setFormError(msg);
        failLaunchOverlay(msg);
        return;
      }

      setDismissedJobId(null);
      setActiveJobId(payload.jobId);
      attachLaunchedJob(payload.jobId);
    } catch {
      const msg = "Network error. Please try again.";
      setFormError(msg);
      failLaunchOverlay(msg);
    } finally {
      setSubmitting(false);
    }
  }

  const selectedTemplate =
    getLiveTemplateById(templateId) ?? liveTemplates[0];
  const placementConfig = getTemplatePlacementConfig(selectedTemplate);
  const effectivePlacementAction: CharacterPlacementAction =
    placementConfig.support === "add"
      ? "add"
      : placementConfig.support === "replace"
        ? "replace"
        : placementAction;
  const detectedFaces = selectedTemplate.annotations?.base?.detectedFaces ?? [];
  const hasDetectedFaces = detectedFaces.length > 0;
  const isDuoCapable =
    Boolean(selectedTemplate.supportsCouplesMode) &&
    (effectivePlacementAction !== "replace" ||
      !hasDetectedFaces ||
      detectedFaces.length >= 2);
  const effectiveDryRun = isAdmin && dryRun;
  const isCouplesMode = isDuoCapable && characterSlot === "duo_both";
  const activeCouplesSurcharge = isCouplesMode ? extraCouplesCredits : 0;
  const baseFormatCredits = getGenerationCost(outputType);
  const requiredCredits = effectiveDryRun
    ? 0
    : getGenerationCost(outputType, {
        isCouplesMode,
        couplesExtraCredits: extraCouplesCredits,
      });
  const currentCredits = profile?.credits ?? 0;
  const remainingCredits = currentCredits - requiredCredits;
  const hasEnoughCredits = effectiveDryRun || currentCredits >= requiredCredits;
  const selectionModeKey: "solo" | "duo" = isCouplesMode ? "duo" : "solo";
  const detectedFaceIdSet = new Set(detectedFaces.map((face) => face.faceId));
  const selectedFaceIds: string[] =
    effectivePlacementAction !== "replace" || !hasDetectedFaces
      ? []
      : faceSelectionState &&
          faceSelectionState.templateId === selectedTemplate.id &&
          faceSelectionState.mode === selectionModeKey
        ? faceSelectionState.ids.filter((id) => detectedFaceIdSet.has(id))
        : isCouplesMode && detectedFaces.length >= 2
          ? [detectedFaces[0].faceId, detectedFaces[1].faceId]
          : [detectedFaces[0].faceId];
  const selectedFaceLabels = selectedFaceIds
    .map((id) => detectedFaces.find((face) => face.faceId === id)?.label)
    .filter((label): label is string => Boolean(label));
  const allUploadsReady =
    Boolean(selectedFile) && (!isCouplesMode || Boolean(selectedFile2));
  const activeSlotOptions =
    effectivePlacementAction === "add"
      ? ADDITION_SLOT_OPTIONS
      : CHARACTER_SLOT_OPTIONS;
  const effectiveCharacterSlot: CharacterSlot =
    effectivePlacementAction === "add" && characterSlot !== "duo_both"
      ? "auto"
      : !isDuoCapable && characterSlot === "duo_both"
        ? "auto"
        : characterSlot;
  const selectedSlotLabel =
    effectivePlacementAction === "replace" && hasDetectedFaces
      ? isCouplesMode
        ? "Couples (2 faces)"
        : "Solo (1 face)"
      : (activeSlotOptions.find((opt) => opt.value === effectiveCharacterSlot)
          ?.label ?? "Auto");
  const selectedTemplateAsset = getTemplateAssetForTemplate(selectedTemplate);
  const activeJobTemplate =
    getLiveTemplateById(activeJob?.templateId ?? templateId) ??
    liveTemplates[0];

  if (authLoading) {
    return <StudioSkeleton />;
  }

  if (!user) {
    return (
      <AuthGate
        eyebrow="Sign in required"
        title="WELCOME TO THE STUDIO"
        description="Sign in to pick a scene, upload your selfie and follow your creation."
        loginLabel="Log in to Studio"
      />
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
      {/* Studio HUD Header */}
      <div className="mb-8 flex flex-col justify-between gap-4 border-b border-foreground/10 pb-6 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2">
            <p className="font-mono text-xs font-semibold tracking-[0.18em] text-primary uppercase">
              Era V Studio
            </p>
          </div>
          <h1 className="font-display mt-1.5 text-4xl tracking-wide text-foreground sm:text-5xl">
            YOUR STUDIO
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-xl border border-primary-soft/35 bg-primary/10 px-4 py-2.5 font-mono text-xs font-bold text-primary-pale">
            <Coins className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>BALANCE: {currentCredits} CR</span>
          </div>
          <ButtonLink
            href="/pricing"
            variant="secondary"
            size="sm"
            className="rounded-xl px-4 font-mono font-semibold hover:border-primary-soft/40"
          >
            + Add credits
          </ButtonLink>
        </div>
      </div>

      {/* Live Mission Progress HUD */}
      {activeJob ? (
        <motion.section
          id="studio-progress-hud"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
          className="mb-10 scroll-mt-24"
        >
          <Card variant="active">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="primary" size="sm">
                    {activeJobTemplate.name}
                  </Badge>
                  <Badge variant="neutral" size="sm" className="font-semibold">
                    {GENERATION_COSTS[activeJob.outputType].durationBadge}
                  </Badge>
                  {activeJob.dryRun ? (
                    <Badge variant="secondary" size="sm" className="font-mono">
                      DRY RUN
                    </Badge>
                  ) : null}
                  <span className="font-mono text-[10px] text-muted">
                    JOB: {activeJob.id.slice(0, 8).toUpperCase()}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-foreground">
                  {JOB_STATUS_LABELS[activeJob.status]}
                </h2>
              </div>

              <div className="flex items-center gap-3">
                <span className="font-mono text-2xl font-bold text-primary-light">
                  {String(activeJob.progress).padStart(2, "0")}%
                </span>
                {!isJobInProgress(activeJob.status) ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      setDismissedJobId(activeJob.id);
                      setActiveJobId(null);
                    }}
                    className="font-mono font-semibold text-muted-soft"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Start new</span>
                  </Button>
                ) : null}
              </div>
            </div>

            {activeJob.status !== "failed" ? (
              <>
                <div className="relative mt-4 h-2.5 w-full overflow-hidden rounded-full bg-foreground/10">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${activeJob.progress}%` }}
                    transition={{ duration: 0.45 }}
                    className="bg-brand-gradient-rich h-full rounded-full"
                  />
                  <progress
                    value={activeJob.progress}
                    max={100}
                    aria-label="Generation progress"
                    className="visually-hidden"
                  />
                </div>

                <ol className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                  {PIPELINE_STEPS.filter(
                    (step) =>
                      activeJob.outputType !== "selfie_pack" ||
                      (step.key !== "generating_video" &&
                        step.key !== "post_processing")
                  ).map((step) => {
                    const activeIndex = getStepIndex(activeJob);
                    const stepIndex = PIPELINE_STEPS.findIndex(
                      (s) => s.key === step.key
                    );
                    const isDone =
                      activeJob.status === "completed" ||
                      stepIndex < activeIndex;
                    const isCurrent =
                      activeJob.status !== "completed" &&
                      stepIndex === activeIndex;

                    return (
                      <li
                        key={step.key}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 font-mono text-[11px] ${
                          isDone
                            ? "border-success-soft/35 bg-success/10 text-success-pale"
                            : isCurrent
                              ? "border-primary-soft/45 bg-primary/15 text-primary-pale"
                              : "border-foreground/10 bg-foreground/[0.02] text-subtle"
                        }`}
                      >
                        {isDone ? (
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        ) : isCurrent ? (
                          <Loader2
                            className="h-3.5 w-3.5 shrink-0 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-current opacity-50" />
                        )}
                        <span className="truncate">{step.label}</span>
                      </li>
                    );
                  })}
                </ol>
              </>
            ) : (
              <Alert variant="error" className="mt-4 p-4">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-secondary-light"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      {formatJobErrorMessage(activeJob.errorMessage)}
                    </p>
                    {activeJob.refunded ? (
                      <p className="font-mono text-xs text-success-light">
                        REFUNDED: +{activeJob.creditsCharged} credits
                        returned to your balance
                      </p>
                    ) : null}
                  </div>
                </div>
              </Alert>
            )}

            {/* Completed Preview */}
            {activeJob.status === "completed" && activeJob.dryRun ? (
              <div className="mt-6 space-y-4 border-t border-foreground/10 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" size="xs" className="font-mono">
                        PROMPT DRY RUN RESULT
                      </Badge>
                      {activeJob.dryRunResult ? (
                        <span className="font-mono text-[11px] text-muted-soft">
                          Model: {activeJob.dryRunResult.selectedImageModel} • Slot:{" "}
                          {activeJob.dryRunResult.resolvedSlot}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted">
                      {activeJob.warningMessage ||
                        "Stopped early. No credits spent on image or video."}
                    </p>
                  </div>
                  <ButtonLink
                    href="/admin/jobs"
                    variant="secondary"
                    size="xs"
                    className="rounded-lg font-mono"
                  >
                    <Bug className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>View details in Admin</span>
                  </ButtonLink>
                </div>

                {activeJob.dryRunResult?.adaptedPrompts.length ? (
                  <div className="space-y-3">
                    {activeJob.dryRunResult.adaptedPrompts.map((promptText, idx) => {
                      const copyKey = `prompt-${idx}`;
                      const isCopied = copiedDryRunKey === copyKey;
                      return (
                        <div
                          key={copyKey}
                          className="space-y-2 rounded-xl border border-foreground/10 bg-background/80 p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-semibold text-primary-light uppercase">
                              Prompt #{idx + 1}
                            </span>
                            <Button
                              variant="secondary"
                              size="xs"
                              onClick={() => {
                                void navigator.clipboard
                                  ?.writeText(promptText)
                                  .then(() => {
                                    setCopiedDryRunKey(copyKey);
                                    setTimeout(() => {
                                      setCopiedDryRunKey((prev) =>
                                        prev === copyKey ? null : prev
                                      );
                                    }, 2000);
                                  });
                              }}
                              className="font-mono"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3 w-3 text-success-light" aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                  <span>Copy</span>
                                </>
                              )}
                            </Button>
                          </div>
                          <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-foreground">
                            {promptText}
                          </pre>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {activeJob.dryRunResult?.klingPrompt ? (
                  <div className="space-y-2 rounded-xl border border-foreground/10 bg-background/80 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-secondary-light uppercase">
                        Video Motion Prompt (Kling)
                      </span>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          const kp = activeJob.dryRunResult?.klingPrompt;
                          if (!kp) return;
                          void navigator.clipboard?.writeText(kp).then(() => {
                            setCopiedDryRunKey("kling");
                            setTimeout(() => {
                              setCopiedDryRunKey((prev) =>
                                prev === "kling" ? null : prev
                              );
                            }, 2000);
                          });
                        }}
                        className="font-mono"
                      >
                        {copiedDryRunKey === "kling" ? (
                          <>
                            <Check className="h-3 w-3 text-success-light" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </Button>
                    </div>
                    <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-foreground">
                      {activeJob.dryRunResult.klingPrompt}
                    </pre>
                  </div>
                ) : null}
              </div>
            ) : activeJob.status === "completed" &&
            activeJob.outputUrls.length > 0 ? (
              <div className="mt-6 border-t border-foreground/10 pt-5">
                {activeJob.outputType === "selfie_pack" ? (
                  <div
                    className={`grid grid-cols-2 gap-3 ${
                      activeJob.outputUrls.length > 3
                        ? "sm:grid-cols-5"
                        : "sm:grid-cols-3"
                    }`}
                  >
                    {activeJob.outputUrls.map((url, idx) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="group relative overflow-hidden rounded-xl border border-foreground/15 bg-black/50"
                      >
                        <img
                          src={url}
                          alt={`Generated Era V Farewell portrait ${idx + 1}`}
                          className="aspect-[4/5] w-full object-cover transition group-hover:scale-105"
                        />
                      </a>
                    ))}
                  </div>
                ) : (
                  <div className="grid items-center gap-6 md:grid-cols-12">
                    <div className="overflow-hidden rounded-xl border border-foreground/15 bg-black md:col-span-5">
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        poster={activeJob.thumbnailUrl}
                        src={activeJob.outputUrls[0]}
                        className="max-h-96 w-full object-contain"
                      />
                    </div>
                    <div className="space-y-3 md:col-span-7">
                      <h3 className="text-base font-bold text-foreground">
                        Your 1080p video is ready
                      </h3>
                      <p className="text-xs leading-relaxed text-muted-soft">
                        Download your MP4 or open your vault to find it later.
                        Files are kept for 14 days.
                      </p>
                      <div className="flex flex-wrap gap-3 pt-1">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={downloadingMode !== null}
                          onClick={() =>
                            void handleStudioDownload(activeJob.id, "single")
                          }
                          className="rounded-xl px-4 shadow-none"
                        >
                          {downloadingMode === "single" ? (
                            <Loader2
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Download className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>
                            {downloadingMode === "single"
                              ? "Preparing..."
                              : "Download MP4"}
                          </span>
                        </Button>
                        <ButtonLink
                          href="/gallery"
                          variant="secondary"
                          size="sm"
                          className="rounded-xl px-4 font-semibold"
                        >
                          Open My Vault
                        </ButtonLink>
                      </div>
                    </div>
                  </div>
                )}

                {activeJob.outputType === "selfie_pack" ? (
                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={downloadingMode !== null}
                      onClick={() =>
                        void handleStudioDownload(activeJob.id, "all")
                      }
                      className="rounded-xl px-4 font-semibold"
                    >
                      {downloadingMode === "all" ? (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Download className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {downloadingMode === "all"
                          ? downloadProgressLabel || "Saving..."
                          : `All ${activeJob.outputUrls.length} PNGs`}
                      </span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={downloadingMode !== null}
                      onClick={() =>
                        void handleStudioDownload(activeJob.id, "zip")
                      }
                      className="rounded-xl px-4 font-semibold"
                    >
                      {downloadingMode === "zip" ? (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Archive className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {downloadingMode === "zip"
                          ? "Zipping..."
                          : "Download ZIP"}
                      </span>
                    </Button>
                    <ButtonLink
                      href="/gallery"
                      variant="primary"
                      size="sm"
                      className="rounded-xl px-4 shadow-none"
                    >
                      Open My Vault
                    </ButtonLink>
                  </div>
                ) : null}
                {downloadError ? (
                  <Alert variant="error" className="mt-3 px-3.5 py-2.5 text-xs">
                    {downloadError}
                  </Alert>
                ) : null}
              </div>
            ) : null}
          </Card>
        </motion.section>
      ) : submitting && pendingLaunch && !pendingLaunch.error ? (
        <motion.section
          id="studio-progress-hud"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
          className="mb-10 scroll-mt-24"
        >
          <Card variant="active">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="primary" size="sm">
                    {(
                      getLiveTemplateById(pendingLaunch.templateId) ??
                      liveTemplates[0]
                    ).name}
                  </Badge>
                  <Badge variant="neutral" size="sm" className="font-semibold">
                    {GENERATION_COSTS[pendingLaunch.outputType].durationBadge}
                  </Badge>
                </div>
                <h2 className="text-lg font-bold text-foreground">
                  Uploading your selfie...
                </h2>
              </div>
              <span className="inline-flex items-center gap-2 font-mono text-sm font-bold text-primary-light">
                <Loader2
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                <span>STARTING</span>
              </span>
            </div>
            <div className="relative mt-4 h-2.5 w-full overflow-hidden rounded-full bg-foreground/10">
              <div className="bg-brand-gradient-rich h-full w-1/3 animate-pulse rounded-full" />
              <progress
                aria-label="Starting your creation"
                className="visually-hidden"
              />
            </div>
          </Card>
        </motion.section>
      ) : null}

      {/* Briefing Step Stepper Bar */}
      <nav
        id="studio-step-nav"
        aria-label="Studio steps"
        className="mb-6 scroll-mt-20"
      >
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {BRIEFING_TABS.map((tab) => {
            const isActive = activeStep === tab.step;
            const isComplete =
              (tab.step === 1 && true) ||
              (tab.step === 2 && Boolean(templateId)) ||
              (tab.step === 3 && allUploadsReady) ||
              (tab.step === 4 &&
                allUploadsReady &&
                visitedStep4 &&
                Boolean(outputType));

            return (
              <li key={tab.step}>
                <button
                  type="button"
                  onClick={() => goToStep(tab.step, false)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-left transition ${
                    isActive
                      ? "hud-active-border hud-glow-card text-foreground"
                      : "border-foreground/10 bg-surface/80 text-muted hover:border-foreground/25 hover:text-muted-soft"
                  }`}
                >
                  <div className="min-w-0">
                    <span className="block font-mono text-[10px] font-semibold tracking-widest text-primary">
                      STEP {tab.code}
                    </span>
                    <span className="block truncate text-xs font-bold sm:text-sm">
                      {tab.label}
                    </span>
                  </div>
                  {isComplete && !isActive ? (
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-success"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Main Mission Console + Loadout Sidebar */}
      <div className="grid items-start gap-8 lg:grid-cols-12">
        {/* Left 8 Columns: Animated Step Content */}
        <div className="min-w-0 lg:col-span-8">
          <AnimatePresence mode="wait">
            {activeStep === 1 ? (
              <motion.section
                key="step-1"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ duration: 0.2 }}
              >
                <Card variant="panel" className="p-5 sm:p-6">
                  <div className="mb-5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-mono text-[11px] tracking-widest text-primary uppercase">
                        Step 1 of 4
                      </p>
                      <h2 className="text-xl font-bold text-foreground">
                        Choose your world
                      </h2>
                    </div>
                    <Compass
                      className="h-5 w-5 text-primary"
                      aria-hidden="true"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {GAME_WORLDS.map((world) => {
                      const isLive = world.status === "live";
                      const worldAsset = getWorldAsset(world.assetSlotId);
                      const isNotified = Boolean(notifiedWorlds[world.id]);

                      return (
                        <Card
                          key={world.id}
                          variant={isLive ? "active" : "inset"}
                          padding="none"
                          className={`flex flex-col justify-between overflow-hidden transition ${
                            isLive ? "" : "opacity-80"
                          }`}
                        >
                          <div>
                            <AssetSlot
                              src={worldAsset.imageSrc}
                              alt={worldAsset.alt}
                              accentFrom={world.accentFrom}
                              accentTo={world.accentTo}
                              slotTag={worldAsset.slotTag}
                              className={`aspect-[16/9] w-full ${
                                isLive ? "" : "grayscale-[50%]"
                              }`}
                              overlay={
                                <Badge
                                  variant={
                                    isLive ? "primary-solid" : "overlay-muted"
                                  }
                                  size="xs"
                                  icon={
                                    !isLive ? (
                                      <Lock
                                        className="h-2.5 w-2.5"
                                        aria-hidden="true"
                                      />
                                    ) : undefined
                                  }
                                  className="absolute top-2.5 left-2.5 z-10"
                                >
                                  {world.eraTag}
                                </Badge>
                              }
                            />
                            <div className="p-4">
                              <h3 className="text-sm font-bold text-foreground">
                                {world.title}
                              </h3>
                              <p className="mt-1 text-xs text-muted">
                                {world.description}
                              </p>
                            </div>
                          </div>

                          <div className="border-t border-foreground/10 p-3.5">
                            {isLive ? (
                              <Button
                                variant="primary"
                                size="xs"
                                fullWidth
                                onClick={() => goToStep(2)}
                                className="shadow-none"
                              >
                                <span>Pick a Scene</span>
                                <ArrowRight
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </Button>
                            ) : (
                              <Button
                                variant={
                                  isNotified ? "accent-outline" : "secondary"
                                }
                                size="xs"
                                fullWidth
                                onClick={() =>
                                  setNotifiedWorlds((prev) => ({
                                    ...prev,
                                    [world.id]: !prev[world.id],
                                  }))
                                }
                                className="font-mono text-[11px] font-semibold"
                              >
                                <Bell
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>
                                  {isNotified ? "Alert Queued" : "Notify Me"}
                                </span>
                              </Button>
                            )}
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                </Card>
              </motion.section>
            ) : null}

            {activeStep === 2 ? (
              <motion.section
                key="step-2"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ duration: 0.2 }}
              >
                <Card variant="panel" className="p-5 sm:p-6">
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-mono text-[11px] tracking-widest text-primary uppercase">
                        Step 2 of 4
                      </p>
                      <h2 className="text-xl font-bold text-foreground">
                        Pick a scene
                      </h2>
                    </div>
                    <Badge variant="neutral" size="sm">
                      {liveTemplates.length} SCENES
                    </Badge>
                  </div>

                  {(() => {
                    const paginatedScenes = paginateItems(
                      liveTemplates,
                      scenePage,
                      SCENES_PAGE_SIZE
                    );
                    return (
                      <>
                        <div
                          role="radiogroup"
                          aria-label="Scene"
                          className="grid gap-4 sm:grid-cols-2"
                        >
                          {paginatedScenes.items.map((tpl, idx) => {
                            const selected = templateId === tpl.id;
                            const asset = getTemplateAssetForTemplate(tpl);

                            return (
                              <label
                                key={tpl.id}
                                className={`group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border transition ${
                                  selected
                                    ? "hud-active-border hud-glow-card"
                                    : "border-foreground/10 bg-background/70 hover:border-foreground/25"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="templateId"
                                  value={tpl.id}
                                  checked={selected}
                                  onChange={() => selectTemplate(tpl.id)}
                                  className="hidden"
                                />

                                <div>
                                  <AssetSlot
                                    src={asset.imageSrc}
                                    videoSrc={asset.videoSrc}
                                    alt={asset.alt}
                                    accentFrom={tpl.gradientFrom}
                                    accentTo={tpl.gradientTo}
                                    slotTag={asset.slotTag}
                                    priority={idx < 2}
                                    hoverPlayVideo
                                    clipBadgePosition="bottom-right"
                                    className="aspect-[16/10] w-full"
                                    imageClassName="group-hover:scale-105"
                                    overlay={
                                      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 p-4">
                                        <Badge variant="overlay" size="xs">
                                          {tpl.badge}
                                        </Badge>
                                        {selected ? (
                                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft text-background shadow">
                                            <Check
                                              className="h-3.5 w-3.5"
                                              aria-hidden="true"
                                            />
                                          </span>
                                        ) : (
                                          <Badge variant="overlay-muted" size="xs">
                                            {tpl.formatTag}
                                          </Badge>
                                        )}
                                      </div>
                                    }
                                  />

                                  <div className="p-4">
                                    <h3 className="text-sm font-bold text-foreground">
                                      {tpl.name}
                                    </h3>
                                    <p className="mt-0.5 text-xs font-medium text-primary-light">
                                      {tpl.tagline}
                                    </p>
                                    <p className="mt-2 text-xs leading-relaxed text-muted">
                                      {tpl.description}
                                    </p>
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>

                        <PaginationControls
                          currentPage={paginatedScenes.page}
                          totalItems={paginatedScenes.totalItems}
                          pageSize={SCENES_PAGE_SIZE}
                          onPageChange={setScenePage}
                          itemLabel="scenes"
                        />
                      </>
                    );
                  })()}

                  <div className="mt-6 flex items-center justify-between border-t border-foreground/10 pt-4 gap-2">
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => goToStep(1)}
                      className="px-4 py-2 font-semibold text-muted-soft"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Worlds</span>
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => goToStep(3)}
                      className="px-5 py-2 shadow-none"
                    >
                      <span>Add selfie</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </Card>
              </motion.section>
            ) : null}

            {activeStep === 3 ? (
              <motion.section
                key="step-3"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ duration: 0.2 }}
              >
                <Card variant="panel" className="p-5 sm:p-6">
                  <div className="mb-5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-mono text-[11px] tracking-widest text-primary uppercase">
                        Step 3 of 4
                      </p>
                      <h2 className="text-xl font-bold text-foreground">
                        {isCouplesMode
                          ? "Upload your two selfies"
                          : "Upload your selfie"}
                      </h2>
                    </div>
                    {(isCouplesMode ? Boolean(selectedFile || selectedFile2) : Boolean(selectedFile)) ? (
                      <button
                        type="button"
                        onClick={() => clearSelfie(isCouplesMode ? undefined : 1)}
                        className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-secondary-light uppercase hover:text-secondary-pale"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    ) : null}
                  </div>

                  {placementConfig.support === "both" ? (
                    <div className="mb-4 rounded-xl border border-foreground/10 bg-background/70 p-4">
                      <div className="mb-2.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-primary-light uppercase">
                          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Add or replace</span>
                        </span>
                        <span className="font-mono text-[10px] text-muted">
                          CHOOSE ONE
                        </span>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="Placement"
                        className="grid gap-2.5 sm:grid-cols-2"
                      >
                        {(
                          [
                            {
                              value: "add" as const,
                              title: "Join the scene",
                              desc: isCouplesMode
                                ? "Keep the original characters and add both of you, one on each side"
                                : "Keep the original characters and add yourself next to them",
                            },
                            {
                              value: "replace" as const,
                              title: "Replace a character",
                              desc: "Put your face on one of the characters in the scene",
                            },
                          ] as const
                        ).map((modeOpt) => {
                          const active =
                            effectivePlacementAction === modeOpt.value;
                          return (
                            <button
                              key={modeOpt.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => {
                                setPlacementAction(modeOpt.value);
                                setFaceSelectionState(null);
                                if (
                                  modeOpt.value === "add" &&
                                  characterSlot !== "duo_both"
                                ) {
                                  setCharacterSlot("auto");
                                }
                                if (
                                  modeOpt.value === "replace" &&
                                  hasDetectedFaces &&
                                  detectedFaces.length < 2 &&
                                  characterSlot === "duo_both"
                                ) {
                                  setCharacterSlot("auto");
                                }
                              }}
                              className={`rounded-xl border p-3 text-left transition ${
                                active
                                  ? "border-primary-soft bg-primary/15 text-foreground shadow-sm"
                                  : "border-foreground/10 bg-surface/80 text-muted-soft hover:border-foreground/25 hover:text-foreground"
                              }`}
                            >
                              <div className="font-mono text-xs font-bold tracking-wider text-primary-pale uppercase">
                                {modeOpt.title}
                              </div>
                              <p className="mt-1 text-[11px] leading-snug text-muted">
                                {modeOpt.desc}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : placementConfig.support === "add" ? (
                    <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-primary-soft/30 bg-primary/10 px-4 py-3">
                      <div className="flex items-center gap-2 text-xs text-primary-pale">
                        <UserPlus
                          className="h-4 w-4 shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        <span>
                          <strong>Join the crew:</strong> The original
                          characters stay in the photo and{" "}
                          {isCouplesMode
                            ? "both of you are added on each side."
                            : "you are added next to them."}
                        </span>
                      </div>
                      <Badge variant="primary-outline" size="xs">
                        ADD YOU
                      </Badge>
                    </div>
                  ) : null}

                  {effectivePlacementAction === "replace" && hasDetectedFaces ? (
                    <div className="mb-5 space-y-4 rounded-xl border border-foreground/10 bg-background/70 p-4">
                      {isDuoCapable ? (
                        <div>
                          <div className="mb-2.5 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-primary-light uppercase">
                              <Users
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Solo or couples</span>
                            </span>
                            <span className="font-mono text-[10px] text-muted">
                              {detectedFaces.length} FACES FOUND
                            </span>
                          </div>
                          <div
                            role="radiogroup"
                            aria-label="Solo or couples"
                            className="flex flex-wrap gap-2"
                          >
                            {(
                              [
                                {
                                  value: "auto" as const,
                                  label: "Solo (1 face)",
                                },
                                {
                                  value: "duo_both" as const,
                                  label:
                                    extraCouplesCredits > 0
                                      ? `Couples Mode (2 photos, +${extraCouplesCredits} CR)`
                                      : "Couples Mode (2 photos)",
                                },
                              ] as const
                            ).map((option) => {
                              const active =
                                (option.value === "duo_both" && isCouplesMode) ||
                                (option.value === "auto" && !isCouplesMode);
                              return (
                                <button
                                  key={option.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  onClick={() => {
                                    setCharacterSlot(option.value);
                                    setFaceSelectionState(null);
                                  }}
                                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                                    active
                                      ? "border-primary-soft bg-primary/20 text-primary-pale shadow-sm"
                                      : "border-foreground/10 bg-surface/80 text-muted-soft hover:border-foreground/25 hover:text-foreground"
                                  }`}
                                >
                                  {option.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}

                      <FaceTargetPicker
                        imageUrl={
                          selectedTemplate.annotations?.base?.r2Url ||
                          selectedTemplateAsset.imageSrc ||
                          ""
                        }
                        imageAlt={`${selectedTemplate.name} face target preview`}
                        faces={detectedFaces}
                        maxSelections={isCouplesMode ? 2 : 1}
                        selectedFaceIds={selectedFaceIds}
                        onChange={(nextIds) =>
                          setFaceSelectionState({
                            templateId: selectedTemplate.id,
                            mode: selectionModeKey,
                            ids: nextIds,
                          })
                        }
                      />
                    </div>
                  ) : isDuoCapable ? (
                    <div className="mb-5 rounded-xl border border-foreground/10 bg-background/70 p-4">
                      <div className="mb-2.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-primary-light uppercase">
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {effectivePlacementAction === "add"
                              ? "Solo or couples"
                              : "Who goes where"}
                          </span>
                        </span>
                        <span className="font-mono text-[10px] text-muted">
                          {effectivePlacementAction === "add"
                            ? "SOLO OR COUPLES"
                            : "COUPLES SCENE"}
                        </span>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="Who goes where"
                        className="flex flex-wrap gap-2"
                      >
                        {activeSlotOptions.map((option) => {
                          const active =
                            effectiveCharacterSlot === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => setCharacterSlot(option.value)}
                              className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                                active
                                  ? "border-primary-soft bg-primary/20 text-primary-pale shadow-sm"
                                  : "border-foreground/10 bg-surface/80 text-muted-soft hover:border-foreground/25 hover:text-foreground"
                              }`}
                            >
                              {option.value === "duo_both" &&
                              extraCouplesCredits > 0
                                ? `${option.label} (+${extraCouplesCredits} CR)`
                                : option.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <div
                    className={
                      isCouplesMode ? "grid gap-4 sm:grid-cols-2" : "block"
                    }
                  >
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      className={`relative min-w-0 overflow-hidden rounded-2xl border-2 border-dashed p-6 text-center transition ${
                        isDragging
                          ? "border-primary-soft bg-primary/10"
                          : "border-foreground/15 bg-background/80 hover:border-primary-soft/50"
                      }`}
                    >
                      {/* HUD Viewfinder Corner Brackets */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-3 left-3 h-4 w-4 border-t-2 border-l-2 border-primary-soft/60"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-3 right-3 h-4 w-4 border-t-2 border-r-2 border-primary-soft/60"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 border-b-2 border-l-2 border-secondary-soft/60"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-3 bottom-3 h-4 w-4 border-r-2 border-b-2 border-secondary-soft/60"
                      />

                      {previewUrl ? (
                        <div className="space-y-4">
                          {isCouplesMode ? (
                            <p className="font-mono text-[10px] font-semibold tracking-widest text-primary uppercase">
                              {effectivePlacementAction === "add"
                                ? "Added on the left"
                                : selectedFaceLabels[0]
                                  ? `Selfie 1: ${selectedFaceLabels[0]}`
                                  : "Main subject"}
                            </p>
                          ) : effectivePlacementAction === "replace" &&
                            selectedFaceLabels[0] ? (
                            <p className="font-mono text-[10px] font-semibold tracking-widest text-primary uppercase">
                              Replacing: {selectedFaceLabels[0]}
                            </p>
                          ) : null}
                          <div className="mx-auto max-w-[240px] overflow-hidden rounded-xl border border-primary-soft/40 bg-black shadow-lg">
                            <img
                              src={previewUrl}
                              alt="Uploaded selfie preview"
                              className="aspect-[4/5] w-full object-cover"
                            />
                          </div>
                          <p className="truncate font-mono text-xs text-muted-soft">
                            {selectedFile?.name} (
                            {selectedFile
                              ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                              : ""}
                            )
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            <div
                              className={buttonStyles({
                                variant: "secondary",
                                size: "xs",
                                className:
                                  "relative cursor-pointer overflow-hidden px-3.5 py-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                              })}
                            >
                              <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                aria-label="Replace selfie from gallery"
                                onChange={handleFileChange}
                                className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                              />
                              <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Gallery</span>
                            </div>
                            <div
                              className={buttonStyles({
                                variant: "accent-outline",
                                size: "xs",
                                className:
                                  "relative cursor-pointer overflow-hidden px-3.5 py-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                              })}
                            >
                              <input
                                ref={cameraInputRef}
                                type="file"
                                accept="image/*"
                                capture="user"
                                aria-label="Retake selfie with camera"
                                onChange={handleFileChange}
                                className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                              />
                              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Take Selfie</span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-3.5 rounded-xl py-8">
                          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-primary-soft/35 bg-primary/10 text-primary-light">
                            <Upload className="h-6 w-6" aria-hidden="true" />
                          </span>
                          <div className="space-y-1">
                            <p className="text-sm font-bold text-foreground">
                              {isCouplesMode
                                ? "Drop your selfie or choose below"
                                : "Drop your selfie here or choose below"}
                            </p>
                            <p className="font-mono text-xs text-muted">
                              JPEG, PNG OR WEBP, MAX 10 MB, DELETED AFTER 24H
                            </p>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                            <div
                              className={buttonStyles({
                                variant: "secondary",
                                size: "sm",
                                className:
                                  "relative cursor-pointer overflow-hidden px-4 py-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                              })}
                            >
                              <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                aria-label={
                                  isCouplesMode
                                    ? "Upload your first selfie from gallery"
                                    : "Upload your selfie from gallery"
                                }
                                onChange={handleFileChange}
                                className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                              />
                              <ImageIcon className="h-4 w-4" aria-hidden="true" />
                              <span>From Gallery</span>
                            </div>
                            <div
                              className={buttonStyles({
                                variant: "accent-outline",
                                size: "sm",
                                className:
                                  "relative cursor-pointer overflow-hidden px-4 py-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                              })}
                            >
                              <input
                                ref={cameraInputRef}
                                type="file"
                                accept="image/*"
                                capture="user"
                                aria-label={
                                  isCouplesMode
                                    ? "Take your first selfie with camera"
                                    : "Take a selfie with camera"
                                }
                                onChange={handleFileChange}
                                className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                              />
                              <Camera className="h-4 w-4" aria-hidden="true" />
                              <span>Take Selfie</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {isCouplesMode ? (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragging2(true);
                        }}
                        onDragLeave={() => setIsDragging2(false)}
                        onDrop={handleDrop2}
                        className={`relative min-w-0 overflow-hidden rounded-2xl border-2 border-dashed p-6 text-center transition ${
                          isDragging2
                            ? "border-secondary-soft bg-secondary/10"
                            : "border-foreground/15 bg-background/80 hover:border-secondary-soft/50"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute top-3 left-3 h-4 w-4 border-t-2 border-l-2 border-secondary-soft/60"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute top-3 right-3 h-4 w-4 border-t-2 border-r-2 border-secondary-soft/60"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 border-b-2 border-l-2 border-primary-soft/60"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-3 bottom-3 h-4 w-4 border-r-2 border-b-2 border-primary-soft/60"
                        />

                        {previewUrl2 ? (
                          <div className="space-y-4">
                            <p className="font-mono text-[10px] font-semibold tracking-widest text-secondary-light uppercase">
                              {effectivePlacementAction === "add"
                                ? "Added on the right"
                                : selectedFaceLabels[1]
                                  ? `Selfie 2: ${selectedFaceLabels[1]}`
                                  : "Partner"}
                            </p>
                            <div className="mx-auto max-w-[240px] overflow-hidden rounded-xl border border-secondary-soft/40 bg-black shadow-lg">
                              <img
                                src={previewUrl2}
                                alt="Second uploaded selfie preview"
                                className="aspect-[4/5] w-full object-cover"
                              />
                            </div>
                            <p className="truncate font-mono text-xs text-muted-soft">
                              {selectedFile2?.name} (
                              {selectedFile2
                                ? `${(selectedFile2.size / (1024 * 1024)).toFixed(2)} MB`
                                : ""}
                              )
                            </p>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <div
                                className={buttonStyles({
                                  variant: "secondary",
                                  size: "xs",
                                  className:
                                    "relative cursor-pointer overflow-hidden px-3.5 py-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                                })}
                              >
                                <input
                                  ref={fileInput2Ref}
                                  type="file"
                                  accept="image/*"
                                  aria-label="Replace partner selfie from gallery"
                                  onChange={handleFile2Change}
                                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                                />
                                <ImageIcon
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Gallery</span>
                              </div>
                              <div
                                className={buttonStyles({
                                  variant: "accent-outline",
                                  size: "xs",
                                  className:
                                    "relative cursor-pointer overflow-hidden px-3.5 py-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                                })}
                              >
                                <input
                                  ref={cameraInput2Ref}
                                  type="file"
                                  accept="image/*"
                                  capture="user"
                                  aria-label="Retake partner selfie with camera"
                                  onChange={handleFile2Change}
                                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                                />
                                <Camera
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Camera</span>
                              </div>
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => clearSelfie(2)}
                                aria-label="Remove partner selfie"
                                className="px-3 py-2 font-semibold text-secondary-light"
                              >
                                <Trash2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-3.5 rounded-xl py-8">
                            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-secondary-soft/35 bg-secondary/10 text-secondary-light">
                              <Users className="h-6 w-6" aria-hidden="true" />
                            </span>
                            <div className="space-y-1">
                              <p className="text-sm font-bold text-foreground">
                                Drop partner selfie or choose below
                              </p>
                              <p className="font-mono text-xs text-muted">
                                JPEG, PNG OR WEBP, MAX 10 MB
                              </p>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                              <div
                                className={buttonStyles({
                                  variant: "secondary",
                                  size: "sm",
                                  className:
                                    "relative cursor-pointer overflow-hidden px-4 py-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                                })}
                              >
                                <input
                                  ref={fileInput2Ref}
                                  type="file"
                                  accept="image/*"
                                  aria-label="Upload partner selfie from gallery"
                                  onChange={handleFile2Change}
                                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                                />
                                <ImageIcon className="h-4 w-4" aria-hidden="true" />
                                <span>From Gallery</span>
                              </div>
                              <div
                                className={buttonStyles({
                                  variant: "accent-outline",
                                  size: "sm",
                                  className:
                                    "relative cursor-pointer overflow-hidden px-4 py-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                                })}
                              >
                                <input
                                  ref={cameraInput2Ref}
                                  type="file"
                                  accept="image/*"
                                  capture="user"
                                  aria-label="Take partner selfie with camera"
                                  onChange={handleFile2Change}
                                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                                />
                                <Camera className="h-4 w-4" aria-hidden="true" />
                                <span>Take Selfie</span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>

                  {uploadError ? (
                    <Alert
                      variant="error"
                      className="mt-4 px-3.5 py-2.5 text-xs"
                    >
                      {uploadError}
                    </Alert>
                  ) : null}

                  {/* Face-Framing Tips */}
                  <div className="mt-5 rounded-xl border border-foreground/10 bg-background/70 p-4">
                    <p className="mb-2.5 font-mono text-xs font-semibold tracking-wider text-primary-light uppercase">
                      Photo tips
                    </p>
                    <ul className="grid gap-2 text-xs text-muted-soft sm:grid-cols-2">
                      {FACE_TIPS.map((tip) => (
                        <li key={tip} className="flex items-center gap-2">
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 flex items-center justify-between border-t border-foreground/10 pt-4 gap-2">
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => goToStep(2)}
                      className="px-4 py-2 font-semibold text-muted-soft"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Scenes</span>
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => goToStep(4)}
                      className="px-5 py-2 shadow-none"
                    >
                      <span>Choose format</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </Card>
              </motion.section>
            ) : null}

            {activeStep === 4 ? (
              <motion.section
                key="step-4"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ duration: 0.2 }}
              >
                <Card variant="panel" className="p-5 sm:p-6">
                  <div className="mb-5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-mono text-[11px] tracking-widest text-primary uppercase">
                        Step 4 of 4
                      </p>
                      <h2 className="text-xl font-bold text-foreground">
                        Choose your format
                      </h2>
                    </div>
                    <SlidersHorizontal
                      className="h-5 w-5 text-primary"
                      aria-hidden="true"
                    />
                  </div>

                  {activeCouplesSurcharge > 0 ? (
                    <div className="mb-4 flex items-center gap-2 rounded-xl border border-primary-soft/30 bg-primary/10 px-3.5 py-2.5 text-xs text-primary-pale">
                      <Users
                        className="h-4 w-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span>
                        Couples Mode is on. The totals below include
                        +{activeCouplesSurcharge} CR for two people.
                      </span>
                    </div>
                  ) : null}

                  <div
                    role="radiogroup"
                    aria-label="Format"
                    className="space-y-3"
                  >
                    {OUTPUT_OPTIONS.map((option) => {
                      const hasDestinationImage = Boolean(
                        selectedTemplate?.annotations?.destination?.r2Url ||
                          selectedTemplate?.annotations?.destination?.localPath
                      );
                      const lockedForScene =
                        !hasDestinationImage &&
                        (option.type === "video_10s" ||
                          option.type === "video_30s");
                      const selected = !lockedForScene && outputType === option.type;
                      const isPack = option.type === "selfie_pack";
                      const optionTotalCredits = getGenerationCost(
                        option.type,
                        {
                          isCouplesMode,
                          couplesExtraCredits: extraCouplesCredits,
                        }
                      );

                      return (
                        <label
                          key={option.type}
                          aria-disabled={lockedForScene || undefined}
                          className={`relative flex items-start justify-between gap-4 rounded-xl border p-4 transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary ${
                            lockedForScene
                              ? "cursor-not-allowed border-foreground/10 bg-background/40 opacity-55"
                              : selected
                                ? "cursor-pointer hud-active-border hud-glow-card"
                                : "cursor-pointer border-foreground/10 bg-background/70 hover:border-foreground/25"
                          }`}
                        >
                          <input
                            type="radio"
                            name="outputType"
                            value={option.type}
                            checked={selected}
                            disabled={lockedForScene}
                            onChange={() => {
                              if (lockedForScene) return;
                              setOutputType(option.type);
                              setVisitedStep4(true);
                            }}
                            className="sr-only appearance-none opacity-0 pointer-events-none outline-none"
                          />
                          <div className="flex items-start gap-3.5">
                            <span
                              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                                lockedForScene
                                  ? "border-foreground/10 bg-foreground/5 text-subtle"
                                  : selected
                                    ? "border-primary-soft/50 bg-primary/15 text-primary-light"
                                    : "border-foreground/10 bg-foreground/5 text-muted"
                              }`}
                            >
                              {lockedForScene ? (
                                <Lock className="h-4 w-4" aria-hidden="true" />
                              ) : isPack ? (
                                <ImageIcon
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Film className="h-4 w-4" aria-hidden="true" />
                              )}
                            </span>
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-foreground">
                                  {option.label}
                                </span>
                                <Badge variant="surface" size="xs">
                                  {option.durationBadge}
                                </Badge>
                                {lockedForScene ? (
                                  <Badge variant="neutral" size="xs">
                                    Locked
                                  </Badge>
                                ) : option.recommended ? (
                                  <Badge variant="gradient" size="xs">
                                    Popular
                                  </Badge>
                                ) : null}
                              </div>
                              <p className="text-xs leading-relaxed text-muted">
                                {lockedForScene
                                  ? "Requires a destination scene image. Pick a scene with a destination image to unlock 10s & 30s transitions."
                                  : option.description}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <Badge
                              variant={lockedForScene ? "neutral" : "primary-outline"}
                              size="md"
                              rounded="md"
                              className="shrink-0"
                            >
                              {optionTotalCredits} CR
                            </Badge>
                            {activeCouplesSurcharge > 0 ? (
                              <span className="font-mono text-[10px] text-muted">
                                {option.credits} + {activeCouplesSurcharge} CR couples
                              </span>
                            ) : null}
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="mt-6 flex items-center justify-between border-t border-foreground/10 pt-4">
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => goToStep(3)}
                      className="px-4 py-2 font-semibold text-muted-soft"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Upload</span>
                    </Button>
                    {/* <span className="font-mono text-xs text-muted">
                      Launch from the summary →
                    </span> */}
                  </div>
                </Card>
              </motion.section>
            ) : null}
          </AnimatePresence>
        </div>

        {/* Right 4 Columns: Persistent Mission Loadout & Launch Console */}
        <Card
          as="aside"
          variant="panel"
          className="space-y-5 sm:p-6 lg:sticky lg:top-24 lg:col-span-4"
        >
          <div className="flex items-center justify-between border-b border-foreground/10 pb-3">
            <span className="font-mono text-xs font-bold tracking-widest text-primary uppercase">
              Your order
            </span>
            <span className="font-mono text-[10px] text-muted">
              CH. V
            </span>
          </div>

          {/* Selected Scene Preview */}
          <div className="flex items-center gap-3">
            <AssetSlot
              src={selectedTemplateAsset.imageSrc}
              alt={selectedTemplateAsset.alt}
              accentFrom={selectedTemplate.gradientFrom}
              accentTo={selectedTemplate.gradientTo}
              priority
              className="h-16 w-16 shrink-0 rounded-xl border border-foreground/15"
            />
            <div className="min-w-0">
              <p className="font-mono text-[10px] text-secondary-soft uppercase">
                {selectedTemplate.eraTag}
              </p>
              <p className="truncate text-sm font-bold text-foreground">
                {selectedTemplate.name}
              </p>
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="font-mono text-[10px] text-primary-light underline underline-offset-2 hover:text-primary-pale"
              >
                Change scene
              </button>
            </div>
          </div>

          {/* Selfie Status */}
          <div className="flex items-center justify-between rounded-xl border border-foreground/10 bg-background/70 px-3.5 py-2.5 text-xs">
            <span className="text-muted">
              {isCouplesMode ? "Your selfies" : "Your selfie"}
            </span>
            {allUploadsReady ? (
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-success-light">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {isCouplesMode ? "2/2 ADDED" : "ADDED"}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="font-mono font-semibold text-primary-light hover:underline"
              >
                {selectedFile && isCouplesMode
                  ? "ADD 2ND PHOTO"
                  : "ADD PHOTO"}
              </button>
            )}
          </div>

          {placementConfig.support !== "replace" ? (
            <div className="flex items-center justify-between rounded-xl border border-foreground/10 bg-background/70 px-3.5 py-2.5 text-xs">
              <span className="text-muted">Scene mode</span>
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="font-mono font-semibold text-primary-light hover:underline"
              >
                {effectivePlacementAction === "add"
                  ? "JOIN THE CREW"
                  : "REPLACE A CHARACTER"}
              </button>
            </div>
          ) : null}

          {isDuoCapable ||
          (effectivePlacementAction === "replace" && hasDetectedFaces) ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-foreground/10 bg-background/70 px-3.5 py-2.5 text-xs">
              <span className="shrink-0 text-muted">
                {effectivePlacementAction === "replace" && hasDetectedFaces
                  ? "Faces to replace"
                  : "Who goes where"}
              </span>
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="truncate text-right font-mono font-semibold text-foreground hover:text-primary-light"
              >
                {effectivePlacementAction === "replace" &&
                selectedFaceLabels.length > 0
                  ? selectedFaceLabels.join(" + ")
                  : selectedSlotLabel}
              </button>
            </div>
          ) : null}

          {/* Format Summary */}
          <div className="flex items-center justify-between rounded-xl border border-foreground/10 bg-background/70 px-3.5 py-2.5 text-xs">
            <span className="text-muted">Format</span>
            <button
              type="button"
              onClick={() => goToStep(4)}
              className="font-mono font-semibold text-foreground hover:text-primary-light"
            >
              {GENERATION_COSTS[outputType].shortLabel} (
              {GENERATION_COSTS[outputType].durationBadge})
            </button>
          </div>

          {/* Admin Dry Run Toggle */}
          {isAdmin ? (
            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-secondary-soft/30 bg-secondary/10 px-3.5 py-3 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-mono font-bold text-secondary-light uppercase">
                  <Bug className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Prompt Dry Run (Admin)</span>
                </div>
                <p className="text-[11px] leading-snug text-muted-soft">
                  Admin only: runs the prompt step, costs 0 CR, no image or video
                </p>
              </div>
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                aria-label="Prompt Dry Run (Admin)"
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
            </label>
          ) : null}

          {/* Credit Telemetry */}
          <div className="space-y-2 border-t border-foreground/10 pt-4 text-xs">
            <div className="flex items-center justify-between text-muted">
              <span>Your balance</span>
              <span className="font-mono font-semibold text-foreground">
                {currentCredits} CR
              </span>
            </div>
            {effectiveDryRun ? (
              <div className="flex items-center justify-between text-muted">
                <span>Cost (Dry Run)</span>
                <span className="font-mono font-semibold text-secondary-light">
                  0 CR
                </span>
              </div>
            ) : activeCouplesSurcharge > 0 ? (
              <>
                <div className="flex items-center justify-between text-muted">
                  <span>Format</span>
                  <span className="font-mono font-semibold text-foreground">
                    -{baseFormatCredits} CR
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted">
                  <span>Couples Mode (2 people)</span>
                  <span className="font-mono font-semibold text-secondary-light">
                    -{activeCouplesSurcharge} CR
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted">
                  <span>Total</span>
                  <span className="font-mono font-semibold text-primary-light">
                    -{requiredCredits} CR
                  </span>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between text-muted">
                <span>Cost</span>
                <span className="font-mono font-semibold text-primary-light">
                  -{requiredCredits} CR
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-foreground/10 pt-2 text-sm font-bold text-foreground">
              <span>Remaining</span>
              <span
                className={`font-mono ${
                  hasEnoughCredits
                    ? "text-success-light"
                    : "text-secondary-soft"
                }`}
              >
                {hasEnoughCredits ? `${remainingCredits} CR` : "NOT ENOUGH CREDITS"}
              </span>
            </div>
          </div>

          {formError ? (
            <Alert variant="error" className="px-3.5 py-2.5 text-xs">
              {formError}
            </Alert>
          ) : null}

          <div className="space-y-2.5">
            {hasEnoughCredits ? (
              <Button
                variant="primary-rich"
                size="lg"
                fullWidth
                disabled={submitting || !allUploadsReady}
                onClick={() => void handleGenerate()}
              >
                {submitting ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {effectiveDryRun
                        ? "Launch Dry Run (0 CR)"
                        : `Create (${requiredCredits} CR)`}
                    </span>
                  </>
                )}
              </Button>
            ) : (
              <ButtonLink
                href="/pricing"
                variant="primary"
                size="lg"
                fullWidth
                className="shadow-none"
              >
                <Coins className="h-4 w-4" aria-hidden="true" />
                <span>Buy credits ({requiredCredits} CR needed)</span>
              </ButtonLink>
            )}

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted">
              <ShieldCheck
                className="h-3.5 w-3.5 text-primary"
                aria-hidden="true"
              />
              <span>Refunded automatically if something goes wrong.</span>
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
