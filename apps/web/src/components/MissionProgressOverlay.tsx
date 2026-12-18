"use client";

import { useEffect, useId, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderKanban,
  Loader2,
  X,
} from "lucide-react";
import {
  GENERATION_COSTS,
  RETRO_TEMPLATES,
  getTemplateById,
  type GenerationJob,
} from "@retro-studio/shared";
import { useMissionProgress } from "@/components/MissionProgressProvider";
import { Alert, Badge, Button } from "@/components/ui";
import {
  JOB_STATUS_LABELS,
  formatJobErrorMessage,
  isJobInProgress,
} from "@/lib/jobs";

const PIPELINE_STEPS = [
  { key: "queued", label: "Queued" },
  { key: "generating_image", label: "Photos" },
  { key: "generating_video", label: "Animation" },
  { key: "post_processing", label: "Finishing" },
  { key: "completed", label: "Ready" },
] as const;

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

function scrollSmoothToTopOrTarget(targetId?: string) {
  if (typeof window === "undefined") {
    return;
  }
  const prefersReduced = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;
  const behavior: ScrollBehavior = prefersReduced ? "auto" : "smooth";

  if (targetId) {
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior, block: "start" });
      return;
    }
  }
  window.scrollTo({ top: 0, behavior });
}

export function MissionProgressOverlay() {
  const pathname = usePathname();
  const router = useRouter();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const {
    jobs,
    runningJobs,
    overlayOpen,
    overlayMode,
    focusedJobId,
    pendingLaunch,
    closeOverlay,
  } = useMissionProgress();

  // Fallback light-dismiss for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if ("closedBy" in HTMLDialogElement.prototype) {
      return;
    }

    let pressedOutside = false;

    const isOutside = (e: PointerEvent): boolean => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);

    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  // Sync overlayOpen state with native top-layer modal dialog
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (overlayOpen && !dialog.open) {
      dialog.showModal();
    } else if (!overlayOpen && dialog.open) {
      dialog.close();
    }
  }, [overlayOpen]);

  const isOnStudio =
    pathname === "/studio" || Boolean(pathname?.startsWith("/studio/"));
  const isOnVault =
    pathname === "/gallery" || Boolean(pathname?.startsWith("/gallery/"));

  const trackedJob = focusedJobId
    ? (jobs.find((j) => j.id === focusedJobId) ?? null)
    : null;

  function handleDismiss() {
    closeOverlay();
    if (isOnStudio) {
      scrollSmoothToTopOrTarget("studio-progress-hud");
    }
  }

  function handleCheckInMediaVault() {
    closeOverlay();
    if (isOnVault) {
      scrollSmoothToTopOrTarget();
    } else {
      router.push("/gallery");
    }
  }

  const pendingTemplate = pendingLaunch
    ? (getTemplateById(pendingLaunch.templateId) ?? RETRO_TEMPLATES[0])
    : null;
  const trackedTemplate = trackedJob
    ? (getTemplateById(trackedJob.templateId) ?? RETRO_TEMPLATES[0])
    : null;

  const isLaunchMode = overlayMode === "launch";
  const latestFallbackJob = !isLaunchMode && runningJobs.length === 0 ? jobs[0] : null;
  const isPreQueueFailure = isLaunchMode && Boolean(pendingLaunch?.error);
  const isLaunchFailure =
    isLaunchMode &&
    Boolean(pendingLaunch?.error || trackedJob?.status === "failed");

  const eyebrowText = isLaunchMode
    ? "LIVE PROGRESS"
    : runningJobs.length > 0
      ? `IN PROGRESS (${runningJobs.length})`
      : "PROGRESS COMPLETE";

  const headingText = isLaunchMode
    ? pendingLaunch?.error
      ? "COULD NOT START"
      : trackedJob?.status === "completed"
        ? "ALL DONE"
        : trackedJob?.status === "failed"
          ? "SOMETHING WENT WRONG"
          : "CREATING YOUR SELFIE"
    : runningJobs.length > 0
      ? "IN PROGRESS"
      : "ALL FINISHED";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={closeOverlay}
      {...({ closedby: "any" } as Record<string, string>)}
      className="mission-dialog m-auto max-h-[90dvh] w-[min(94vw,640px)] overflow-y-auto rounded-2xl border border-primary-soft/30 bg-background p-0 text-foreground shadow-2xl"
    >
      <div className="flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-foreground/10 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  pendingLaunch?.error || trackedJob?.status === "failed"
                    ? "bg-secondary"
                    : trackedJob?.status === "completed" ||
                        (!isLaunchMode && runningJobs.length === 0)
                      ? "bg-success"
                      : "hud-live-dot bg-primary"
                }`}
                aria-hidden="true"
              />
              <p className="truncate font-mono text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">
                {eyebrowText}
              </p>
            </div>
            <h1
              id={titleId}
              className="font-display mt-1 text-2xl tracking-wide text-foreground sm:text-3xl"
            >
              {headingText}
            </h1>
          </div>

          <Button
            variant="secondary"
            size="icon"
            autoFocus
            onClick={handleDismiss}
            aria-label="Close progress window"
            className="shrink-0 text-muted-soft hover:bg-foreground/15"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-5 sm:px-6">
          {isLaunchMode ? (
            pendingLaunch?.error ? (
              <Alert variant="error" className="p-4">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-secondary-light"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="font-semibold">{pendingLaunch.error}</p>
                    <p className="text-xs text-muted-soft">
                      Close this window to change your photo or settings in
                      the Studio.
                    </p>
                  </div>
                </div>
              </Alert>
            ) : !trackedJob && pendingLaunch && pendingTemplate ? (
              <div className="hud-active-border hud-glow-card space-y-4 rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="primary" size="sm">
                      {pendingTemplate.name}
                    </Badge>
                    <Badge variant="neutral" size="sm" className="font-semibold">
                      {GENERATION_COSTS[pendingLaunch.outputType].durationBadge}
                    </Badge>
                  </div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-primary-light">
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                    <span>QUEUING</span>
                  </span>
                </div>

                <p className="text-sm font-bold text-foreground">
                  Uploading your selfie...
                </p>

                <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-foreground/10">
                  <div className="bg-brand-gradient-rich h-full w-1/3 animate-pulse rounded-full" />
                  <progress
                    aria-label="Starting your creation"
                    className="visually-hidden"
                  />
                </div>
              </div>
            ) : trackedJob && trackedTemplate ? (
              <div className="hud-active-border hud-glow-card space-y-4 rounded-2xl p-5">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="primary" size="sm">
                        {trackedTemplate.name}
                      </Badge>
                      <Badge
                        variant="neutral"
                        size="sm"
                        className="font-semibold"
                      >
                        {GENERATION_COSTS[trackedJob.outputType].durationBadge}
                      </Badge>
                      {trackedJob.dryRun ? (
                        <Badge variant="secondary" size="sm" className="font-mono">
                          DRY RUN
                        </Badge>
                      ) : null}
                      <span className="font-mono text-[10px] text-muted">
                        JOB_ID: {trackedJob.id.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-foreground">
                      {JOB_STATUS_LABELS[trackedJob.status]}
                    </h2>
                  </div>

                  <span className="font-mono text-2xl font-bold text-primary-light">
                    {String(trackedJob.progress).padStart(2, "0")}%
                  </span>
                </div>

                {trackedJob.status !== "failed" ? (
                  <>
                    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-foreground/10">
                      <div
                        style={{ width: `${trackedJob.progress}%` }}
                        className="bg-brand-gradient-rich h-full rounded-full transition-[width] duration-300"
                      />
                      <progress
                        value={trackedJob.progress}
                        max={100}
                        aria-label="Creation progress"
                        className="visually-hidden"
                      />
                    </div>

                    <ol className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                      {PIPELINE_STEPS.filter(
                        (step) =>
                          trackedJob.outputType !== "selfie_pack" ||
                          (step.key !== "generating_video" &&
                            step.key !== "post_processing")
                      ).map((step) => {
                        const activeIndex = getStepIndex(trackedJob);
                        const stepIndex = PIPELINE_STEPS.findIndex(
                          (s) => s.key === step.key
                        );
                        const isDone =
                          trackedJob.status === "completed" ||
                          stepIndex < activeIndex;
                        const isCurrent =
                          trackedJob.status !== "completed" &&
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

                    {trackedJob.status === "completed" &&
                    trackedJob.warningMessage ? (
                      <div className="flex items-start gap-2 rounded-lg border border-primary-soft/30 bg-primary/10 px-3 py-2 text-xs text-primary-pale">
                        <AlertTriangle
                          className="mt-0.5 h-4 w-4 shrink-0 text-primary-light"
                          aria-hidden="true"
                        />
                        <span>{trackedJob.warningMessage}</span>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <Alert variant="error" className="p-3.5">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-secondary-light"
                        aria-hidden="true"
                      />
                      <div className="space-y-1">
                        <p className="font-semibold">
                          {formatJobErrorMessage(trackedJob.errorMessage)}
                        </p>
                        {trackedJob.refunded ? (
                          <p className="font-mono text-xs text-success-light">
                            REFUNDED: +{trackedJob.creditsCharged} CR RESTORED
                            TO BALANCE
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </Alert>
                )}

                {isJobInProgress(trackedJob.status) ? (
                  <p className="text-xs text-muted">
                    You can stay here or open your vault. Your creation
                    keeps going in the background.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-muted">
                Following your latest creation.
              </p>
            )
          ) : runningJobs.length > 0 ? (
            <ul className="space-y-3">
              {runningJobs.map((job) => {
                const tpl =
                  getTemplateById(job.templateId) ?? RETRO_TEMPLATES[0];
                const costInfo = GENERATION_COSTS[job.outputType];

                return (
                  <li
                    key={job.id}
                    className="rounded-xl border border-primary-soft/30 bg-surface/90 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="primary" size="xs">
                            {tpl.name}
                          </Badge>
                          <Badge variant="neutral" size="xs">
                            {costInfo.durationBadge}
                          </Badge>
                          <span className="font-mono text-[10px] text-muted">
                            JOB_ID: {job.id.slice(0, 8).toUpperCase()}
                          </span>
                        </div>
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Loader2
                            className="h-3.5 w-3.5 shrink-0 animate-spin text-primary"
                            aria-hidden="true"
                          />
                          <span>{JOB_STATUS_LABELS[job.status]}</span>
                        </p>
                      </div>

                      <span className="font-mono text-lg font-bold text-primary-light">
                        {String(job.progress).padStart(2, "0")}%
                      </span>
                    </div>

                    <div className="relative mt-3 h-2 w-full overflow-hidden rounded-full bg-foreground/10">
                      <div
                        style={{ width: `${job.progress}%` }}
                        className="bg-brand-gradient-rich h-full rounded-full transition-[width] duration-300"
                      />
                      <progress
                        value={job.progress}
                        max={100}
                        aria-label={`${tpl.name} progress`}
                        className="visually-hidden"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : latestFallbackJob ? (
            <div className="rounded-xl border border-foreground/10 bg-surface/90 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="primary" size="xs">
                    {(
                      getTemplateById(latestFallbackJob.templateId) ??
                      RETRO_TEMPLATES[0]
                    ).name}
                  </Badge>
                  <span className="font-mono text-[10px] text-muted">
                    JOB_ID: {latestFallbackJob.id.slice(0, 8).toUpperCase()}
                  </span>
                </div>
                <Badge
                  variant={
                    latestFallbackJob.status === "completed"
                      ? "success"
                      : "secondary"
                  }
                  size="xs"
                >
                  {latestFallbackJob.status === "completed"
                    ? "Completed"
                    : "Failed"}
                </Badge>
              </div>
              <p className="mt-2 text-xs text-muted-soft">
                {JOB_STATUS_LABELS[latestFallbackJob.status]}
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted">
              Nothing is running right now.
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-foreground/10 px-5 py-4 sm:px-6">
          {isLaunchFailure ? (
            <>
              {!isPreQueueFailure ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleCheckInMediaVault}
                  className="font-semibold text-muted-soft"
                >
                  <FolderKanban className="h-4 w-4" aria-hidden="true" />
                  <span>Open Media Vault</span>
                </Button>
              ) : null}
              <Button
                variant="primary-rich"
                size="sm"
                onClick={handleDismiss}
                className="shadow-none"
              >
                <span>{isOnStudio ? "Return to Studio" : "Dismiss"}</span>
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleDismiss}
                className="font-semibold text-muted-soft"
              >
                {isOnStudio && isLaunchMode ? "Stay in Studio" : "Dismiss"}
              </Button>
              <Button
                variant="primary-rich"
                size="sm"
                onClick={handleCheckInMediaVault}
                className="shadow-none"
              >
                <FolderKanban className="h-4 w-4" aria-hidden="true" />
                <span>Open Media Vault</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
