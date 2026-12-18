"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Bug, RefreshCw, RotateCcw, Search, Undo2, X } from "lucide-react";
import type { AdminJobView } from "@retro-studio/shared";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  PaginationControls,
} from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";
import { JobDebugModal } from "@/components/admin/JobDebugModal";
import { formatJobDate } from "@/lib/jobs";
import { matchesDateRange, paginateItems } from "@/lib/pagination";

const JOBS_PAGE_SIZE = 20;

type JobFilter =
  | "stuck"
  | "failed_unrefunded"
  | "in_progress"
  | "failed"
  | "completed"
  | "all";

interface JobsQueueResponse {
  jobs: AdminJobView[];
  counts: Record<JobFilter, number>;
  filter: JobFilter;
}

const FILTER_TABS: Array<{ id: JobFilter; label: string }> = [
  { id: "stuck", label: "Stuck > 15m" },
  { id: "failed_unrefunded", label: "Failed (Unrefunded)" },
  { id: "in_progress", label: "In Progress" },
  { id: "failed", label: "All Failed" },
  { id: "completed", label: "Completed" },
  { id: "all", label: "All Recent" },
];

export default function AdminJobsQueuePage() {
  const { adminFetch } = useAdmin();
  const [filter, setFilter] = useState<JobFilter>("stuck");
  const [searchQuery, setSearchQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<JobsQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<{
    type: "refund" | "retry";
    job: AdminJobView;
  } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [debugJobId, setDebugJobId] = useState<string | null>(null);

  const loadJobs = useCallback(
    async (activeFilter: JobFilter) => {
      setLoading(true);
      setError(null);
      try {
        const res = await adminFetch<JobsQueueResponse>(
          `/api/admin/jobs?filter=${activeFilter}&limit=200`
        );
        setData(res);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load jobs queue."
        );
      } finally {
        setLoading(false);
      }
    },
    [adminFetch]
  );

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const res = await adminFetch<JobsQueueResponse>(
          `/api/admin/jobs?filter=${filter}&limit=200`
        );
        if (cancelled) return;
        setData(res);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load jobs queue."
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
  }, [filter, adminFetch]);

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const { type, job } = pendingAction;
      if (type === "refund") {
        const res = await adminFetch<{
          refunded: boolean;
          alreadyRefunded: boolean;
          creditsRefunded: number;
        }>(`/api/admin/jobs/${job.id}/refund`, {
          method: "POST",
          body: JSON.stringify({
            reason: actionReason.trim() || "Manual refund from jobs queue",
          }),
        });
        setNotice(
          res.alreadyRefunded
            ? `Job ${job.id} was already refunded.`
            : `Refunded ${res.creditsRefunded} credits for job ${job.id}.`
        );
      } else {
        await adminFetch(`/api/admin/jobs/${job.id}/retry`, {
          method: "POST",
          body: JSON.stringify({
            reason: actionReason.trim() || "Manual retry from jobs queue",
          }),
        });
        setNotice(`Job ${job.id} re-queued and dispatched to worker.`);
      }
      setPendingAction(null);
      setActionReason("");
      await loadJobs(filter);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to perform job action."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const filteredJobs = useMemo(() => {
    const jobs = data?.jobs ?? [];
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (!matchesDateRange(job.createdAt || job.updatedAt, fromDate, toDate)) {
        return false;
      }
      if (!q) return true;
      return (
        job.id.toLowerCase().includes(q) ||
        (job.userEmail ?? "").toLowerCase().includes(q) ||
        job.userId.toLowerCase().includes(q) ||
        job.templateId.toLowerCase().includes(q) ||
        job.outputType.toLowerCase().includes(q)
      );
    });
  }, [data, searchQuery, fromDate, toDate]);

  const paginated = useMemo(
    () => paginateItems(filteredJobs, page, JOBS_PAGE_SIZE),
    [filteredJobs, page]
  );

  const hasFilters = Boolean(searchQuery.trim() || fromDate || toDate);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl tracking-wider uppercase">
            Jobs Queue &amp; Stuck Recovery
          </h2>
          <p className="text-xs text-muted">
            Monitor stuck generations (&gt;15m), unrefunded failures, and issue
            1-click refunds or retries.
          </p>
        </div>
        <Button
          variant="secondary"
          size="xs"
          onClick={() => void loadJobs(filter)}
          disabled={loading}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto">
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.id;
          const count = data?.counts?.[tab.id] ?? 0;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setPage(1);
              }}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold tracking-wider whitespace-nowrap uppercase transition ${
                active
                  ? "border-primary-soft/50 bg-primary/15 text-primary-light"
                  : "border-foreground/10 bg-surface text-muted-soft hover:border-foreground/25 hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              <span className="rounded bg-foreground/10 px-1.5 py-1 text-trim font-mono text-[10px]">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search job ID, email, UID, template, or format..."
            aria-label="Search jobs"
            className="h-10 w-full rounded-xl border border-foreground/15 bg-surface pr-3.5 pl-10 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
          />
        </div>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => {
            setFromDate(e.target.value);
            setPage(1);
          }}
          aria-label="From date"
          title="From date"
          className="h-10 w-36 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3 text-xs text-foreground focus:border-primary-soft focus:outline-none"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => {
            setToDate(e.target.value);
            setPage(1);
          }}
          aria-label="To date"
          title="To date"
          className="h-10 w-36 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3 text-xs text-foreground focus:border-primary-soft focus:outline-none"
        />
        {hasFilters ? (
          <Button
            variant="secondary"
            size="icon"
            aria-label="Clear filters"
            title="Clear filters"
            onClick={() => {
              setSearchQuery("");
              setFromDate("");
              setToDate("");
              setPage(1);
            }}
            className="h-10 w-10 shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <Card variant="panel" padding="sm">
        <div
          tabIndex={0}
          role="region"
          aria-label="Jobs queue table"
          className="admin-table-wrapper"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">Customer</th>
                <th scope="col">Template / Output</th>
                <th scope="col">Status</th>
                <th scope="col">Credits</th>
                <th scope="col">Updated</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {!data || paginated.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted">
                    {loading
                      ? "Loading jobs queue..."
                      : "No jobs match this filter."}
                  </td>
                </tr>
              ) : (
                paginated.items.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <div className="font-mono text-xs text-foreground">
                        {job.id.slice(0, 12)}...
                      </div>
                      {job.errorMessage ? (
                        <div
                          title={job.errorMessage}
                          className="mt-1 max-w-[240px] truncate text-[11px] text-secondary-light"
                        >
                          {job.errorMessage}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div className="text-xs text-foreground">
                        {job.userEmail || job.userId}
                      </div>
                      <div className="font-mono text-[10px] text-muted">
                        {job.userId.slice(0, 12)}...
                      </div>
                    </td>
                    <td>
                      <div className="text-xs font-medium text-foreground">
                        {job.templateId}
                      </div>
                      <div className="font-mono text-[11px] text-muted">
                        {job.outputType} &bull;{" "}
                        {job.placementAction ?? "replace"} &bull;{" "}
                        {job.requestedSlot ?? "auto"}
                        {job.resolvedSlot ? ` -> ${job.resolvedSlot}` : ""}
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant={
                            job.status === "completed"
                              ? "success"
                              : job.status === "failed"
                                ? "secondary-outline"
                                : "primary-outline"
                          }
                          size="xs"
                        >
                          {job.status} ({job.progress}%)
                        </Badge>
                        {job.dryRun ? (
                          <Badge variant="secondary" size="xs">
                            DRY RUN
                          </Badge>
                        ) : null}
                        {job.isStuck ? (
                          <Badge variant="secondary" size="xs">
                            STUCK
                          </Badge>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <div className="font-mono text-xs text-foreground">
                        {job.creditsCharged} CR
                      </div>
                      {job.refunded ? (
                        <Badge variant="neutral" size="xs" className="mt-1">
                          REFUNDED
                        </Badge>
                      ) : null}
                    </td>
                    <td className="font-mono text-xs text-muted whitespace-nowrap">
                      {formatJobDate(job.updatedAt || job.createdAt)}
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ButtonLink
                          href={`/admin/support?q=${encodeURIComponent(job.id)}`}
                          variant="secondary"
                          size="xs"
                        >
                          <Search className="h-3 w-3" aria-hidden="true" />
                          <span>Inspect</span>
                        </ButtonLink>
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => setDebugJobId(job.id)}
                        >
                          <Bug className="h-3 w-3" aria-hidden="true" />
                          <span>Debug</span>
                        </Button>
                        {!job.refunded && job.creditsCharged > 0 ? (
                          <Button
                            variant="accent-outline"
                            size="xs"
                            onClick={() => {
                              setActionReason("");
                              setPendingAction({ type: "refund", job });
                            }}
                          >
                            <Undo2 className="h-3 w-3" aria-hidden="true" />
                            <span>Refund</span>
                          </Button>
                        ) : null}
                        {job.status === "failed" ? (
                          <Button
                            variant="surface"
                            size="xs"
                            onClick={() => {
                              setActionReason("");
                              setPendingAction({ type: "retry", job });
                            }}
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Retry</span>
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={paginated.page}
          totalItems={paginated.totalItems}
          pageSize={JOBS_PAGE_SIZE}
          onPageChange={setPage}
          itemLabel="jobs"
          className="px-2 pb-1"
        />
      </Card>

      <AdminDialog
        open={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        title={
          pendingAction?.type === "refund"
            ? "Confirm Credit Refund"
            : "Confirm Job Retry"
        }
        subtitle={
          pendingAction
            ? `Job ${pendingAction.job.id} (${pendingAction.job.userEmail || pendingAction.job.userId})`
            : undefined
        }
      >
        {pendingAction ? (
          <div className="space-y-4">
            <p className="text-xs text-muted-soft">
              {pendingAction.type === "refund"
                ? `This will atomically refund ${pendingAction.job.creditsCharged} credits to the customer and mark the job as refunded.`
                : "This will verify the 24h raw selfie still exists in R2, reset the job to queued, and dispatch it to the Worker."}
            </p>
            <div className="space-y-1.5">
              <label
                htmlFor="queue-action-reason"
                className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
              >
                Support Reason (Optional)
              </label>
              <input
                id="queue-action-reason"
                type="text"
                autoFocus
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="e.g., Worker timeout during peak traffic"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPendingAction(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={submitting}
                onClick={() => void handleConfirmAction()}
              >
                {submitting
                  ? "Working..."
                  : pendingAction.type === "refund"
                    ? "Confirm Refund"
                    : "Dispatch Retry"}
              </Button>
            </div>
          </div>
        ) : null}
      </AdminDialog>

      <JobDebugModal
        jobId={debugJobId}
        onClose={() => setDebugJobId(null)}
      />
    </div>
  );
}
