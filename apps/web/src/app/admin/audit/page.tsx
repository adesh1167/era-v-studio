"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { AdminAuditLog } from "@retro-studio/shared";
import { Alert, Badge, Button, Card } from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { formatJobDate } from "@/lib/jobs";

export default function AdminAuditLogPage() {
  const { adminFetch } = useAdmin();
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [scopedToSelf, setScopedToSelf] = useState(false);
  const [actionFilter, setActionFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");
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

      <div className="grid gap-3 sm:grid-cols-2">
        <input
          type="search"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          placeholder="Filter by action (e.g., job.refund, credits.adjust)..."
          aria-label="Filter by action"
          className="h-10 rounded-xl border border-white/15 bg-surface px-3.5 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
        />
        <input
          type="search"
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          placeholder="Filter by actor email or UID..."
          aria-label="Filter by actor"
          className="h-10 rounded-xl border border-white/15 bg-surface px-3.5 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
        />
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
                        {entry.targetType}:{entry.targetId}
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
                          <pre className="mt-2 max-w-sm overflow-x-auto rounded-lg border border-white/10 bg-black/60 p-2 font-mono text-[10px] text-muted-soft">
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
      </Card>
    </div>
  );
}
