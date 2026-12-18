"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Share2,
  Sparkles,
  X,
} from "lucide-react";
import {
  GENERATION_COSTS,
  RETRO_TEMPLATES,
  getTemplateById,
  type GenerationJob,
} from "@retro-studio/shared";
import { doc, onSnapshot } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import {
  Alert,
  AuthGate,
  Badge,
  Button,
  ButtonLink,
  Card,
  ServerPaginationControls,
} from "@/components/ui";
import type { CursorPaginationMeta } from "@/lib/serverPagination";

const GALLERY_PAGE_SIZE = 9;
import {
  downloadAllJobImages,
  downloadJobZip,
  downloadSingleJobAsset,
} from "@/lib/downloads";
import { getFirebaseDb } from "@/lib/firebase/client";
import {
  JOB_STATUS_LABELS,
  formatJobDate,
  formatJobErrorMessage,
  getJobExpiryInfo,
  isJobInProgress,
  parseGenerationJob,
} from "@/lib/jobs";

type GalleryFilter = "all" | "selfie_packs" | "videos" | "active";

interface LightboxState {
  jobId: string;
  jobTitle: string;
  images: string[];
  index: number;
}

function GalleryCardSkeleton() {
  return (
    <Card
      variant="panel"
      padding="none"
      className="flex h-full min-w-0 flex-col justify-between overflow-hidden"
    >
      <div>
        {/* Card Header */}
        <div className="flex flex-col gap-2 border-b border-foreground/10 p-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-foreground/15" />
            <div className="h-4 w-3/5 animate-pulse rounded bg-foreground/10" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div className="flex items-center gap-1.5">
              <div className="h-3.5 w-3.5 animate-pulse rounded bg-foreground/10" />
              <div className="h-3 w-14 animate-pulse rounded bg-foreground/10" />
              <div className="h-3 w-20 animate-pulse rounded bg-foreground/10" />
            </div>
            <div className="h-5 w-20 shrink-0 animate-pulse rounded-full bg-foreground/10" />
          </div>
        </div>

        {/* Card Media Body */}
        <div className="space-y-2.5 p-4">
          <div className="aspect-[4/5] w-full animate-pulse rounded-xl border border-foreground/10 bg-foreground/5" />
          <div className="grid grid-cols-2 gap-2">
            <div className="aspect-square w-full animate-pulse rounded-lg border border-foreground/10 bg-foreground/5" />
            <div className="aspect-square w-full animate-pulse rounded-lg border border-foreground/10 bg-foreground/5" />
          </div>
        </div>
      </div>

      {/* Card Action Bar */}
      <div className="flex items-center gap-2 border-t border-foreground/10 px-4 py-3">
        <div className="h-8 flex-1 animate-pulse rounded-lg bg-foreground/10" />
        <div className="h-8 w-20 animate-pulse rounded-lg bg-foreground/10" />
        <div className="h-8 w-8 shrink-0 animate-pulse rounded-lg bg-foreground/10" />
      </div>
    </Card>
  );
}

