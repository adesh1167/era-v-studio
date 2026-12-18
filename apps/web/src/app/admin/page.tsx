"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Cpu,
  PauseCircle,
  RefreshCw,
  ServerCrash,
} from "lucide-react";
import type { AdminOverviewData } from "@retro-studio/shared";
import { Alert, Badge, Button, ButtonLink, Card } from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";

export default function AdminOverviewPage() {
  const { admin, adminFetch } = useAdmin();
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pauseJobDispatch, setPauseJobDispatch] = useState(false);
  const [maintenanceBanner, setMaintenanceBanner] = useState("");
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [settingsReason, setSettingsReason] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overview = await adminFetch<AdminOverviewData>("/api/admin/overview");
      setData(overview);
      setPauseJobDispatch(overview.systemSettings.pauseJobDispatch);
      setMaintenanceBanner(overview.systemSettings.maintenanceBanner ?? "");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load admin overview."
      );
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const overview = await adminFetch<AdminOverviewData>(
          "/api/admin/overview"
        );
        if (cancelled) return;
        setData(overview);
        setPauseJobDispatch(overview.systemSettings.pauseJobDispatch);
        setMaintenanceBanner(overview.systemSettings.maintenanceBanner ?? "");
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load admin overview."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [adminFetch]);

  const handleSaveSettings = async () => {
    if (settingsReason.trim().length < 3) {
      return;
    }
    setSavingSettings(true);
    setSettingsMessage(null);
    setError(null);
    try {
      await adminFetch("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          pauseJobDispatch,
          maintenanceBanner: maintenanceBanner.trim() || null,
          reason: settingsReason.trim(),
        }),
      });
      setSettingsDialogOpen(false);
      setSettingsReason("");
      setSettingsMessage("Runtime kill switch settings updated and audited.");
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update settings."
      );
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl tracking-wider uppercase">
            Operations &amp; Health Overview
          </h2>
          <p className="text-xs text-muted">
            Live 24-hour generation metrics, payment throughput, and Worker status.
          </p>
        </div>
        <Button
          variant="secondary"
          size="xs"
          onClick={() => void loadOverview()}
          disabled={loading}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {settingsMessage ? (
        <Alert variant="success">{settingsMessage}</Alert>
      ) : null}

      {data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card variant="panel" padding="md" className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted">
                <span className="font-mono uppercase">24h Renders</span>
                <Cpu className="h-4 w-4 text-primary" aria-hidden="true" />
              </div>
              <div className="font-display text-4xl tracking-wide text-foreground">
                {data.jobs24h.total}
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                <Badge variant="success" size="xs">
                  {data.jobs24h.completed} ok
                </Badge>
                <Badge variant="primary-outline" size="xs">
                  {data.jobs24h.inProgress} live
                </Badge>
                <Badge
                  variant={
                    data.jobs24h.failureRatePct >= 15
                      ? "secondary-outline"
                      : "neutral"
                  }
                  size="xs"
                >
                  {data.jobs24h.failed} fail ({data.jobs24h.failureRatePct}%)
                </Badge>
              </div>
            </Card>

            <Card variant="panel" padding="md" className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted">
                <span className="font-mono uppercase">Attention Queue</span>
                <AlertTriangle
                  className="h-4 w-4 text-secondary-light"
                  aria-hidden="true"
                />
              </div>
              <div className="flex items-baseline gap-3">
                <span className="font-display text-4xl tracking-wide text-foreground">
                  {data.stuckJobsCount + data.failedUnrefundedCount}
                </span>
                <span className="text-xs text-muted">
                  {data.stuckJobsCount} stuck &bull; {data.failedUnrefundedCount}{" "}
                  unrefunded
                </span>
              </div>
              {admin?.permissions.canManageSupport ? (
                <div className="pt-1">
                  <ButtonLink
                    href="/admin/jobs"
                    variant="accent-outline"
                    size="xs"
                  >
                    Inspect Jobs Queue
                  </ButtonLink>
                </div>
              ) : null}
            </Card>

            <Card variant="panel" padding="md" className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted">
                <span className="font-mono uppercase">Revenue (24h / 7d)</span>
                <Coins className="h-4 w-4 text-primary" aria-hidden="true" />
              </div>
              <div className="space-y-1 font-mono text-sm">
                <div className="text-foreground">
                  <span className="text-primary-light">
                    ${data.revenue24h.usd.toFixed(2)}
                  </span>{" "}
                  USD &bull; ₦{data.revenue24h.ngn.toLocaleString()} NGN{" "}
                  <span className="text-xs text-muted">
                    ({data.revenue24h.count} tx / 24h)
                  </span>
                </div>
                <div className="text-xs text-muted">
                  7d: ${data.revenue7d.usd.toFixed(2)} USD &bull; ₦
                  {data.revenue7d.ngn.toLocaleString()} NGN ({data.revenue7d.count}{" "}
                  tx)
                </div>
              </div>
              <div className="text-[11px] font-mono text-muted">
                Pending checkouts: {data.pendingTransactionsCount} (
                {data.stalePendingTransactionsCount} &gt; 15m)
              </div>
            </Card>

            <Card variant="panel" padding="md" className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted">
                <span className="font-mono uppercase">Media Worker</span>
                {data.workerHealth.ok ? (
                  <CheckCircle2
                    className="h-4 w-4 text-success-light"
                    aria-hidden="true"
                  />
                ) : (
                  <ServerCrash
                    className="h-4 w-4 text-secondary-light"
                    aria-hidden="true"
                  />
                )}
              </div>
              <div className="flex items-center gap-2">
                <Badge
                  variant={
                    data.workerHealth.ok ? "success" : "secondary-outline"
                  }
                  size="sm"
                >
                  {data.workerHealth.ok ? "ONLINE" : "UNREACHABLE"}
                </Badge>
                {data.workerHealth.mockMode ? (
                  <Badge variant="primary-outline" size="xs">
                    MOCK MODE
                  </Badge>
                ) : null}
              </div>
              <div className="font-mono text-[11px] text-muted">
                {data.workerHealth.ok
                  ? `Latency: ${data.workerHealth.latencyMs}ms · v${data.workerHealth.sharedVersion ?? "0.1.0"}`
                  : data.workerHealth.error || "Check WORKER_URL configuration"}
              </div>
            </Card>
          </div>

          <Card variant="panel" padding="lg" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div>
                  <div className="flex items-center">
                    <Cpu className="h-5 w-5 text-primary" aria-hidden="true" />
                    <h3 className="font-display text-xl tracking-wider uppercase ml-2">
                      Runtime Controls &amp; Kill Switches
                    </h3>
                  </div>
                    <p className="text-xs text-muted">
                      Pause new `/api/generate` dispatches or broadcast a
                      maintenance banner without redeploying.
                    </p>
                </div>
              </div>
              <Badge
                variant={
                  data.systemSettings.pauseJobDispatch
                    ? "secondary-outline"
                    : "success"
                }
                size="sm"
              >
                {data.systemSettings.pauseJobDispatch
                  ? "DISPATCH PAUSED"
                  : "DISPATCH ACTIVE"}
              </Badge>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-foreground/10 bg-background/70 p-4">
                <input
                  type="checkbox"
                  checked={pauseJobDispatch}
                  disabled={!admin?.permissions.canManageSettings}
                  onChange={(e) => setPauseJobDispatch(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <PauseCircle
                      className="h-4 w-4 text-secondary-light"
                      aria-hidden="true"
                    />
                    <span>Pause New Job Dispatch</span>
                  </div>
                  <p className="text-xs text-muted">
                    Returns HTTP 503 on `/api/generate` before deducting credits
                    while keeping Media Vault downloads online.
                  </p>
                </div>
              </label>

              <div className="space-y-2 rounded-xl border border-foreground/10 bg-background/70 p-4">
                <label
                  htmlFor="maintenance-banner-input"
                  className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
                >
                  Site-Wide Maintenance Banner (Optional)
                </label>
                <input
                  id="maintenance-banner-input"
                  type="text"
                  maxLength={240}
                  disabled={!admin?.permissions.canManageSettings}
                  value={maintenanceBanner}
                  onChange={(e) => setMaintenanceBanner(e.target.value)}
                  placeholder="e.g., Scheduled GPU upgrade in progress (ETA 15 min)..."
                  className="w-full rounded-lg border border-foreground/15 bg-surface px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="font-mono text-[11px] text-muted">
                {data.systemSettings.updatedAt
                  ? `Last updated by ${data.systemSettings.updatedBy ?? "system"} at ${new Date(
                    data.systemSettings.updatedAt
                  ).toLocaleString()}`
                  : "Using default runtime configuration"}
              </span>

              {admin?.permissions.canManageSettings ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setSettingsDialogOpen(true)}
                >
                  Apply Runtime Changes
                </Button>
              ) : (
                <span className="font-mono text-[11px] text-muted">
                  Only super_admin can modify runtime kill switches.
                </span>
              )}
            </div>
          </Card>
        </>
      ) : null}

      <AdminDialog
        open={settingsDialogOpen}
        onClose={() => setSettingsDialogOpen(false)}
        title="Confirm Runtime Change"
        subtitle="This change takes effect across Studio and the site banner within 30 seconds."
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-foreground/10 bg-background/70 p-3 text-xs space-y-1">
            <div>
              Job Dispatch:{" "}
              <span className="font-mono font-bold text-primary-light">
                {pauseJobDispatch ? "PAUSED (503)" : "ACTIVE"}
              </span>
            </div>
            <div>
              Banner:{" "}
              <span className="font-mono text-muted-soft">
                {maintenanceBanner.trim() || "(none)"}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="runtime-change-reason"
              className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
            >
              Audit Reason (Required)
            </label>
            <input
              id="runtime-change-reason"
              type="text"
              autoFocus
              value={settingsReason}
              onChange={(e) => setSettingsReason(e.target.value)}
              placeholder="e.g., Pausing dispatch during fal.ai upstream outage"
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSettingsDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={savingSettings || settingsReason.trim().length < 3}
              onClick={() => void handleSaveSettings()}
            >
              {savingSettings ? "Saving..." : "Confirm & Audit"}
            </Button>
          </div>
        </div>
      </AdminDialog>
    </div>
  );
}
