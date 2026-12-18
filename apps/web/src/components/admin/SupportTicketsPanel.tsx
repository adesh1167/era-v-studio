"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Clock,
  Inbox,
  Loader2,
  MailCheck,
  MailWarning,
  MessageSquareReply,
  RefreshCw,
  Save,
  Search,
  UserSearch,
  X,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  ServerPaginationControls,
} from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import type {
  SupportTicket,
  SupportTicketStatus,
} from "@/lib/contactIssues";
import { formatJobDate } from "@/lib/jobs";
import type { CursorPaginationMeta } from "@/lib/serverPagination";

const TICKETS_PAGE_SIZE = 10;

type TicketFilter = "all" | SupportTicketStatus;

interface TicketCounts {
  total: number;
  open: number;
  in_progress: number;
  resolved: number;
}

interface SupportTicketsPanelProps {
  onInspectCustomer: (uid: string, email: string) => void;
  onOpenCountChange?: (openCount: number) => void;
}

function statusBadgeMeta(status: SupportTicketStatus): {
  label: string;
  variant: "primary" | "surface" | "success";
} {
  if (status === "resolved") {
    return { label: "Resolved", variant: "success" };
  }
  if (status === "in_progress") {
    return { label: "In Progress", variant: "primary" };
  }
  return { label: "Open", variant: "surface" };
}

