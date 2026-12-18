"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import type { AdminAuditLog } from "@retro-studio/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
  ServerPaginationControls,
} from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { formatJobDate } from "@/lib/jobs";
import type { CursorPaginationMeta } from "@/lib/serverPagination";

const AUDIT_PAGE_SIZE = 20;

interface AuditLogsResponse {
  logs: AdminAuditLog[];
  scopedToSelf: boolean;
  pagination: CursorPaginationMeta;
}

function formatAuditTarget(entry: AdminAuditLog): string {
  if (entry.targetType === "team") {
    const afterEmail =
      entry.after && typeof entry.after.email === "string"
        ? entry.after.email.trim()
        : "";
    const beforeEmail =
      entry.before && typeof entry.before.email === "string"
        ? entry.before.email.trim()
        : "";
    const email = afterEmail || beforeEmail;
    return `team:${email || entry.targetId}`;
  }
  if (entry.targetType === "support_ticket") {
    const email =
      entry.after && typeof entry.after.userEmail === "string"
        ? entry.after.userEmail.trim()
        : "";
    const shortRef = entry.targetId.slice(0, 8).toUpperCase();
    return email
      ? `ticket:#${shortRef} (${email})`
      : `ticket:#${shortRef}`;
  }
  return `${entry.targetType}:${entry.targetId}`;
}

export default function AdminAuditLogPage() {
  const { adminFetch } = useAdmin();
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [scopedToSelf, setScopedToSelf] = useState(false);
  const [pagination, setPagination] = useState<CursorPaginationMeta>({
    pageSize: AUDIT_PAGE_SIZE,
    hasMore: false,
    nextCursor: null,
  });

  const [actionFilter, setActionFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");
  const [searchFilter, setSearchFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Debounced text filters so typing doesn't fire a request per keystroke
  const [debouncedFilters, setDebouncedFilters] = useState({
    action: "",
    actor: "",
    q: "",
  });

  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFilters({
        action: actionFilter.trim(),
        actor: actorFilter.trim(),
        q: searchFilter.trim(),
      });
      setCursorStack([null]);
      setPageIndex(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [actionFilter, actorFilter, searchFilter]);

  const currentCursor = cursorStack[pageIndex] ?? null;

  const buildQueryString = useCallback(
    (cursor: string | null) => {
      const params = new URLSearchParams();
      params.set("limit", String(AUDIT_PAGE_SIZE));
      if (cursor) params.set("cursor", cursor);
      if (debouncedFilters.action) params.set("action", debouncedFilters.action);
      if (debouncedFilters.actor) params.set("actor", debouncedFilters.actor);
      if (debouncedFilters.q) params.set("q", debouncedFilters.q);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      return `?${params.toString()}`;
    },
    [debouncedFilters, fromDate, toDate]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    async function fetchPage() {
      try {
        const qs = buildQueryString(currentCursor);
        const res = await adminFetch<AuditLogsResponse>(
          `/api/admin/audit-logs${qs}`
        );
        if (cancelled) return;
        setLogs(res.logs);
        setScopedToSelf(res.scopedToSelf);
        setPagination(
          res.pagination ?? {
            pageSize: AUDIT_PAGE_SIZE,
            hasMore: false,
            nextCursor: null,
          }
        );
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Unable to load audit logs."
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
  }, [adminFetch, buildQueryString, currentCursor, refreshTick]);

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

  const hasActiveFilters = Boolean(
    actionFilter.trim() ||
      actorFilter.trim() ||
      searchFilter.trim() ||
      fromDate ||
      toDate
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl tracking-wider uppercase">
            Immutable Audit Log
          </h2>
          <p className="text-xs text-muted">
            {scopedToSelf
              ? "Showing your own admin actions (super_admin sees all staff actions)."
              : "Chronological ledger of every state-changing admin operation."}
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

      <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto p-1">
        <input
          type="search"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          placeholder="Action (e.g. support.ticket.reply)..."
          aria-label="Filter by action"
          className="h-10 w-44 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3.5 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none sm:min-w-[160px] sm:flex-1"
        />
        <input
          type="search"
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          placeholder="Actor email or UID..."
          aria-label="Filter by actor"
          className="h-10 w-44 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3.5 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none sm:min-w-[160px] sm:flex-1"
        />
        <input
          type="search"
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          placeholder="Target or reason..."
          aria-label="Search target or reason"
          className="h-10 w-44 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3.5 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none sm:min-w-[160px] sm:flex-1"
        />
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
        {hasActiveFilters ? (
          <Button
            variant="secondary"
            size="icon"
            aria-label="Clear filters"
            title="Clear filters"
            onClick={() => {
              setActionFilter("");
              setActorFilter("");
              setSearchFilter("");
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

      <Card variant="panel" padding="sm">
        <div
          tabIndex={0}
          role="region"
          aria-label="Admin audit logs table"
          className="admin-table-wrapper"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Actor</th>
                <th scope="col">Action</th>
                <th scope="col">Target</th>
                <th scope="col">Reason</th>
                <th scope="col">Diff</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted">
                    Loading audit log...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted">
                    No matching audit entries.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => {
                  const expanded = expandedId === entry.id;
                  return (
                    <tr key={entry.id}>
                      <td className="font-mono text-xs whitespace-nowrap text-muted">
                        {formatJobDate(entry.createdAt)}
                      </td>
                      <td>
                        <div className="text-xs text-foreground">
                          {entry.actorEmail || entry.actorUid}
                        </div>
                        <Badge variant="neutral" size="xs" className="mt-1">
                          {entry.actorRole}
                        </Badge>
                      </td>
                      <td>
                        <Badge variant="primary-outline" size="xs">
                          {entry.action}
                        </Badge>
                      </td>
                      <td className="font-mono text-xs text-muted-soft">
                        {formatAuditTarget(entry)}
                      </td>
                      <td className="max-w-xs text-xs text-muted-soft">
                        {entry.reason}
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(expanded ? null : entry.id)
                          }
                          className="font-mono text-[11px] text-primary-light hover:underline"
                        >
                          {expanded ? "Hide JSON" : "View JSON"}
                        </button>
                        {expanded ? (
                          <pre className="mt-2 max-w-sm overflow-x-auto rounded-lg border border-foreground/10 bg-background-alt p-2 font-mono text-[10px] text-muted-soft">
                            {JSON.stringify(
                              { before: entry.before, after: entry.after },
                              null,
                              2
                            )}
                          </pre>
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <ServerPaginationControls
          page={pageIndex + 1}
          pageSize={pagination.pageSize}
          itemCount={logs.length}
          hasMore={pagination.hasMore}
          totalCount={pagination.totalCount}
          loading={loading}
          onPrev={handlePrev}
          onNext={handleNext}
          itemLabel="audit entries"
          className="px-2 pb-1"
        />
      </Card>
    </div>
  );
}
