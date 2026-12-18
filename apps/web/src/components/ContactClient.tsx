"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Inbox,
  Mail,
  MessageSquareReply,
  RefreshCw,
  Send,
  User as UserIcon,
} from "lucide-react";
import {
  Alert,
  AuthGate,
  Badge,
  Button,
  Card,
  SectionHeading,
  ServerPaginationControls,
} from "@/components/ui";
import { useAuth } from "./AuthProvider";
import {
  CONTACT_ISSUES,
  findContactIssue,
  type SupportTicket,
  type SupportTicketStatus,
} from "@/lib/contactIssues";
import { formatJobDate } from "@/lib/jobs";
import type { CursorPaginationMeta } from "@/lib/serverPagination";

const USER_TICKETS_PAGE_SIZE = 6;

const MIN_MESSAGE_LENGTH = 10;
const MAX_MESSAGE_LENGTH = 4000;

interface SubmissionSuccess {
  ticketId: string;
  issueLabel: string;
  emailSent: boolean;
}

function ticketStatusBadge(status: SupportTicketStatus): {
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

export function ContactClient() {
  const { user, profile, loading, getIdToken } = useAuth();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);

  const [issueId, setIssueId] = useState("");
  const [message, setMessage] = useState("");
  const [issueError, setIssueError] = useState<string | null>(null);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<SubmissionSuccess | null>(null);

  // Single-open accordion state (all collapsed by default)
  const [expandedTicketId, setExpandedTicketId] = useState<string | null>(null);
  const [ticketsCursorStack, setTicketsCursorStack] = useState<Array<string | null>>([
    null,
  ]);
  const [ticketsPageIndex, setTicketsPageIndex] = useState(0);
  const [ticketsPagination, setTicketsPagination] = useState<CursorPaginationMeta>({
    pageSize: USER_TICKETS_PAGE_SIZE,
    hasMore: false,
    nextCursor: null,
  });

  // Per-ticket threaded follow-up reply state
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replySendingId, setReplySendingId] = useState<string | null>(null);
  const [replyErrors, setReplyErrors] = useState<Record<string, string | null>>({});

  const issueRef = useRef<HTMLSelectElement | null>(null);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);

  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@eravstudio.com";

  const loadTickets = useCallback(
    async (cursor: string | null = null) => {
      if (!user) return;
      setLoadingTickets(true);
      setTicketsError(null);
      try {
        const token = await getIdToken();
        if (!token) return;
        const params = new URLSearchParams();
        params.set("limit", String(USER_TICKETS_PAGE_SIZE));
        if (cursor) params.set("cursor", cursor);
        const res = await fetch(`/api/contact?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json().catch(() => ({}))) as {
          tickets?: SupportTicket[];
          pagination?: CursorPaginationMeta;
          error?: string;
        };
        if (!res.ok) {
          setTicketsError(data.error || "Unable to load your recent tickets.");
          return;
        }
        const items = Array.isArray(data.tickets) ? data.tickets : [];
        setTickets(items);
        setTicketsPagination(
          data.pagination ?? {
            pageSize: USER_TICKETS_PAGE_SIZE,
            hasMore: false,
            nextCursor: null,
            totalCount: items.length,
          }
        );
        if (!cursor) {
          setTicketsCursorStack([null]);
          setTicketsPageIndex(0);
        }
      } catch {
        setTicketsError("Unable to load your recent tickets right now.");
      } finally {
        setLoadingTickets(false);
      }
    },
    [user, getIdToken]
  );

  const handleTicketsNext = () => {
    if (
      !ticketsPagination.hasMore ||
      !ticketsPagination.nextCursor ||
      loadingTickets
    ) {
      return;
    }
    const nextCursor = ticketsPagination.nextCursor;
    const nextIdx = ticketsPageIndex + 1;
    setTicketsCursorStack((prev) => {
      const copy = prev.slice(0, nextIdx);
      copy.push(nextCursor);
      return copy;
    });
    setTicketsPageIndex(nextIdx);
    void loadTickets(nextCursor);
  };

  const handleTicketsPrev = () => {
    if (ticketsPageIndex <= 0 || loadingTickets) return;
    const prevIdx = Math.max(0, ticketsPageIndex - 1);
    const prevCursor = ticketsCursorStack[prevIdx] ?? null;
    setTicketsPageIndex(prevIdx);
    void loadTickets(prevCursor);
  };

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;

    const run = async () => {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const res = await fetch(`/api/contact?limit=${USER_TICKETS_PAGE_SIZE}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json().catch(() => ({}))) as {
          tickets?: SupportTicket[];
          pagination?: CursorPaginationMeta;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok) {
          setTicketsError(data.error || "Unable to load your recent tickets.");
          return;
        }
        const items = Array.isArray(data.tickets) ? data.tickets : [];
        setTicketsError(null);
        setTickets(items);
        setTicketsPagination(
          data.pagination ?? {
            pageSize: USER_TICKETS_PAGE_SIZE,
            hasMore: false,
            nextCursor: null,
            totalCount: items.length,
          }
        );
      } catch {
        if (!cancelled) {
          setTicketsError("Unable to load your recent tickets right now.");
        }
      } finally {
        if (!cancelled) {
          setLoadingTickets(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [loading, user, getIdToken]);

  if (loading) {
    return (
      <section
        aria-busy="true"
        aria-label="Loading support"
        className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14"
      >
        {/* SectionHeading skeleton */}
        <div className="space-y-2">
          <div className="h-3.5 w-28 animate-pulse rounded bg-primary/25" />
          <div className="h-9 w-36 animate-pulse rounded-lg bg-foreground/10 sm:h-10" />
          <div className="h-4 w-full max-w-xl animate-pulse rounded bg-foreground/5" />
        </div>

        {/* 2-Column Layout: Recent Tickets left, Sticky New Support Request right */}
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-start">
          {/* Left Column: Recent Tickets */}
          <div className="min-w-0 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-7 w-40 animate-pulse rounded bg-foreground/10" />
                <div className="h-5 w-7 animate-pulse rounded-full bg-foreground/10" />
              </div>
              <div className="h-9 w-24 animate-pulse rounded-lg border border-foreground/10 bg-foreground/5" />
            </div>

            <div className="space-y-3">
              {[0, 1].map((idx) => (
                <Card key={idx} className="rounded-2xl p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <div className="h-4 w-44 animate-pulse rounded bg-foreground/10" />
                        <div className="h-3.5 w-16 animate-pulse rounded bg-foreground/5" />
                      </div>
                      <div className="h-3 w-36 animate-pulse rounded bg-foreground/5" />
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-5 w-16 animate-pulse rounded-full bg-foreground/10" />
                      <div className="h-4 w-4 animate-pulse rounded bg-foreground/10" />
                    </div>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <div className="h-3.5 w-full animate-pulse rounded bg-foreground/5" />
                    <div className="h-3.5 w-3/4 animate-pulse rounded bg-foreground/5" />
                  </div>
                </Card>
              ))}
            </div>
          </div>

          {/* Right Column: Sticky New Support Request Card */}
          <aside className="lg:sticky lg:top-24">
            <Card variant="active" className="rounded-3xl p-6 shadow-2xl">
              <div className="h-7 w-52 animate-pulse rounded bg-foreground/10" />
              <div className="mt-2 space-y-1.5">
                <div className="h-3 w-full animate-pulse rounded bg-foreground/5" />
                <div className="h-3 w-3/4 animate-pulse rounded bg-foreground/5" />
              </div>

              {/* Sending As account box */}
              <div className="mt-4 rounded-2xl border border-foreground/10 bg-background-alt/80 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-2.5 w-20 animate-pulse rounded bg-foreground/10" />
                  <div className="h-5 w-16 animate-pulse rounded-full bg-foreground/10" />
                </div>
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <div className="h-3.5 w-3.5 animate-pulse rounded bg-primary/25" />
                    <div className="h-3.5 w-32 animate-pulse rounded bg-foreground/10" />
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-3.5 w-3.5 animate-pulse rounded bg-primary/25" />
                    <div className="h-3.5 w-48 animate-pulse rounded bg-foreground/10" />
                  </div>
                </div>
              </div>

              {/* Popular Issue select */}
              <div className="mt-5 space-y-2">
                <div className="h-3 w-28 animate-pulse rounded bg-foreground/10" />
                <div className="h-11 w-full animate-pulse rounded-xl border border-foreground/10 bg-background-alt" />
              </div>

              {/* Message textarea */}
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="h-3 w-20 animate-pulse rounded bg-foreground/10" />
                  <div className="h-3 w-14 animate-pulse rounded bg-foreground/5" />
                </div>
                <div className="h-32 w-full animate-pulse rounded-xl border border-foreground/10 bg-background-alt" />
                <div className="h-3 w-28 animate-pulse rounded bg-foreground/5" />
              </div>

              {/* Submit button & direct email */}
              <div className="mt-4 h-12 w-full animate-pulse rounded-xl bg-primary/25" />
              <div className="mx-auto mt-3.5 h-3 w-48 animate-pulse rounded bg-foreground/5" />
            </Card>
          </aside>
        </div>
      </section>
    );
  }

  if (!user) {
    return (
      <div>
        <AuthGate
          eyebrow="Support Desk"
          title="Sign In for Support"
          description="Sign in with your Era V Studio account to track your recent tickets and send new requests with your verified account details attached automatically."
        />
        <p className="mx-auto -mt-12 mb-16 max-w-md px-4 text-center text-xs text-muted">
          Locked out of your account? Email us directly at{" "}
          <a
            href={`mailto:${supportEmail}`}
            className="text-primary-light underline decoration-primary-soft/40 underline-offset-2 hover:text-primary-pale"
          >
            {supportEmail}
          </a>
          .
        </p>
      </div>
    );
  }

  const accountEmail = (profile?.email || user.email || "").trim();
  const accountName =
    (profile?.displayName || user.displayName || "").trim() ||
    accountEmail.split("@")[0] ||
    "Era V Member";
  const selectedIssue = findContactIssue(issueId);

  const validateIssue = (value: string): string | null => {
    if (!value || !findContactIssue(value)) {
      return "Please choose an issue category from the list.";
    }
    return null;
  };

  const validateMessage = (value: string): string | null => {
    const trimmed = value.trim();
    if (trimmed.length < MIN_MESSAGE_LENGTH) {
      return `Please enter at least ${MIN_MESSAGE_LENGTH} characters describing your issue.`;
    }
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      return `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`;
    }
    return null;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    const nextIssueError = validateIssue(issueId);
    const nextMessageError = validateMessage(message);
    setIssueError(nextIssueError);
    setMessageError(nextMessageError);

    if (nextIssueError) {
      issueRef.current?.focus();
      return;
    }
    if (nextMessageError) {
      messageRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const token = await getIdToken();
      if (!token) {
        setSubmitError("Your session expired. Please sign in again.");
        return;
      }

      const response = await fetch("/api/contact", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          issueId,
          message: message.trim(),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        ticketId?: string;
        emailSent?: boolean;
        ticket?: SupportTicket;
        error?: string;
      };

      if (!response.ok || !payload.ok || !payload.ticketId) {
        setSubmitError(
          payload.error ||
            "Unable to send your message right now. Please try again."
        );
        return;
      }

      if (payload.ticket) {
        setTickets((prev) => [payload.ticket!, ...prev]);
      } else {
        void loadTickets();
      }

      setSuccess({
        ticketId: payload.ticketId,
        issueLabel: selectedIssue?.label ?? "Support Request",
        emailSent: Boolean(payload.emailSent),
      });
      setIssueId("");
      setMessage("");
      setIssueError(null);
      setMessageError(null);
    } catch {
      setSubmitError(
        "Network error while sending your message. Please check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendFollowUp = async (ticketId: string) => {
    const draft = (replyDrafts[ticketId] ?? "").trim();
    if (draft.length < 2) {
      setReplyErrors((prev) => ({
        ...prev,
        [ticketId]: "Please enter a reply message.",
      }));
      return;
    }

    setReplySendingId(ticketId);
    setReplyErrors((prev) => ({ ...prev, [ticketId]: null }));
    try {
      const token = await getIdToken();
      if (!token) {
        setReplyErrors((prev) => ({
          ...prev,
          [ticketId]: "Your session expired. Please sign in again.",
        }));
        return;
      }

      const res = await fetch(
        `/api/contact/${encodeURIComponent(ticketId)}/reply`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ message: draft }),
        }
      );

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        ticket?: SupportTicket;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.ticket) {
        setReplyErrors((prev) => ({
          ...prev,
          [ticketId]: data.error || "Unable to send your reply right now.",
        }));
        return;
      }

      setTickets((prev) =>
        prev.map((item) => (item.id === ticketId ? data.ticket! : item))
      );
      setReplyDrafts((prev) => ({ ...prev, [ticketId]: "" }));
    } catch {
      setReplyErrors((prev) => ({
        ...prev,
        [ticketId]: "Network error while sending your reply.",
      }));
    } finally {
      setReplySendingId(null);
    }
  };

  return (
    <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <SectionHeading
        as="h1"
        eyebrow="Support Desk"
        title="Support"
        description="Track your recent tickets and replies, or open a new support request for help with credits, missions, or your Media Vault."
      />

      {/* Mobile: Recent Tickets first, Contact form below. Desktop (lg+): Recent Tickets left, Contact form sticky on the right */}
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-start">
        {/* Recent Tickets Column */}
        <div className="min-w-0 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-2xl tracking-wider text-foreground uppercase">
                Recent Tickets
              </h2>
              <Badge variant="surface" size="xs" className="font-mono">
                {tickets.length}
              </Badge>
            </div>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void loadTickets()}
              disabled={loadingTickets}
              className="gap-1.5"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingTickets ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
          </div>

          {ticketsError ? (
            <Alert variant="error" role="alert">
              {ticketsError}
            </Alert>
          ) : null}

          {loadingTickets && tickets.length === 0 ? (
            <div className="space-y-3.5" aria-busy="true" aria-label="Loading tickets">
              {[0, 1].map((idx) => (
                <Card key={idx} className="rounded-2xl p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <div className="h-4 w-44 animate-pulse rounded bg-foreground/10" />
                        <div className="h-3.5 w-16 animate-pulse rounded bg-foreground/5" />
                      </div>
                      <div className="h-3 w-32 animate-pulse rounded bg-foreground/5" />
                    </div>
                    <div className="h-5 w-16 animate-pulse rounded-full bg-foreground/10" />
                  </div>
                  <div className="mt-3.5 space-y-2">
                    <div className="h-3.5 w-full animate-pulse rounded bg-foreground/5" />
                    <div className="h-3.5 w-4/5 animate-pulse rounded bg-foreground/5" />
                  </div>
                </Card>
              ))}
            </div>
          ) : tickets.length === 0 ? (
            <Card className="rounded-3xl p-8 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-foreground/10 bg-surface text-muted">
                <Inbox className="h-6 w-6" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-sm font-semibold text-foreground">
                No support tickets yet
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-muted">
                When you send a message through the contact form, your ticket
                status and replies from our team will appear here.
              </p>
            </Card>
          ) : (
            <div className="space-y-3">
              {tickets.map((ticket) => {
                const statusMeta = ticketStatusBadge(ticket.status);
                const threadMessages =
                  ticket.messages && ticket.messages.length > 0
                    ? ticket.messages
                    : [
                        {
                          id: "initial",
                          sender: "user" as const,
                          senderName: ticket.userName || "You",
                          senderEmail: ticket.userEmail,
                          body: ticket.message,
                          createdAt: ticket.createdAt,
                        },
                      ];
                const latestMsg = threadMessages[threadMessages.length - 1];
                const isExpanded = expandedTicketId === ticket.id;
                const panelId = `ticket-panel-${ticket.id}`;
                const replyDraft = replyDrafts[ticket.id] ?? "";
                const replyError = replyErrors[ticket.id] ?? null;
                const isSendingReply = replySendingId === ticket.id;

                return (
                  <Card
                    key={ticket.id}
                    variant={isExpanded ? "active" : undefined}
                    padding="none"
                    className="overflow-hidden rounded-2xl transition-colors"
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      onClick={() =>
                        setExpandedTicketId((prev) =>
                          prev === ticket.id ? null : ticket.id
                        )
                      }
                      className="w-full p-5 text-left transition-colors hover:bg-foreground/[0.02] hover:cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-foreground">
                              {ticket.issueLabel}
                            </h3>
                            <span className="font-mono text-[11px] text-muted">
                              #{ticket.id.slice(0, 8).toUpperCase()}
                            </span>
                          </div>
                          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{formatJobDate(ticket.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {threadMessages.length}{" "}
                              {threadMessages.length === 1 ? "message" : "messages"}
                            </span>
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge variant={statusMeta.variant} size="xs">
                            {statusMeta.label}
                          </Badge>
                          <ChevronDown
                            className={`h-4 w-4 text-muted transition-transform duration-200 ${
                              isExpanded ? "rotate-180 text-primary-light" : ""
                            }`}
                            aria-hidden="true"
                          />
                        </div>
                      </div>

                      {!isExpanded && latestMsg ? (
                        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted-soft sm:text-sm">
                          {latestMsg.sender === "admin" ? (
                            <span className="font-semibold text-primary-light">
                              Support:{" "}
                            </span>
                          ) : null}
                          {latestMsg.body}
                        </p>
                      ) : null}
                    </button>

                    {isExpanded ? (
                      <div
                        id={panelId}
                        className="border-t border-foreground/10 px-5 pt-4 pb-5"
                      >
                        {/* Chronological Conversation Thread */}
                        <div className="space-y-2.5">
                          {threadMessages.map((msg) => {
                            const isAdmin = msg.sender === "admin";
                            return (
                              <div
                                key={msg.id}
                                className={`rounded-xl border p-3.5 ${
                                  isAdmin
                                    ? "border-primary-soft/25 bg-primary/5"
                                    : "border-foreground/10 bg-background-alt/80"
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p
                                    className={`flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-wider uppercase ${
                                      isAdmin ? "text-primary-light" : "text-muted"
                                    }`}
                                  >
                                    {isAdmin ? (
                                      <MessageSquareReply
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <UserIcon
                                        className="h-3 w-3"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span>{isAdmin ? "Support Team" : "You"}</span>
                                  </p>
                                  <span className="text-[11px] text-muted">
                                    {formatJobDate(msg.createdAt)}
                                  </span>
                                </div>
                                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-foreground sm:text-sm">
                                  {msg.body}
                                </p>
                              </div>
                            );
                          })}
                        </div>

                        {/* Inline Follow-Up Reply Box */}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSendFollowUp(ticket.id);
                          }}
                          className="mt-4 border-t border-foreground/10 pt-3.5"
                        >
                          <label
                            htmlFor={`user-reply-${ticket.id}`}
                            className="sr-only"
                          >
                            Reply to ticket #{ticket.id.slice(0, 8).toUpperCase()}
                          </label>
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                            <textarea
                              id={`user-reply-${ticket.id}`}
                              rows={2}
                              maxLength={MAX_MESSAGE_LENGTH}
                              value={replyDraft}
                              onChange={(e) => {
                                setReplyDrafts((prev) => ({
                                  ...prev,
                                  [ticket.id]: e.target.value,
                                }));
                                if (replyError) {
                                  setReplyErrors((prev) => ({
                                    ...prev,
                                    [ticket.id]: null,
                                  }));
                                }
                              }}
                              placeholder={
                                ticket.status === "resolved"
                                  ? "Add a reply (will reopen this ticket)..."
                                  : "Write a follow-up reply..."
                              }
                              className="block w-full flex-1 resize-y rounded-xl border border-foreground/15 bg-background-alt px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-subtle transition-colors focus:border-primary sm:text-sm"
                            />
                            <Button
                              type="submit"
                              variant="secondary"
                              size="sm"
                              disabled={isSendingReply || !replyDraft.trim()}
                              className="shrink-0 gap-1.5"
                            >
                              <Send className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{isSendingReply ? "Sending..." : "Reply"}</span>
                            </Button>
                          </div>
                          {replyError ? (
                            <p className="mt-1.5 text-xs text-secondary-pale">
                              {replyError}
                            </p>
                          ) : null}
                        </form>
                      </div>
                    ) : null}
                  </Card>
                );
              })}

              <ServerPaginationControls
                page={ticketsPageIndex + 1}
                pageSize={ticketsPagination.pageSize}
                itemCount={tickets.length}
                hasMore={ticketsPagination.hasMore}
                totalCount={ticketsPagination.totalCount}
                loading={loadingTickets}
                onPrev={handleTicketsPrev}
                onNext={handleTicketsNext}
                itemLabel="tickets"
              />
            </div>
          )}
        </div>

        {/* Contact Form Column (Sticky on Desktop Right) */}
        <aside
          aria-label="Send a support message"
          className="lg:sticky lg:top-24"
        >
          <Card variant="active" className="rounded-3xl p-6 shadow-2xl">
            <h2 className="font-display text-2xl tracking-wider text-foreground uppercase">
              New Support Request
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Pick an issue below and we will follow up both here and at your
              account email.
            </p>

            {/* Account identity banner */}
            <div className="mt-4 rounded-2xl border border-foreground/10 bg-background-alt/80 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[10px] font-semibold tracking-[0.16em] text-muted uppercase">
                  Sending As
                </p>
                <Badge variant="surface" size="xs">
                  Verified
                </Badge>
              </div>
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center gap-2 text-xs text-foreground">
                  <UserIcon
                    className="h-3.5 w-3.5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium">{accountName}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-primary-light">
                  <Mail
                    className="h-3.5 w-3.5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span className="truncate font-mono">{accountEmail}</span>
                </div>
              </div>
            </div>

            {success ? (
              <div className="mt-5 space-y-4">
                <Alert variant="success" role="status" ariaLive="polite">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-success-light"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <p className="font-semibold text-foreground">
                        Ticket submitted ({success.issueLabel})
                      </p>
                      <p className="text-xs leading-relaxed text-success-pale">
                        Ref{" "}
                        <span className="font-mono font-semibold text-foreground">
                          #{success.ticketId.slice(0, 8).toUpperCase()}
                        </span>
                        . Track updates in Recent Tickets or via{" "}
                        <span className="font-mono text-foreground">
                          {accountEmail}
                        </span>
                        .
                      </p>
                    </div>
                  </div>
                </Alert>

                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onClick={() => setSuccess(null)}
                >
                  Send Another Message
                </Button>
              </div>
            ) : (
              <form
                method="POST"
                action="/api/contact"
                onSubmit={handleSubmit}
                noValidate
                className="mt-5 space-y-4"
              >
                {submitError ? (
                  <Alert variant="error" role="alert" ariaLive="assertive">
                    {submitError}
                  </Alert>
                ) : null}

                <div className="space-y-1.5">
                  <label
                    htmlFor="contact-issue"
                    className="block text-xs font-semibold tracking-wider text-muted-soft uppercase"
                  >
                    Issue{" "}
                    <span aria-hidden="true" className="text-secondary">
                      *
                    </span>
                  </label>
                  <select
                    ref={issueRef}
                    id="contact-issue"
                    name="issueId"
                    required
                    value={issueId}
                    aria-invalid={issueError ? "true" : "false"}
                    aria-describedby={
                      issueError
                        ? "contact-issue-error"
                        : selectedIssue
                          ? "contact-issue-help"
                          : undefined
                    }
                    onChange={(event) => {
                      const nextVal = event.target.value;
                      setIssueId(nextVal);
                      if (issueError) {
                        setIssueError(validateIssue(nextVal));
                      }
                    }}
                    onBlur={() => {
                      if (issueId !== "") {
                        setIssueError(validateIssue(issueId));
                      }
                    }}
                    className={`w-full rounded-xl border bg-background-alt px-3 py-2.5 text-sm text-foreground transition-colors focus:border-primary ${
                      issueError ? "border-secondary" : "border-foreground/15"
                    }`}
                  >
                    <option value="" disabled>
                      Select an issue...
                    </option>
                    {CONTACT_ISSUES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                  {issueError ? (
                    <p
                      id="contact-issue-error"
                      className="text-xs text-secondary-pale"
                    >
                      {issueError}
                    </p>
                  ) : selectedIssue ? (
                    <p id="contact-issue-help" className="text-xs text-muted">
                      {selectedIssue.description}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="contact-message"
                      className="block text-xs font-semibold tracking-wider text-muted-soft uppercase"
                    >
                      Message{" "}
                      <span aria-hidden="true" className="text-secondary">
                        *
                      </span>
                    </label>
                    <span className="font-mono text-[11px] text-muted">
                      {message.length} / {MAX_MESSAGE_LENGTH}
                    </span>
                  </div>
                  <textarea
                    ref={messageRef}
                    id="contact-message"
                    name="message"
                    rows={5}
                    required
                    minLength={MIN_MESSAGE_LENGTH}
                    maxLength={MAX_MESSAGE_LENGTH}
                    value={message}
                    aria-invalid={messageError ? "true" : "false"}
                    aria-describedby={
                      messageError
                        ? "contact-message-error"
                        : "contact-message-help"
                    }
                    placeholder="Describe your issue (template name, payment ref, or time of issue)..."
                    onChange={(event) => {
                      const nextVal = event.target.value;
                      setMessage(nextVal);
                      if (messageError && validateMessage(nextVal) === null) {
                        setMessageError(null);
                      }
                    }}
                    onBlur={() => {
                      if (message.length > 0) {
                        setMessageError(validateMessage(message));
                      }
                    }}
                    className={`w-full resize-y rounded-xl border bg-background-alt px-3 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-subtle transition-colors focus:border-primary ${
                      messageError ? "border-secondary" : "border-foreground/15"
                    }`}
                  />
                  {messageError ? (
                    <p
                      id="contact-message-error"
                      className="text-xs text-secondary-pale"
                    >
                      {messageError}
                    </p>
                  ) : (
                    <p id="contact-message-help" className="text-xs text-muted">
                      Min {MIN_MESSAGE_LENGTH} characters.
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={submitting}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{submitting ? "Sending..." : "Send Message"}</span>
                </Button>

                <p className="text-center text-[11px] text-muted">
                  Direct email:{" "}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="text-primary-light underline decoration-primary-soft/40 underline-offset-2 hover:text-primary-pale"
                  >
                    {supportEmail}
                  </a>
                </p>
              </form>
            )}
          </Card>
        </aside>
      </div>
    </section>
  );
}