export function SupportTicketsPanel({
  onInspectCustomer,
  onOpenCountChange,
}: SupportTicketsPanelProps) {
  const { adminFetch } = useAdmin();
  const [filter, setFilter] = useState<TicketFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [counts, setCounts] = useState<TicketCounts>({
    total: 0,
    open: 0,
    in_progress: 0,
    resolved: 0,
  });
  const [pagination, setPagination] = useState<CursorPaginationMeta>({
    pageSize: TICKETS_PAGE_SIZE,
    hasMore: false,
    nextCursor: null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [draftReplies, setDraftReplies] = useState<Record<string, string>>({});
  const [draftStatuses, setDraftStatuses] = useState<
    Record<string, SupportTicketStatus>
  >({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setCursorStack([null]);
      setPageIndex(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const applyTicketPayload = useCallback(
    (res: {
      tickets: SupportTicket[];
      counts?: TicketCounts;
      pagination?: CursorPaginationMeta;
    }) => {
      setTickets(res.tickets);
      if (res.counts) {
        setCounts(res.counts);
        onOpenCountChange?.(res.counts.open);
      }
      if (res.pagination) {
        setPagination(res.pagination);
      }
      setDraftReplies((prev) => {
        const next = { ...prev };
        for (const ticket of res.tickets) {
          if (next[ticket.id] === undefined) {
            next[ticket.id] = "";
          }
        }
        return next;
      });
      setDraftStatuses((prev) => {
        const next = { ...prev };
        for (const ticket of res.tickets) {
          next[ticket.id] = ticket.status;
        }
        return next;
      });
    },
    [onOpenCountChange]
  );

  const currentCursor = cursorStack[pageIndex] ?? null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const run = async () => {
      try {
        const params = new URLSearchParams();
        params.set("limit", String(TICKETS_PAGE_SIZE));
        if (filter !== "all") params.set("status", filter);
        if (currentCursor) {
          params.set("cursor", currentCursor);
          params.set("includeCounts", "0");
        }
        if (debouncedSearch) params.set("q", debouncedSearch);
        if (fromDate) params.set("from", fromDate);
        if (toDate) params.set("to", toDate);

        const res = await adminFetch<{
          tickets: SupportTicket[];
          counts?: TicketCounts;
          pagination: CursorPaginationMeta;
        }>(`/api/admin/contact-messages?${params.toString()}`);
        if (cancelled) return;
        setError(null);
        applyTicketPayload(res);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load support tickets."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [
    adminFetch,
    applyTicketPayload,
    filter,
    currentCursor,
    debouncedSearch,
    fromDate,
    toDate,
    refreshTick,
  ]);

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

  const handleSaveTicket = async (ticket: SupportTicket) => {
    setSavingId(ticket.id);
    setError(null);
    setNotice(null);
    try {
      const nextStatus = draftStatuses[ticket.id] ?? ticket.status;
      const nextReply = (draftReplies[ticket.id] ?? "").trim();
      const res = await adminFetch<{
        ok: boolean;
        ticket: SupportTicket;
        replyEmailSent?: boolean;
        replyEmailSkipped?: boolean;
        replyEmailError?: string | null;
      }>(
        `/api/admin/contact-messages/${encodeURIComponent(ticket.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: nextStatus,
            replyMessage: nextReply || undefined,
          }),
        }
      );

      setTickets((prev) =>
        prev.map((item) => (item.id === ticket.id ? res.ticket : item))
      );
      if (nextReply) {
        setDraftReplies((prev) => ({ ...prev, [ticket.id]: "" }));
      }
      const refCode = `#${ticket.id.slice(0, 8).toUpperCase()}`;
      const statusText = statusBadgeMeta(res.ticket.status).label;
      if (res.replyEmailSent) {
        setNotice(
          `Updated ticket ${refCode} (${statusText}) and emailed ${ticket.userEmail}.`
        );
      } else if (res.replyEmailError) {
        setNotice(
          `Updated ticket ${refCode} (${statusText}), but email delivery failed: ${res.replyEmailError}`
        );
      } else {
        setNotice(`Updated ticket ${refCode} (${statusText}).`);
      }
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update support ticket."
      );
    } finally {
      setSavingId(null);
    }
  };

  const hasFilters = Boolean(searchQuery.trim() || fromDate || toDate);

  return (
    <div className="space-y-3">
      <div className="no-scrollbar flex flex-nowrap items-center justify-between gap-2 overflow-x-auto">
        <div className="flex flex-nowrap items-center gap-2">
          {(
            [
              { id: "all", label: "All", count: counts.total },
              { id: "open", label: "Open", count: counts.open },
              {
                id: "in_progress",
                label: "In Progress",
                count: counts.in_progress,
              },
              { id: "resolved", label: "Resolved", count: counts.resolved },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                resetToFirstPage();
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold tracking-wider whitespace-nowrap uppercase transition ${
                filter === tab.id
                  ? "border-primary-soft/40 bg-primary/15 text-primary-light"
                  : "border-foreground/10 bg-surface text-muted-soft hover:bg-foreground/5 hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              <span className="font-mono text-[11px] opacity-80">
                ({tab.count})
              </span>
            </button>
          ))}
        </div>

        <Button
          variant="secondary"
          size="xs"
          onClick={() => setRefreshTick((t) => t + 1)}
          disabled={loading}
          className="shrink-0 gap-1.5 whitespace-nowrap"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto p-1">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ticket ID, customer email, name, issue, or message..."
            aria-label="Search support tickets"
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

      {error ? (
        <Alert variant="error" role="alert">
          {error}
        </Alert>
      ) : null}

      {notice ? (
        <Alert variant="success" role="status">
          {notice}
        </Alert>
      ) : null}

      {loading && tickets.length === 0 ? (
        <div className="flex items-center gap-2 py-10 text-xs text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading support tickets...</span>
        </div>
      ) : tickets.length === 0 ? (
        <Card className="rounded-2xl p-8 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-foreground/10 bg-surface text-muted">
            <Inbox className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-semibold text-foreground">
            No support tickets found
          </p>
          <p className="mt-1 text-xs text-muted">
            Incoming messages from the Support page will appear here.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {tickets.map((ticket) => {
            const statusMeta = statusBadgeMeta(ticket.status);
            const currentStatus = draftStatuses[ticket.id] ?? ticket.status;
            const currentReply = draftReplies[ticket.id] ?? "";
            const isSaving = savingId === ticket.id;
            const threadMessages =
              ticket.messages && ticket.messages.length > 0
                ? ticket.messages
                : [
                    {
                      id: "initial",
                      sender: "user" as const,
                      senderName: ticket.userName || "Customer",
                      senderEmail: ticket.userEmail,
                      body: ticket.message,
                      createdAt: ticket.createdAt,
                    },
                  ];

            return (
              <Card key={ticket.id} className="rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground">
                        {ticket.issueLabel}
                      </h3>
                      <span className="font-mono text-[11px] text-muted">
                        #{ticket.id.slice(0, 8).toUpperCase()}
                      </span>
                      <Badge variant={statusMeta.variant} size="xs">
                        {statusMeta.label}
                      </Badge>
                      {ticket.emailSent ? (
                        <span
                          title="Delivered via email"
                          className="inline-flex items-center gap-1 rounded-md border border-success-soft/30 bg-success/10 px-2 py-0.5 font-mono text-[10px] text-success-light"
                        >
                          <MailCheck className="h-3 w-3" aria-hidden="true" />
                          <span>Emailed</span>
                        </span>
                      ) : (
                        <span
                          title="Saved to Firestore only (SMTP not configured)"
                          className="inline-flex items-center gap-1 rounded-md border border-primary-soft/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary-pale"
                        >
                          <MailWarning className="h-3 w-3" aria-hidden="true" />
                          <span>DB Only</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      <span className="font-medium text-foreground">
                        {ticket.userName}
                      </span>
                      <span className="font-mono text-primary-light">
                        {ticket.userEmail}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatJobDate(ticket.createdAt)}
                      </span>
                    </div>
                  </div>

                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      onInspectCustomer(ticket.userId, ticket.userEmail)
                    }
                    className="gap-1.5"
                  >
                    <UserSearch className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Inspect Customer</span>
                  </Button>
                </div>

                {/* Chronological Ticket Thread */}
                <div className="mt-3.5 space-y-2">
                  {threadMessages.map((msg) => {
                    const isAdmin = msg.sender === "admin";
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl border p-3.5 ${
                          isAdmin
                            ? "border-primary-soft/25 bg-primary/5"
                            : "border-foreground/10 bg-background-alt"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`font-mono text-[10px] font-semibold tracking-wider uppercase ${
                              isAdmin ? "text-primary-light" : "text-muted"
                            }`}
                          >
                            {isAdmin
                              ? `${msg.senderName} (Admin)`
                              : `${msg.senderName} (Customer)`}
                          </span>
                          <span className="text-[11px] text-muted">
                            {formatJobDate(msg.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-muted-soft">
                          {msg.body}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-[170px_minmax(0,1fr)_auto] sm:items-end">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`ticket-status-${ticket.id}`}
                      className="block font-mono text-[10px] font-semibold tracking-wider text-muted uppercase"
                    >
                      Status
                    </label>
                    <select
                      id={`ticket-status-${ticket.id}`}
                      value={currentStatus}
                      onChange={(e) =>
                        setDraftStatuses((prev) => ({
                          ...prev,
                          [ticket.id]: e.target.value as SupportTicketStatus,
                        }))
                      }
                      className="block h-10 w-full rounded-lg border border-foreground/15 bg-background-alt px-2.5 text-xs text-foreground focus:border-primary"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`ticket-reply-${ticket.id}`}
                      className="flex items-center gap-1 font-mono text-[10px] font-semibold tracking-wider text-muted uppercase"
                    >
                      <MessageSquareReply className="h-3 w-3" aria-hidden="true" />
                      <span className="pt-0.5">Reply</span>
                    </label>
                    <textarea
                      id={`ticket-reply-${ticket.id}`}
                      rows={1}
                      value={currentReply}
                      onChange={(e) =>
                        setDraftReplies((prev) => ({
                          ...prev,
                          [ticket.id]: e.target.value,
                        }))
                      }
                      placeholder="Write a new reply (appends to thread & emails customer)..."
                      className="block min-h-10 w-full resize-y rounded-lg border border-foreground/15 bg-background-alt px-3 py-2.5 text-xs leading-snug text-foreground placeholder:text-subtle focus:border-primary"
                    />
                  </div>

                  <Button
                    variant="primary"
                    size="sm"
                    disabled={isSaving}
                    onClick={() => void handleSaveTicket(ticket)}
                    className="h-10 gap-1.5"
                  >
                    {isSaving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isSaving
                        ? "Saving..."
                        : currentReply.trim()
                          ? "Send Reply"
                          : "Save Status"}
                    </span>
                  </Button>
                </div>
              </Card>
            );
          })}

          <ServerPaginationControls
            page={pageIndex + 1}
            pageSize={pagination.pageSize}
            itemCount={tickets.length}
            hasMore={pagination.hasMore}
            totalCount={pagination.totalCount}
            loading={loading}
            onPrev={handlePrev}
            onNext={handleNext}
            itemLabel="tickets"
          />
        </div>
      )}
    </div>
  );
}
