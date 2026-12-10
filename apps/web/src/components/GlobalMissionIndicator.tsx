"use client";

import { usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { useMissionProgress } from "@/components/MissionProgressProvider";

export function GlobalMissionIndicator() {
  const pathname = usePathname();
  const { user } = useAuth();
  const { runningJobs, overlayOpen, openSummaryOverlay } = useMissionProgress();

  const isStudioRoute =
    pathname === "/studio" || Boolean(pathname?.startsWith("/studio/"));
  const isVaultRoute =
    pathname === "/gallery" || Boolean(pathname?.startsWith("/gallery/"));
  const isAdminRoute =
    pathname === "/admin" || Boolean(pathname?.startsWith("/admin/"));

  if (!user || runningJobs.length === 0 || isStudioRoute || isVaultRoute || isAdminRoute) {
    return null;
  }

  const count = runningJobs.length;
  const averageProgress = Math.round(
    runningJobs.reduce((acc, job) => acc + job.progress, 0) / count
  );

  const label =
    count === 1 ? "Mission In Progress" : `${count} Missions Running`;

  return (
    <div className="fixed right-4 bottom-4 z-40 sm:right-6 sm:bottom-6">
      <button
        type="button"
        onClick={openSummaryOverlay}
        aria-haspopup="dialog"
        aria-expanded={overlayOpen}
        aria-label={`${label} (${averageProgress}% complete). Open running missions summary.`}
        className="hud-active-border hud-glow-card flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full px-4 py-2.5 text-left transition hover:brightness-110"
      >
        <span
          className="hud-live-dot h-2 w-2 shrink-0 rounded-full bg-primary"
          aria-hidden="true"
        />
        <Loader2
          className="h-4 w-4 shrink-0 animate-spin text-primary"
          aria-hidden="true"
        />
        <span className="font-mono text-xs font-bold tracking-wider text-foreground uppercase">
          {label}
        </span>
        <span className="rounded-full border border-primary-soft/40 bg-primary/15 px-2 py-0.5 font-mono text-[11px] font-bold text-primary-pale">
          {String(averageProgress).padStart(2, "0")}%
        </span>
      </button>
    </div>
  );
}
