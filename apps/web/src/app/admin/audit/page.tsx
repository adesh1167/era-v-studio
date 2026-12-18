"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import type { AdminAuditLog } from "@retro-studio/shared";
import { Alert, Badge, Button, Card, PaginationControls } from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { formatJobDate } from "@/lib/jobs";
import { matchesDateRange, paginateItems } from "@/lib/pagination";

const AUDIT_PAGE_SIZE = 20;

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
  return `${entry.targetType}:${entry.targetId}`;
}

export default function AdminAuditLogPage() {
  const { adminFetch } = useAdmin();
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [scopedToSelf, setScopedToSelf] = useState(false);
  const [actionFilter, setActionFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");
  const [searchFilter, setSearchFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (actionFilter.trim()) params.set("action", actionFilter.trim());
      if (actorFilter.trim()) params.set("actor", actorFilter.trim());
      const qs = params.toString() ? `?${params.toString()}` : "";
      const res = await adminFetch<{
        logs: AdminAuditLog[];
        scopedToSelf: boolean;
      }>(`/api/admin/audit-logs${qs}`);
      setLogs(res.logs);
      setScopedToSelf(res.scopedToSelf);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load audit logs."
      );
    } finally {
      setLoading(false);
    }
  }, [actionFilter, actorFilter, adminFetch]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const params = new URLSearchParams();
        if (actionFilter.trim()) params.set("action", actionFilter.trim());
        if (actorFilter.trim()) params.set("actor", actorFilter.trim());
        const qs = params.toString() ? `?${params.toString()}` : "";
        const res = await adminFetch<{
          logs: AdminAuditLog[];
          scopedToSelf: boolean;
        }>(`/api/admin/audit-logs${qs}`);
        if (cancelled) return;
        setLogs(res.logs);
        setScopedToSelf(res.scopedToSelf);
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
    void init();
    return () => {
      cancelled = true;
    };
  }, [actionFilter, actorFilter, adminFetch]);

  const filteredLogs = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return logs.filter((entry) => {
      if (!matchesDateRange(entry.createdAt, fromDate, toDate)) return false;
      if (!q) return true;
      const targetText = formatAuditTarget(entry).toLowerCase();
      return (
        targetText.includes(q) ||
        entry.reason.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.actorEmail.toLowerCase().includes(q)
      );
    });
  }, [logs, searchFilter, fromDate, toDate]);

  const paginated = useMemo(
    () => paginateItems(filteredLogs, page, AUDIT_PAGE_SIZE),
    [filteredLogs, page]
  );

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
          onClick={() => void loadLogs()}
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
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
          placeholder="Action (e.g. job.refund)..."
          aria-label="Filter by action"
          className="h-10 w-44 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3.5 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none sm:flex-1 sm:min-w-[160px]"
        />
        <input
          type="search"
          value={actorFilter}
          onChange={(e) => {
            setActorFilter(e.target.value);
            setPage(1);
          }}
          placeholder="Actor email or UID..."
          aria-label="Filter by actor"
          className="h-10 w-44 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3.5 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none sm:flex-1 sm:min-w-[160px]"
        />
        <input
          type="search"
          value={searchFilter}
          onChange={(e) => {
            setSearchFilter(e.target.value);
            setPage(1);
          }}
          placeholder="Target or reason..."
          aria-label="Search target or reason"
          className="h-10 w-44 shrink-0 rounded-xl border border-foreground/15 bg-surface px-3.5 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none sm:flex-1 sm:min-w-[160px]"
        />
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
              setPage(1);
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
              ) : paginated.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted">
                    No matching audit entries.
                  </td>
                </tr>
              ) : (
                paginated.items.map((entry) => {
                  const expanded = expandedId === entry.id;
                  return (
                    <tr key={entry.id}>
                      <td className="font-mono text-xs text-muted whitespace-nowrap">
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
        <PaginationControls
          currentPage={paginated.page}
          totalItems={paginated.totalItems}
          pageSize={AUDIT_PAGE_SIZE}
          onPageChange={setPage}
          itemLabel="audit entries"
          className="px-2 pb-1"
        />
      </Card>
    </div>
  );
}
