"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";

interface PublicSystemStatus {
  pauseJobDispatch: boolean;
  maintenanceBanner: string | null;
}

export function MaintenanceBanner() {
  const [status, setStatus] = useState<PublicSystemStatus | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/system/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PublicSystemStatus | null) => {
        if (active && data) {
          setStatus(data);
        }
      })
      .catch(() => {
        // Ignore transient status fetch issues
      });

    return () => {
      active = false;
    };
  }, []);

  if (!status || (!status.pauseJobDispatch && !status.maintenanceBanner)) {
    return null;
  }

  const message =
    status.maintenanceBanner ||
    "Studio job generation is temporarily paused for maintenance. Existing renders remain accessible in your Media Vault.";

  return (
    <div
      role="status"
      className="relative z-30 border-b border-primary-soft/35 bg-primary/12 px-4 py-2 text-center text-xs text-primary-pale"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-center gap-2">
        <AlertTriangle
          className="h-3.5 w-3.5 shrink-0 text-primary"
          aria-hidden="true"
        />
        <span className="font-medium">{message}</span>
      </div>
    </div>
  );
}
