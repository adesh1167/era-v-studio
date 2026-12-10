"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import type { GenerationJob, OutputType } from "@retro-studio/shared";
import { useAuth } from "@/components/AuthProvider";
import { GlobalMissionIndicator } from "@/components/GlobalMissionIndicator";
import { MissionProgressOverlay } from "@/components/MissionProgressOverlay";
import { getFirebaseDb } from "@/lib/firebase/client";
import { isJobInProgress, parseGenerationJob } from "@/lib/jobs";

export type MissionOverlayMode = "launch" | "summary";

export interface PendingLaunchState {
  templateId: string;
  outputType: OutputType;
  error?: string | null;
}

interface MissionProgressContextValue {
  jobs: GenerationJob[];
  runningJobs: GenerationJob[];
  autoJobId: string | null;
  overlayOpen: boolean;
  overlayMode: MissionOverlayMode;
  focusedJobId: string | null;
  pendingLaunch: PendingLaunchState | null;
  openLaunchOverlay: (params: {
    templateId: string;
    outputType: OutputType;
  }) => void;
  attachLaunchedJob: (jobId: string) => void;
  failLaunchOverlay: (errorMessage: string) => void;
  openSummaryOverlay: () => void;
  closeOverlay: () => void;
}

const MissionProgressContext =
  createContext<MissionProgressContextValue | null>(null);

export function MissionProgressProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user, getIdToken } = useAuth();
  const reconcileAttemptedRef = useRef<Set<string>>(new Set());
  const reconcilingRef = useRef(false);
  const [jobsState, setJobsState] = useState<{
    uid: string | null;
    items: GenerationJob[];
    autoJobId: string | null;
  }>({ uid: null, items: [], autoJobId: null });

  const [overlayOpen, setOverlayOpen] = useState(false);
  const [overlayMode, setOverlayMode] = useState<MissionOverlayMode>("launch");
  const [focusedJobId, setFocusedJobId] = useState<string | null>(null);
  const [pendingLaunch, setPendingLaunch] =
    useState<PendingLaunchState | null>(null);

  useEffect(() => {
    if (!user) {
      return;
    }

    const db = getFirebaseDb();
    const q = query(collection(db, "jobs"), where("userId", "==", user.uid));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const parsed = snapshot.docs
          .map((d) =>
            parseGenerationJob(d.id, d.data() as Record<string, unknown>)
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        setJobsState((prev) => {
          const newestInProgress = parsed.find((j) =>
            isJobInProgress(j.status)
          );
          const keptPrevAuto =
            prev.uid === user.uid &&
            prev.autoJobId &&
            parsed.some((j) => j.id === prev.autoJobId)
              ? prev.autoJobId
              : null;

          return {
            uid: user.uid,
            items: parsed,
            autoJobId: newestInProgress?.id ?? keptPrevAuto,
          };
        });
      },
      (error) => {
        console.error("Failed to subscribe to active mission jobs:", error);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const jobs = useMemo(
    () => (user && jobsState.uid === user.uid ? jobsState.items : []),
    [user, jobsState]
  );

  const runningJobs = useMemo(
    () => jobs.filter((job) => isJobInProgress(job.status)),
    [jobs]
  );

  // Automatically reconcile & refund orphaned jobs left in-progress > 10 minutes
  useEffect(() => {
    if (!user || runningJobs.length === 0) {
      return;
    }

    const STALE_AFTER_MS = 10 * 60 * 1000;

    async function checkAndReconcile() {
      if (reconcilingRef.current) {
        return;
      }

      const nowMs = Date.now();
      const staleCandidates = runningJobs.filter((job) => {
        if (reconcileAttemptedRef.current.has(job.id)) {
          return false;
        }
        const anchorMs = Date.parse(job.updatedAt || job.createdAt);
        return Number.isFinite(anchorMs) && nowMs - anchorMs >= STALE_AFTER_MS;
      });

      if (staleCandidates.length === 0) {
        return;
      }

      reconcilingRef.current = true;
      for (const job of staleCandidates) {
        reconcileAttemptedRef.current.add(job.id);
      }

      try {
        const token = await getIdToken();
        if (!token) {
          return;
        }
        await fetch("/api/jobs/reconcile-stale", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
      } catch (err) {
        console.warn("Failed to reconcile stale mission jobs:", err);
      } finally {
        reconcilingRef.current = false;
      }
    }

    void checkAndReconcile();
    const timer = setInterval(() => {
      void checkAndReconcile();
    }, 60_000);

    return () => clearInterval(timer);
  }, [user, runningJobs, getIdToken]);

  const autoJobId =
    user && jobsState.uid === user.uid ? jobsState.autoJobId : null;

  const effectiveOverlayOpen = Boolean(user && overlayOpen);

  const openLaunchOverlay = useCallback(
    ({
      templateId,
      outputType,
    }: {
      templateId: string;
      outputType: OutputType;
    }) => {
      setOverlayMode("launch");
      setFocusedJobId(null);
      setPendingLaunch({ templateId, outputType, error: null });
      setOverlayOpen(true);
    },
    []
  );

  const attachLaunchedJob = useCallback((jobId: string) => {
    setFocusedJobId(jobId);
    setPendingLaunch(null);
  }, []);

  const failLaunchOverlay = useCallback((errorMessage: string) => {
    setPendingLaunch((prev) =>
      prev ? { ...prev, error: errorMessage } : prev
    );
  }, []);

  const openSummaryOverlay = useCallback(() => {
    setOverlayMode("summary");
    setPendingLaunch(null);
    setOverlayOpen(true);
  }, []);

  const closeOverlay = useCallback(() => {
    setOverlayOpen(false);
    setPendingLaunch((prev) => (prev?.error ? null : prev));
  }, []);

  return (
    <MissionProgressContext.Provider
      value={{
        jobs,
        runningJobs,
        autoJobId,
        overlayOpen: effectiveOverlayOpen,
        overlayMode,
        focusedJobId,
        pendingLaunch,
        openLaunchOverlay,
        attachLaunchedJob,
        failLaunchOverlay,
        openSummaryOverlay,
        closeOverlay,
      }}
    >
      {children}
      <MissionProgressOverlay />
      <GlobalMissionIndicator />
    </MissionProgressContext.Provider>
  );
}

export function useMissionProgress(): MissionProgressContextValue {
  const ctx = useContext(MissionProgressContext);
  if (!ctx) {
    throw new Error(
      "useMissionProgress must be used inside <MissionProgressProvider>"
    );
  }
  return ctx;
}
