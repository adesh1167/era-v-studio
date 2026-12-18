"use client";

import { useEffect, useState } from "react";
import { Bug, RefreshCw, RotateCcw, Search, Undo2, X } from "lucide-react";
import type { AdminJobView } from "@retro-studio/shared";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  ServerPaginationControls,
} from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";
import { JobDebugModal } from "@/components/admin/JobDebugModal";
import { formatJobDate } from "@/lib/jobs";
import type { CursorPaginationMeta } from "@/lib/serverPagination";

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
  counts?: Record<JobFilter, number>;
  filter: JobFilter;
  pagination: CursorPaginationMeta;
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
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  const [jobs, setJobs] = useState<AdminJobView[]>([]);
  const [counts, setCounts] = useState<Record<JobFilter, number>>({
    all: 0,
    stuck: 0,
    failed_unrefunded: 0,
    in_progress: 0,
    failed: 0,
    completed: 0,
  });
  const [pagination, setPagination] = useState<CursorPaginationMeta>({
    pageSize: JOBS_PAGE_SIZE,
    hasMore: false,
    nextCursor: null,
  });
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

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setCursorStack([null]);
      setPageIndex(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const currentCursor = cursorStack[pageIndex] ?? null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    async function fetchPage() {
      try {
        const params = new URLSearchParams();
        params.set("filter", filter);
        params.set("limit", String(JOBS_PAGE_SIZE));
        if (currentCursor) {
          params.set("cursor", currentCursor);
          params.set("includeCounts", "0");
        }
        if (debouncedSearch) params.set("q", debouncedSearch);
        if (fromDate) params.set("from", fromDate);
        if (toDate) params.set("to", toDate);

        const res = await adminFetch<JobsQueueResponse>(
          `/api/admin/jobs?${params.toString()}`
        );
        if (cancelled) return;
        setJobs(res.jobs);
        if (res.counts) {
          setCounts(res.counts);
        }
        setPagination(
          res.pagination ?? {
            pageSize: JOBS_PAGE_SIZE,
            hasMore: false,
            nextCursor: null,
          }
        );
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

    void fetchPage();
    return () => {
      cancelled = true;
    };
  }, [filter, currentCursor, debouncedSearch, fromDate, toDate, refreshTick, adminFetch]);

  const resetToFirstPage = () => {
    setCursorStack([null]);
    setPageIndex(0);
  };

  const handleNext = () => {
    if (!pagination.hasMore || !pagination.nextCursor || loading) return;
    const nextIdx = pageIndex + 1;
    setCursorStack((prev) => {
      const copy = prev.slice(0, nextIdx);
      copy.push(pagination.nextCursor);
      return copy;
    });
    setPageIndex(nextIdx);
  };

  const handlePrev = () => {
    if (pageIndex <= 0 || loading) return;
    setPageIndex((prev) => Math.max(0, prev - 1));
  };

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
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to perform job action."
      );
    } finally {
      setSubmitting(false);
    }
  };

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
          onClick={() => setRefreshTick((t) => t + 1)}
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
          const count = counts[tab.id] ?? 0;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                resetToFirstPage();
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
            onChange={(e) => setSearchQuery(e.target.value)}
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
            resetToFirstPage();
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
            resetToFirstPage();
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
              resetToFirstPage();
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
              {loading || jobs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted">
                    {loading
                      ? "Loading jobs queue..."
                      : "No jobs match this filter."}
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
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
        <ServerPaginationControls
          page={pageIndex + 1}
          pageSize={pagination.pageSize}
          itemCount={jobs.length}
          hasMore={pagination.hasMore}
          totalCount={pagination.totalCount}
          loading={loading}
          onPrev={handlePrev}
          onNext={handleNext}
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