export function GalleryClient() {
  const { user, loading: authLoading, getIdToken } = useAuth();
  const lightboxTitleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [jobsState, setJobsState] = useState<{
    uid: string | null;
    items: GenerationJob[];
  }>({ uid: null, items: [] });
  const [filter, setFilter] = useState<GalleryFilter>("all");
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pagination, setPagination] = useState<CursorPaginationMeta>({
    pageSize: GALLERY_PAGE_SIZE,
    hasMore: false,
    nextCursor: null,
  });
  const [pageLoading, setPageLoading] = useState(false);
  const [copiedJobId, setCopiedJobId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [downloading, setDownloading] = useState<{
    jobId: string;
    mode: "single" | "all" | "zip";
    label?: string;
  } | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const jobs = useMemo(
    () => (user && jobsState.uid === user.uid ? jobsState.items : []),
    [user, jobsState]
  );
  const jobsLoading = Boolean(user && (jobsState.uid !== user.uid || pageLoading));
  const currentCursor = cursorStack[pageIndex] ?? null;

  // Server-side paginated fetch for user's gallery creations
  useEffect(() => {
    if (!user) {
      return;
    }

    let cancelled = false;
    setPageLoading(true);

    async function fetchPage() {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const params = new URLSearchParams();
        params.set("filter", filter);
        params.set("limit", String(GALLERY_PAGE_SIZE));
        if (currentCursor) params.set("cursor", currentCursor);

        const res = await fetch(`/api/jobs?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          throw new Error("Unable to load creations.");
        }
        const data = (await res.json()) as {
          jobs?: GenerationJob[];
          pagination?: CursorPaginationMeta;
        };
        if (cancelled) return;
        const items = Array.isArray(data.jobs) ? data.jobs : [];
        setJobsState({ uid: user!.uid, items });
        setPagination(
          data.pagination ?? {
            pageSize: GALLERY_PAGE_SIZE,
            hasMore: false,
            nextCursor: null,
            totalCount: items.length,
          }
        );
      } catch (error) {
        if (cancelled) return;
        console.error("Failed to load gallery jobs:", error);
        setJobsState({ uid: user!.uid, items: [] });
      } finally {
        if (!cancelled) {
          setPageLoading(false);
        }
      }
    }

    void fetchPage();
    return () => {
      cancelled = true;
    };
  }, [user, filter, currentCursor, getIdToken]);

  // Targeted real-time listeners ONLY for active (in-progress) jobs on the current page
  const activeJobIdsKey = useMemo(
    () =>
      jobs
        .filter((j) => isJobInProgress(j.status))
        .map((j) => j.id)
        .join(","),
    [jobs]
  );

  useEffect(() => {
    if (!user || !activeJobIdsKey) {
      return;
    }
    const db = getFirebaseDb();
    const ids = activeJobIdsKey.split(",").filter(Boolean);
    const unsubs = ids.map((jobId) =>
      onSnapshot(
        doc(db, "jobs", jobId),
        (snap) => {
          if (!snap.exists()) return;
          const updated = parseGenerationJob(
            snap.id,
            snap.data() as Record<string, unknown>
          );
          setJobsState((prev) => {
            if (prev.uid !== user.uid) return prev;
            return {
              uid: prev.uid,
              items: prev.items.map((item) =>
                item.id === updated.id ? updated : item
              ),
            };
          });
        },
        (err) => {
          console.warn("[gallery] Live job listener error:", err);
        }
      )
    );

    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [user, activeJobIdsKey]);

  const handleFilterChange = (nextFilter: GalleryFilter) => {
    if (nextFilter === filter) return;
    setFilter(nextFilter);
    setCursorStack([null]);
    setPageIndex(0);
  };

  const handleNextPage = () => {
    if (!pagination.hasMore || !pagination.nextCursor || pageLoading) return;
    const nextIdx = pageIndex + 1;
    setCursorStack((prev) => {
      const copy = prev.slice(0, nextIdx);
      copy.push(pagination.nextCursor);
      return copy;
    });
    setPageIndex(nextIdx);
  };

  const handlePrevPage = () => {
    if (pageIndex <= 0 || pageLoading) return;
    setPageIndex((prev) => Math.max(0, prev - 1));
  };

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
  }, [authLoading, user]);

  // Open native modal dialog when lightbox state becomes active
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (lightbox && !dialog.open) {
      dialog.showModal();
    } else if (!lightbox && dialog.open) {
      dialog.close();
    }
  }, [lightbox]);

  function openLightbox(job: GenerationJob, index: number) {
    const tpl = getTemplateById(job.templateId) ?? RETRO_TEMPLATES[0];
    setLightbox({
      jobId: job.id,
      jobTitle: `${tpl.name}, Frame ${index + 1} of ${job.outputUrls.length}`,
      images: job.outputUrls,
      index,
    });
  }

  function closeLightbox() {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    } else {
      setLightbox(null);
    }
  }

  function stepLightbox(delta: number) {
    setLightbox((prev) => {
      if (!prev || prev.images.length === 0) {
        return prev;
      }
      const nextIndex =
        (prev.index + delta + prev.images.length) % prev.images.length;
      const baseTitle = prev.jobTitle.split(", Frame")[0];
      return {
        ...prev,
        index: nextIndex,
        jobTitle: `${baseTitle}, Frame ${nextIndex + 1} of ${prev.images.length}`,
      };
    });
  }

  async function handleShare(job: GenerationJob) {
    const url = job.outputUrls[0];
    if (!url) {
      return;
    }

    const tpl = getTemplateById(job.templateId) ?? RETRO_TEMPLATES[0];
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `${tpl.name} | Era V Studio`,
          text: "Check out my Era V Farewell tribute!",
          url,
        });
        return;
      } catch {
        // User cancelled or share failed; fall through to clipboard copy
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setCopiedJobId(job.id);
      setTimeout(() => {
        setCopiedJobId((prev) => (prev === job.id ? null : prev));
      }, 2500);
    } catch {
      // Clipboard blocked
    }
  }

  async function requireAuthToken(): Promise<string | null> {
    const token = await getIdToken();
    if (!token) {
      setDownloadError("Your session expired. Please sign in again.");
      return null;
    }
    return token;
  }

  async function handleDownloadSingle(jobId: string, index = 0) {
    setDownloadError(null);
    const token = await requireAuthToken();
    if (!token) {
      return;
    }

    setDownloading({ jobId, mode: "single" });
    try {
      await downloadSingleJobAsset({ jobId, index, token });
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : "We could not download this file. Please try again."
      );
    } finally {
      setDownloading(null);
    }
  }

  async function handleDownloadAll(jobId: string) {
    setDownloadError(null);
    const token = await requireAuthToken();
    if (!token) {
      return;
    }

    setDownloading({ jobId, mode: "all", label: "Preparing..." });
    try {
      await downloadAllJobImages({
        jobId,
        token,
        onProgress: (current, total) => {
          setDownloading({
            jobId,
            mode: "all",
            label: `${current}/${total}`,
          });
        },
      });
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : "We could not download your photos. Please try again."
      );
    } finally {
      setDownloading(null);
    }
  }

  async function handleDownloadZip(jobId: string) {
    setDownloadError(null);
    const token = await requireAuthToken();
    if (!token) {
      return;
    }

    setDownloading({ jobId, mode: "zip" });
    try {
      await downloadJobZip({ jobId, token });
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : "We could not make your ZIP file. Please try again."
      );
    } finally {
      setDownloading(null);
    }
  }

  if (authLoading) {
    return (
      <div
        aria-busy="true"
        aria-label="Loading your vault"
        className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14"
      >
        <div className="mb-8 flex flex-col justify-between gap-4 border-b border-foreground/10 pb-6 sm:flex-row sm:items-end">
          <div className="min-w-0 space-y-2">
            <div className="h-3.5 w-40 animate-pulse rounded bg-foreground/10" />
            <div className="h-10 w-52 animate-pulse rounded-lg bg-foreground/10 sm:h-12" />
            <div className="h-4 w-72 max-w-full animate-pulse rounded bg-foreground/10" />
          </div>
          <div className="h-10 w-44 shrink-0 animate-pulse rounded-xl bg-foreground/10" />
        </div>

        <div className="mb-8 flex flex-wrap items-center gap-2">
          <div className="h-9 w-16 animate-pulse rounded-lg bg-foreground/15" />
          <div className="h-9 w-28 animate-pulse rounded-lg border border-foreground/10 bg-surface" />
          <div className="h-9 w-20 animate-pulse rounded-lg border border-foreground/10 bg-surface" />
          <div className="h-9 w-28 animate-pulse rounded-lg border border-foreground/10 bg-surface" />
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <GalleryCardSkeleton key={idx} />
          ))}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        title="SIGN IN TO SEE YOUR VAULT"
        description="Watch your videos, view your HD photos and download them from your private vault."
        loginLabel="Log in"
      />
    );
  }

  const currentLightboxUrl = lightbox
    ? lightbox.images[lightbox.index]
    : undefined;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <div className="mb-8 flex flex-col justify-between gap-4 border-b border-foreground/10 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-xs font-semibold tracking-[0.18em] text-primary uppercase">
            Files are kept for 14 days
          </p>
          <h1 className="font-display mt-1 text-4xl tracking-wide text-foreground sm:text-5xl">
            YOUR VAULT
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            Hover a video to preview it, open your photos in full size,
            or copy a link to share.
          </p>
        </div>

        <ButtonLink
          href="/studio"
          variant="primary"
          size="md"
          className="shrink-0 self-start whitespace-nowrap sm:self-auto"
        >
          {/* <Sparkles className="h-4 w-4" aria-hidden="true" /> */}
          <span>Make something new</span>
        </ButtonLink>
      </div>

      {/* Filter Tabs */}
      <div className="mb-8 flex flex-wrap items-center gap-2">
        {(
          [
            { id: "all", label: "All" },
            { id: "selfie_packs", label: "Selfie Packs" },
            { id: "videos", label: "Videos" },
            { id: "active", label: "In Progress" },
          ] as const
        ).map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleFilterChange(item.id)}
              className={`relative rounded-lg px-4 py-2 font-mono text-xs font-semibold tracking-wider uppercase transition-colors ${
                active
                  ? "text-primary-foreground z-1"
                  : "border border-foreground/10 bg-surface text-muted-soft hover:border-foreground/25 hover:text-foreground"
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="vault-filter-pill"
                  transition={{ type: "spring", stiffness: 400, damping: 32 }}
                  className="bg-brand-gradient absolute inset-0 rounded-lg"
                />
              ) : null}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </div>

      {downloadError ? (
        <Alert
          variant="error"
          className="mb-6 flex items-center justify-between gap-3 break-words [overflow-wrap:anywhere]"
        >
          <span className="min-w-0">{downloadError}</span>
          <button
            type="button"
            onClick={() => setDownloadError(null)}
            aria-label="Dismiss error"
            className="shrink-0 rounded p-1 text-secondary-light hover:bg-foreground/10"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </Alert>
      ) : null}

      {jobsLoading ? (
        <div
          aria-busy="true"
          aria-label="Loading creations"
          className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
        >
          {[0, 1, 2].map((idx) => (
            <GalleryCardSkeleton key={idx} />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <Card variant="panel" className="p-12 text-center">
          <p className="font-display text-2xl tracking-wide text-foreground">
            NOTHING HERE YET
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-muted">
            Head to the Studio to make a 3-photo Era V Farewell pack
            or a 1080p video.
          </p>
          <ButtonLink
            href="/studio"
            variant="primary"
            size="sm"
            className="mt-6 min-h-10 rounded-xl px-5 py-2.5 shadow-none"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Open Studio</span>
          </ButtonLink>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {jobs.map((job, idx) => {
            const template =
              getTemplateById(job.templateId) ?? RETRO_TEMPLATES[0];
            const costInfo = GENERATION_COSTS[job.outputType];
            const expiry = getJobExpiryInfo(job);
            const inProgress = isJobInProgress(job.status);
            const isVideo = job.outputType !== "selfie_pack";
            const statusDotClass =
              job.status === "failed"
                ? "bg-red-500"
                : job.status === "completed"
                  ? "bg-emerald-500"
                  : "bg-amber-400";

            return (
              <motion.article
                key={job.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: Math.min(idx * 0.04, 0.25) }}
                className="h-full"
              >
                <Card
                  variant="panel"
                  padding="none"
                  interactive
                  className="flex h-full min-w-0 flex-col justify-between overflow-hidden"
                >
                  <div>
                    {/* Card Header */}
                    <div className="flex flex-col gap-2 border-b border-foreground/10 p-4">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDotClass}`}
                          aria-hidden="true"
                        />
                        <h2 className="truncate text-sm font-bold text-foreground">
                          {template.name}
                        </h2>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                        <p className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-muted">
                          {isVideo ? (
                            <Film
                              className="h-3.5 w-3.5 text-secondary-soft"
                              aria-hidden="true"
                            />
                          ) : (
                            <ImageIcon
                              className="h-3.5 w-3.5 text-primary"
                              aria-hidden="true"
                            />
                          )}
                          <span>{costInfo.durationBadge}</span>
                          <span>•</span>
                          <span>{formatJobDate(job.createdAt)}</span>
                        </p>

                      {job.status === "completed" ? (
                        <Badge
                          variant={
                            expiry.expired
                              ? "secondary"
                              : expiry.daysLeft <= 3
                                ? "primary"
                                : "neutral"
                          }
                          size="xs"
                          icon={<Clock className="h-3 w-3" aria-hidden="true" />}
                          className="shrink-0 font-semibold tracking-normal normal-case"
                        >
                          {expiry.label}
                        </Badge>
                      ) : null}
                      </div>
                    </div>

                    {/* Card Media Body */}
                    <div className="p-4">
                      {inProgress ? (
                        <div className="flex flex-col justify-center rounded-xl border border-primary-soft/30 bg-background p-5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="inline-flex items-center gap-2 font-semibold text-primary-pale">
                              <Loader2
                                className="h-4 w-4 animate-spin"
                                aria-hidden="true"
                              />
                              {JOB_STATUS_LABELS[job.status]}
                            </span>
                            <span className="font-mono font-bold text-primary-light">
                              {job.progress}%
                            </span>
                          </div>
                          <progress
                            value={job.progress}
                            max={100}
                            aria-label={`${template.name} progress`}
                            className="mt-3 h-2 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-gradient-to-r [&::-moz-progress-bar]:from-gradient-from [&::-moz-progress-bar]:to-gradient-to [&::-webkit-progress-bar]:bg-foreground/10 [&::-webkit-progress-value]:bg-gradient-to-r [&::-webkit-progress-value]:from-gradient-from [&::-webkit-progress-value]:to-gradient-to"
                          />
                        </div>
                      ) : job.status === "failed" ? (
                        <div className="rounded-xl border border-secondary/35 bg-secondary/10 p-4 text-xs text-secondary-pale">
                          <div className="flex items-start gap-2">
                            <AlertTriangle
                              className="mt-0.5 h-4 w-4 shrink-0 text-secondary-light"
                              aria-hidden="true"
                            />
                            <div className="space-y-1">
                              <p className="font-semibold">
                                {formatJobErrorMessage(job.errorMessage)}
                              </p>
                              {job.refunded ? (
                                <p className="font-mono text-[11px] text-success-light">
                                  +{job.creditsCharged} credits
                                  returned to your balance
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      ) : isVideo && job.outputUrls[0] ? (
                        <div className="overflow-hidden rounded-xl border border-foreground/10 bg-black">
                          <video
                            controls
                            playsInline
                            muted
                            preload="metadata"
                            poster={job.thumbnailUrl}
                            src={job.outputUrls[0]}
                            onMouseEnter={(e) => {
                              e.currentTarget.play().catch(() => {});
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.pause();
                            }}
                            className="aspect-[9/16] max-h-80 w-full object-contain"
                          />
                        </div>
                      ) : job.outputUrls.length > 0 ? (
                        <div className="space-y-2.5">
                          <button
                            type="button"
                            onClick={() => openLightbox(job, 0)}
                            className="group relative block w-full overflow-hidden rounded-xl border border-foreground/10 bg-black text-left"
                          >
                            <img
                              src={job.outputUrls[0]}
                              alt={`${template.name} lead portrait`}
                              className="aspect-[4/5] w-full object-cover transition group-hover:scale-105"
                            />
                            <Badge
                              variant="overlay"
                              size="sm"
                              rounded="md"
                              className="absolute right-2.5 bottom-2.5 text-primary-pale"
                            >
                              View HD ({job.outputUrls.length})
                            </Badge>
                          </button>

                          <div
                            className={`grid gap-2 ${
                              job.outputUrls.length > 3
                                ? "grid-cols-4"
                                : "grid-cols-2"
                            }`}
                          >
                            {job.outputUrls
                              .slice(1, job.outputUrls.length > 3 ? 5 : 3)
                              .map((url, idx) => (
                              <button
                                key={url}
                                type="button"
                                onClick={() => openLightbox(job, idx + 1)}
                                aria-label={`Open ${template.name} portrait ${idx + 2}`}
                                className="overflow-hidden rounded-lg border border-foreground/10 bg-black transition hover:border-primary-soft"
                              >
                                <img
                                  src={url}
                                  alt={`${template.name} variation ${idx + 2}`}
                                  className="aspect-square w-full object-cover"
                                />
                              </button>
                            ))}
                          </div>

                          {job.warningMessage ? (
                            <div className="flex items-start gap-2 rounded-lg border border-primary-soft/30 bg-primary/10 px-3 py-2 text-[11px] text-primary-pale">
                              <AlertTriangle
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-light"
                                aria-hidden="true"
                              />
                              <span>{job.warningMessage}</span>
                            </div>
                          ) : null}
                        </div>
                      ) : job.dryRun && job.status === "completed" ? (
                        <div className="space-y-1.5 rounded-xl border border-secondary-soft/30 bg-secondary/10 p-3.5 text-xs">
                          <div className="font-mono text-[11px] font-bold text-secondary-light uppercase">
                            Admin prompt test (0 CR)
                          </div>
                          <p className="text-muted-soft">
                            {job.dryRunResult?.adaptedPrompts.length ?? 0} prompt(s) generated
                            {job.dryRunResult
                              ? `, ${job.dryRunResult.selectedImageModel}`
                              : ""}
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-muted">
                          No files found for this creation.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Card Action Bar */}
                  {job.status === "completed" && job.outputUrls.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-foreground/10 px-4 py-3">
                      {isVideo ? (
                        <Button
                          variant="accent-gradient-outline"
                          size="xs"
                          disabled={downloading?.jobId === job.id}
                          onClick={() => void handleDownloadSingle(job.id, 0)}
                          className="flex-1 font-mono font-semibold"
                        >
                          {downloading?.jobId === job.id &&
                          downloading.mode === "single" ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {downloading?.jobId === job.id &&
                            downloading.mode === "single"
                              ? "Preparing..."
                              : "Download MP4"}
                          </span>
                        </Button>
                      ) : (
                        <>
                          <Button
                            variant="accent-gradient-outline"
                            size="xs"
                            disabled={downloading?.jobId === job.id}
                            onClick={() => void handleDownloadZip(job.id)}
                            className="flex-1 font-mono font-semibold whitespace-nowrap"
                          >
                            {downloading?.jobId === job.id &&
                            downloading.mode === "zip" ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Archive
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {downloading?.jobId === job.id &&
                              downloading.mode === "zip"
                                ? "Zipping..."
                                : "Download ZIP"}
                            </span>
                          </Button>
                          <Button
                            variant="secondary"
                            size="xs"
                            disabled={downloading?.jobId === job.id}
                            onClick={() => void handleDownloadAll(job.id)}
                            className="font-mono font-semibold whitespace-nowrap text-muted-soft"
                          >
                            {downloading?.jobId === job.id &&
                            downloading.mode === "all" ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Download
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {downloading?.jobId === job.id &&
                              downloading.mode === "all"
                                ? downloading.label || "Saving..."
                                : `All ${job.outputUrls.length} PNGs`}
                            </span>
                          </Button>
                        </>
                      )}
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => void handleShare(job)}
                        className="font-mono font-semibold text-muted-soft"
                      >
                        {copiedJobId === job.id ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 text-success-light"
                              aria-hidden="true"
                            />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Share</span>
                          </>
                        )}
                      </Button>
                    </div>
                  ) : null}
                </Card>
              </motion.article>
            );
          })}
          </div>
          <ServerPaginationControls
            page={pageIndex + 1}
            pageSize={pagination.pageSize}
            itemCount={jobs.length}
            hasMore={pagination.hasMore}
            totalCount={pagination.totalCount}
            loading={pageLoading}
            onPrev={handlePrevPage}
            onNext={handleNextPage}
            itemLabel="items"
            className="mt-4"
          />
        </>
      )}

      {/* Native Top-Layer HD Image Lightbox (<dialog>) */}
      <dialog
        ref={dialogRef}
        aria-labelledby={lightboxTitleId}
        onClose={() => setLightbox(null)}
        {...({ closedby: "any" } as Record<string, string>)}
        className="m-auto w-[min(94vw,860px)] max-w-3xl rounded-2xl border border-primary-soft/25 bg-background p-0 text-foreground shadow-2xl"
      >
        {lightbox && currentLightboxUrl ? (
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-4 border-b border-foreground/10 px-5 py-4">
              <h1
                id={lightboxTitleId}
                className="truncate font-mono text-xs font-bold tracking-wider text-primary-pale uppercase sm:text-sm"
              >
                {lightbox.jobTitle}
              </h1>
              <Button
                variant="secondary"
                size="icon"
                autoFocus
                onClick={closeLightbox}
                aria-label="Close lightbox"
                className="shrink-0 text-muted-soft hover:bg-foreground/15"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex items-center justify-center bg-black p-4">
              <img
                src={currentLightboxUrl}
                alt={lightbox.jobTitle}
                className={`${
                  downloadError ? "max-h-[58vh]" : "max-h-[70vh]"
                } w-auto rounded-lg object-contain`}
              />
            </div>

            {downloadError ? (
              <div className="border-t border-foreground/10 px-5 pt-3">
                <Alert
                  variant="error"
                  className="px-3.5 py-2 text-xs break-words [overflow-wrap:anywhere]"
                >
                  {downloadError}
                </Alert>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-foreground/10 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => stepLightbox(-1)}
                  disabled={lightbox.images.length <= 1}
                  className="font-mono font-semibold"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Prev</span>
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => stepLightbox(1)}
                  disabled={lightbox.images.length <= 1}
                  className="font-mono font-semibold"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>

              <Button
                variant="primary"
                size="xs"
                disabled={downloading?.jobId === lightbox.jobId}
                onClick={() =>
                  void handleDownloadSingle(lightbox.jobId, lightbox.index)
                }
                className="px-4 font-mono shadow-none"
              >
                {downloading?.jobId === lightbox.jobId &&
                downloading.mode === "single" ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {downloading?.jobId === lightbox.jobId &&
                  downloading.mode === "single"
                    ? "Downloading..."
                    : "Download HD PNG"}
                </span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="p-6">
            <h1
              id={lightboxTitleId}
              className="text-sm font-bold text-foreground"
            >
              Image Preview
            </h1>
          </div>
        )}
      </dialog>
    </div>
  );
}
