"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Bug,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  Inbox,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Undo2,
  UserCheck,
} from "lucide-react";
import type {
  AdminCreditReason,
  AdminCustomerDetail,
  AdminJobView,
  AdminUserSummary,
} from "@retro-studio/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
  ServerPaginationControls,
} from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";
import { JobDebugModal } from "@/components/admin/JobDebugModal";
import { SupportTicketsPanel } from "@/components/admin/SupportTicketsPanel";
import { formatJobDate } from "@/lib/jobs";
import type { CursorPaginationMeta } from "@/lib/serverPagination";

const USERS_PAGE_SIZE = 10;

type SupportView = "tickets" | "lookup";
type DrawerTab = "jobs" | "transactions" | "audit";

const CREDIT_REASONS: Array<{ value: AdminCreditReason; label: string }> = [
  { value: "failed_job_comp", label: "Failed Job Compensation" },
  { value: "payment_sync", label: "Payment Sync / Delay" },
  { value: "dispute_refund", label: "Dispute / Refund" },
  { value: "promo_bonus", label: "Promo / Creator Bonus" },
  { value: "manual_correction", label: "Manual Correction" },
];

function SupportLookupContent() {
  const searchParams = useSearchParams();
  const initialQuery = (searchParams.get("q") ?? "").trim();
  const { admin, adminFetch } = useAdmin();

  const [view, setView] = useState<SupportView>(
    initialQuery ? "lookup" : "tickets"
  );
  const [openTicketCount, setOpenTicketCount] = useState<number | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [usersCursorStack, setUsersCursorStack] = useState<Array<string | null>>([
    null,
  ]);
  const [usersPageIndex, setUsersPageIndex] = useState(0);
  const [usersPagination, setUsersPagination] = useState<CursorPaginationMeta>({
    pageSize: USERS_PAGE_SIZE,
    hasMore: false,
    nextCursor: null,
  });
  const [searching, setSearching] = useState(true);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminCustomerDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeTab, setActiveTab] = useState<DrawerTab>("jobs");
  const [revealedRawJobs, setRevealedRawJobs] = useState<Record<string, boolean>>({});

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Adjust Credits Dialog
  const [creditsDialogOpen, setCreditsDialogOpen] = useState(false);
  const [creditDelta, setCreditDelta] = useState("10");
  const [creditReason, setCreditReason] =
    useState<AdminCreditReason>("failed_job_comp");
  const [creditNote, setCreditNote] = useState("");
  const [adjustingCredits, setAdjustingCredits] = useState(false);

  // Job Action Dialog
  const [jobAction, setJobAction] = useState<{
    type: "refund" | "retry";
    job: AdminJobView;
  } | null>(null);
  const [jobActionReason, setJobActionReason] = useState("");
  const [submittingJobAction, setSubmittingJobAction] = useState(false);
  const [reverifyingTxId, setReverifyingTxId] = useState<string | null>(null);
  const [debugJobId, setDebugJobId] = useState<string | null>(null);

  const loadCustomerDetail = useCallback(
    async (uid: string) => {
      setSelectedUid(uid);
      setLoadingDetail(true);
      setError(null);
      try {
        const res = await adminFetch<AdminCustomerDetail>(
          `/api/admin/users/${encodeURIComponent(uid)}`
        );
        setDetail(res);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load customer profile."
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [adminFetch]
  );

  const runSearch = useCallback(
    async (
      searchText: string,
      autoSelectSingle = false,
      cursor: string | null = null
    ) => {
      setSearching(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set("limit", String(USERS_PAGE_SIZE));
        if (searchText.trim()) {
          params.set("q", searchText.trim());
        } else if (cursor) {
          params.set("cursor", cursor);
        }
        const res = await adminFetch<{
          users: AdminUserSummary[];
          pagination?: CursorPaginationMeta;
        }>(`/api/admin/users?${params.toString()}`);
        setUsers(res.users);
        setUsersPagination(
          res.pagination ?? {
            pageSize: USERS_PAGE_SIZE,
            hasMore: false,
            nextCursor: null,
            totalCount: res.users.length,
          }
        );
        if (!cursor) {
          setUsersCursorStack([null]);
          setUsersPageIndex(0);
        }
        if (autoSelectSingle && res.users.length === 1) {
          await loadCustomerDetail(res.users[0].uid);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to search customers."
        );
      } finally {
        setSearching(false);
      }
    },
    [adminFetch, loadCustomerDetail]
  );

  const handleUsersNext = () => {
    if (!usersPagination.hasMore || !usersPagination.nextCursor || searching) {
      return;
    }
    const nextCursor = usersPagination.nextCursor;
    const nextIdx = usersPageIndex + 1;
    setUsersCursorStack((prev) => {
      const copy = prev.slice(0, nextIdx);
      copy.push(nextCursor);
      return copy;
    });
    setUsersPageIndex(nextIdx);
    void runSearch(query, false, nextCursor);
  };

  const handleUsersPrev = () => {
    if (usersPageIndex <= 0 || searching) return;
    const prevIdx = Math.max(0, usersPageIndex - 1);
    const prevCursor = usersCursorStack[prevIdx] ?? null;
    setUsersPageIndex(prevIdx);
    void runSearch(query, false, prevCursor);
  };

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const params = new URLSearchParams();
        params.set("limit", String(USERS_PAGE_SIZE));
        if (initialQuery.trim()) {
          params.set("q", initialQuery.trim());
        }
        const res = await adminFetch<{
          users: AdminUserSummary[];
          pagination?: CursorPaginationMeta;
        }>(`/api/admin/users?${params.toString()}`);
        if (cancelled) return;
        setUsers(res.users);
        setUsersPagination(
          res.pagination ?? {
            pageSize: USERS_PAGE_SIZE,
            hasMore: false,
            nextCursor: null,
            totalCount: res.users.length,
          }
        );
        setError(null);
        if (initialQuery && res.users.length === 1) {
          const detailRes = await adminFetch<AdminCustomerDetail>(
            `/api/admin/users/${encodeURIComponent(res.users[0].uid)}`
          );
          if (cancelled) return;
          setSelectedUid(res.users[0].uid);
          setDetail(detailRes);
        }
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to search customers."
        );
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [initialQuery, adminFetch]);

  const handleAdjustCredits = async () => {
    if (!detail) return;
    const delta = Number.parseInt(creditDelta, 10);
    if (!Number.isFinite(delta) || delta === 0 || creditNote.trim().length < 3) {
      return;
    }

    setAdjustingCredits(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminFetch<{
        beforeCredits: number;
        afterCredits: number;
        delta: number;
      }>(`/api/admin/users/${encodeURIComponent(detail.user.uid)}/credits`, {
        method: "POST",
        body: JSON.stringify({
          delta,
          reason: creditReason,
          note: creditNote.trim(),
        }),
      });
      setCreditsDialogOpen(false);
      setCreditNote("");
      setNotice(
        `Credits updated: ${res.beforeCredits} -> ${res.afterCredits} (${res.delta > 0 ? `+${res.delta}` : res.delta}).`
      );
      await loadCustomerDetail(detail.user.uid);
      await runSearch(query, false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to adjust credits."
      );
    } finally {
      setAdjustingCredits(false);
    }
  };

  const handleConfirmJobAction = async () => {
    if (!jobAction || !detail) return;
    setSubmittingJobAction(true);
    setError(null);
    setNotice(null);
    try {
      if (jobAction.type === "refund") {
        const res = await adminFetch<{
          refunded: boolean;
          alreadyRefunded: boolean;
          creditsRefunded: number;
        }>(`/api/admin/jobs/${jobAction.job.id}/refund`, {
          method: "POST",
          body: JSON.stringify({
            reason:
              jobActionReason.trim() || "Manual refund from support lookup",
          }),
        });
        setNotice(
          res.alreadyRefunded
            ? `Job ${jobAction.job.id} was already refunded.`
            : `Refunded ${res.creditsRefunded} credits for job ${jobAction.job.id}.`
        );
      } else {
        await adminFetch(`/api/admin/jobs/${jobAction.job.id}/retry`, {
          method: "POST",
          body: JSON.stringify({
            reason: jobActionReason.trim() || "Manual retry from support lookup",
          }),
        });
        setNotice(`Job ${jobAction.job.id} re-queued with media worker.`);
      }
      setJobAction(null);
      setJobActionReason("");
      await loadCustomerDetail(detail.user.uid);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to execute job action."
      );
    } finally {
      setSubmittingJobAction(false);
    }
  };

  const handleReverifyTransaction = async (txId: string) => {
    if (!detail) return;
    setReverifyingTxId(txId);
    setError(null);
    setNotice(null);
    try {
      const res = await adminFetch<{
        status?: string;
        granted?: boolean;
        credits?: number;
        message?: string;
      }>(`/api/admin/transactions/${encodeURIComponent(txId)}/reverify`, {
        method: "POST",
        body: JSON.stringify({
          reason: "Support lookup payment re-verification",
        }),
      });
      setNotice(
        res.granted
          ? `Transaction verified (${res.status}): granted ${res.credits ?? 0} credits.`
          : res.message || `Transaction status: ${res.status ?? "checked"}.`
      );
      await loadCustomerDetail(detail.user.uid);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to re-verify transaction."
      );
    } finally {
      setReverifyingTxId(null);
    }
  };

  const supportCap = admin?.permissions.maxSupportCreditDelta;

  const handleInspectTicketCustomer = useCallback(
    (uid: string, email: string) => {
      setView("lookup");
      setQuery(email);
      void runSearch(email, false);
      void loadCustomerDetail(uid);
    },
    [runSearch, loadCustomerDetail]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap md:flex-nowrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl tracking-wider uppercase">
            {view === "tickets" ? "Support Tickets" : "Customer Support Lookup"}
          </h2>
          <p className="text-xs text-muted">
            {view === "tickets"
              ? "Review incoming user support requests, post replies visible on their Support page, and jump to their account."
              : "Search by email, Firebase UID, Job ID, or Polar/Paystack reference to inspect runs, payments, and issue refunds."}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl border border-foreground/10 bg-surface p-1">
          <button
            type="button"
            onClick={() => setView("tickets")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold tracking-wider uppercase transition whitespace-nowrap ${
              view === "tickets"
                ? "border border-primary-soft/35 bg-primary/15 text-primary-light"
                : "text-muted-soft hover:text-foreground"
            }`}
          >
            <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tickets</span>
            {openTicketCount !== null && openTicketCount > 0 ? (
              <span className="rounded-full bg-primary/20 px-1.5 py-0.5 font-mono text-[10px] text-primary-light">
                {openTicketCount}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => setView("lookup")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold tracking-wider uppercase transition whitespace-nowrap ${
              view === "lookup"
                ? "border border-primary-soft/35 bg-primary/15 text-primary-light"
                : "text-muted-soft hover:text-foreground"
            }`}
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Customer Lookup</span>
          </button>
        </div>
      </div>

      {view === "tickets" ? (
        <SupportTicketsPanel
          onInspectCustomer={handleInspectTicketCustomer}
          onOpenCountChange={setOpenTicketCount}
        />
      ) : (
        <>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(query, true);
        }}
        className="flex flex-wrap gap-2"
      >
        <div className="relative min-w-[240px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Paste email, UID, job ID, or payment reference..."
            aria-label="Search customers"
            className="h-11 w-full rounded-xl border border-foreground/15 bg-surface pr-4 pl-10 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
          />
        </div>
        <Button type="submit" variant="primary" size="md" disabled={searching}>
          {searching ? "Searching..." : "Search"}
        </Button>
        {query ? (
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => {
              setQuery("");
              void runSearch("", false);
            }}
          >
            Clear
          </Button>
        ) : null}
      </form>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card variant="panel" padding="sm" className="h-fit space-y-2">
          <div className="flex items-center justify-between px-2 pt-1">
            <span className="font-mono text-[11px] font-bold tracking-wider text-muted uppercase">
              {query.trim() ? "Search Matches" : "Recent Customers"} (
              {usersPagination.totalCount ?? users.length})
            </span>
            {searching ? (
              <Loader2
                className="h-3.5 w-3.5 animate-spin text-primary"
                aria-hidden="true"
              />
            ) : null}
          </div>

          {users.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-muted">
              {searching ? "Loading..." : "No matching customer records."}
            </p>
          ) : (
            <>
              <div className="space-y-1.5 pr-1">
                {users.map((u) => {
                const selected = selectedUid === u.uid;
                return (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => void loadCustomerDetail(u.uid)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      selected
                        ? "border-primary-soft/50 bg-primary/12"
                        : "border-foreground/10 bg-background/60 hover:border-foreground/25 hover:bg-background"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {u.email || u.uid}
                      </span>
                      <Badge variant="primary-outline" size="xs">
                        {u.credits} CR
                      </Badge>
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-muted">
                      {u.uid}
                    </div>
                    {u.matchContext ? (
                      <div className="mt-1.5">
                        <Badge variant="neutral" size="xs">
                          {u.matchContext}
                        </Badge>
                      </div>
                    ) : null}
                  </button>
                );
              })}
              </div>
              <ServerPaginationControls
                page={usersPageIndex + 1}
                pageSize={usersPagination.pageSize}
                itemCount={users.length}
                hasMore={usersPagination.hasMore}
                totalCount={usersPagination.totalCount}
                loading={searching}
                onPrev={handleUsersPrev}
                onNext={handleUsersNext}
                itemLabel="customers"
                className="px-1 pt-2"
              />
            </>
          )}
        </Card>

        <div className="min-w-0">
          {loadingDetail ? (
            <Card variant="panel" className="flex items-center gap-3 py-12">
              <Loader2
                className="h-5 w-5 animate-spin text-primary"
                aria-hidden="true"
              />
              <span className="font-mono text-xs text-muted uppercase">
                Loading customer dossier...
              </span>
            </Card>
          ) : !detail ? (
            <Card variant="panel" className="py-12 text-center">
              <UserCheck
                className="mx-auto mb-3 h-8 w-8 text-muted"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-foreground">
                Select a customer to inspect runs, payments, and credits
              </p>
              <p className="mt-1 text-xs text-muted">
                You can also paste a Job ID or Paystack/Polar reference into the
                search bar above.
              </p>
            </Card>
          ) : (
            <Card variant="panel" padding="lg" className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-foreground/10 pb-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-lg font-bold text-foreground">
                      {detail.user.email || detail.user.uid}
                    </h3>
                    {detail.user.emailVerified ? (
                      <Badge variant="success" size="xs">
                        Verified
                      </Badge>
                    ) : (
                      <Badge variant="neutral" size="xs">
                        Unverified
                      </Badge>
                    )}
                    {detail.user.adminRole ? (
                      <Badge variant="primary-outline" size="xs">
                        {detail.user.adminRole}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="font-mono text-xs text-muted break-all">
                    UID: {detail.user.uid}
                  </div>
                  <div className="font-mono text-[11px] text-muted">
                    Joined:{" "}
                    {detail.user.createdAt
                      ? formatJobDate(detail.user.createdAt)
                      : "Unknown"}{" "}
                    &bull; Last sign-in:{" "}
                    {detail.user.lastSignInTime
                      ? formatJobDate(detail.user.lastSignInTime)
                      : "Unknown"}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="rounded-xl border border-primary-soft/35 bg-primary/10 px-3.5 py-2 text-right">
                    <div className="font-mono text-[10px] text-muted uppercase">
                      Balance
                    </div>
                    <div className="font-mono text-base font-bold text-primary-light">
                      {detail.user.credits} CR
                    </div>
                  </div>
                  {admin?.permissions.canAdjustCredits ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setCreditDelta("10");
                        setCreditNote("");
                        setCreditsDialogOpen(true);
                      }}
                    >
                      <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Adjust Credits</span>
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="icon"
                    aria-label="Refresh customer"
                    onClick={() => void loadCustomerDetail(detail.user.uid)}
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: "jobs", label: `Job Runs (${detail.jobs.length})` },
                    {
                      id: "transactions",
                      label: `Transactions (${detail.transactions.length})`,
                    },
                    {
                      id: "audit",
                      label: `Audit (${detail.auditLogs.length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold tracking-wider uppercase transition ${
                      activeTab === tab.id
                        ? "border-primary-soft/45 bg-primary/15 text-primary-light"
                        : "border-foreground/10 bg-background/60 text-muted-soft hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {activeTab === "jobs" ? (
                detail.jobs.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted">
                    This customer has not launched any generation jobs yet.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {detail.jobs.map((job) => {
                      const revealed = Boolean(revealedRawJobs[job.id]);
                      return (
                        <div
                          key={job.id}
                          className="space-y-3 rounded-xl border border-foreground/10 bg-background/70 p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-bold text-foreground">
                                  {job.id}
                                </span>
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
                                {job.isStuck ? (
                                  <Badge variant="secondary" size="xs">
                                    STUCK
                                  </Badge>
                                ) : null}
                                {job.refunded ? (
                                  <Badge variant="neutral" size="xs">
                                    REFUNDED
                                  </Badge>
                                ) : null}
                              </div>
                              <div className="font-mono text-[11px] text-muted">
                                {job.templateId} &bull; {job.outputType} &bull;{" "}
                                {job.targetAspectRatio ?? "default"} &bull;{" "}
                                {job.placementAction ?? "replace"} &bull; slot:{" "}
                                {job.requestedSlot ?? "auto"}
                                {job.resolvedSlot
                                  ? ` -> ${job.resolvedSlot}`
                                  : ""}{" "}
                                &bull; {job.creditsCharged} CR &bull;{" "}
                                {formatJobDate(job.createdAt)}
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => setDebugJobId(job.id)}
                              >
                                <Bug
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                <span>Debug</span>
                              </Button>
                              {!job.refunded && job.creditsCharged > 0 ? (
                                <Button
                                  variant="accent-outline"
                                  size="xs"
                                  onClick={() => {
                                    setJobActionReason("");
                                    setJobAction({ type: "refund", job });
                                  }}
                                >
                                  <Undo2
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  <span>Refund</span>
                                </Button>
                              ) : null}
                              {job.status === "failed" ? (
                                <Button
                                  variant="surface"
                                  size="xs"
                                  onClick={() => {
                                    setJobActionReason("");
                                    setJobAction({ type: "retry", job });
                                  }}
                                >
                                  <RotateCcw
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  <span>Retry</span>
                                </Button>
                              ) : null}
                            </div>
                          </div>

                          {job.errorMessage ? (
                            <Alert variant="error" className="py-2 text-xs">
                              {job.errorMessage}
                            </Alert>
                          ) : null}

                          <div className="flex flex-wrap items-start gap-4">
                            {job.rawSelfieAvailable && job.rawImageUrl ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono text-[10px] text-muted uppercase">
                                    Raw Input (24h TTL)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRevealedRawJobs((prev) => ({
                                        ...prev,
                                        [job.id]: !prev[job.id],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1 font-mono text-[10px] text-primary-light hover:underline"
                                  >
                                    {revealed ? (
                                      <>
                                        <EyeOff
                                          className="h-3 w-3"
                                          aria-hidden="true"
                                        />
                                        <span>Hide</span>
                                      </>
                                    ) : (
                                      <>
                                        <Eye
                                          className="h-3 w-3"
                                          aria-hidden="true"
                                        />
                                        <span>Reveal</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                                <div className="flex gap-2">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={job.rawImageUrl}
                                    alt="Customer raw upload 1"
                                    className={`h-20 w-20 rounded-lg border border-foreground/10 object-cover transition ${
                                      revealed ? "" : "blur-xl"
                                    }`}
                                  />
                                  {job.rawSelfie2Available &&
                                  job.rawSelfieUrl2 ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={job.rawSelfieUrl2}
                                      alt="Customer raw upload 2"
                                      className={`h-20 w-20 rounded-lg border border-foreground/10 object-cover transition ${
                                        revealed ? "" : "blur-xl"
                                      }`}
                                    />
                                  ) : null}
                                </div>
                              </div>
                            ) : null}

                            {job.outputUrls.length > 0 ? (
                              <div className="space-y-1.5">
                                <span className="block font-mono text-[10px] text-muted uppercase">
                                  Outputs ({job.outputUrls.length})
                                </span>
                                <div className="flex flex-wrap gap-2">
                                  {job.outputUrls.map((url, idx) =>
                                    job.outputType === "selfie_pack" ? (
                                      <a
                                        key={url}
                                        href={url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="block overflow-hidden rounded-lg border border-foreground/10 hover:border-primary-soft/50"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={url}
                                          alt={`Output ${idx + 1}`}
                                          className="h-20 w-16 object-cover"
                                        />
                                      </a>
                                    ) : (
                                      <a
                                        key={url}
                                        href={url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex h-20 items-center gap-2 rounded-lg border border-foreground/10 bg-surface px-3 text-xs text-primary-light hover:border-primary-soft/50"
                                      >
                                        {job.thumbnailUrl ? (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img
                                            src={job.thumbnailUrl}
                                            alt="Video poster"
                                            className="h-14 w-10 rounded object-cover"
                                          />
                                        ) : null}
                                        <span className="font-mono text-[11px] uppercase">
                                          Open MP4
                                        </span>
                                      </a>
                                    )
                                  )}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : null}

              {activeTab === "transactions" ? (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Customer transactions table"
                  className="admin-table-wrapper"
                >
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Reference</th>
                        <th scope="col">Provider</th>
                        <th scope="col">Pack / Credits</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Status</th>
                        <th scope="col">Created</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.transactions.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-8 text-center text-muted"
                          >
                            No payment transactions recorded.
                          </td>
                        </tr>
                      ) : (
                        detail.transactions.map((tx) => (
                          <tr key={tx.id}>
                            <td>
                              <div className="font-mono text-xs text-foreground">
                                {tx.transactionId}
                              </div>
                              {tx.statusReason ? (
                                <div className="mt-0.5 text-[11px] text-muted">
                                  {tx.statusReason}
                                </div>
                              ) : null}
                            </td>
                            <td className="font-mono text-xs uppercase">
                              {tx.provider}
                            </td>
                            <td className="font-mono text-xs">
                              {tx.packId ?? "custom"} ({tx.credits} CR)
                            </td>
                            <td className="font-mono text-xs">
                              {tx.currency === "NGN" ? "₦" : "$"}
                              {tx.amount} {tx.currency}
                            </td>
                            <td>
                              <Badge
                                variant={
                                  tx.status === "completed"
                                    ? "success"
                                    : tx.status === "pending"
                                      ? "primary-outline"
                                      : "secondary-outline"
                                }
                                size="xs"
                              >
                                {tx.status}
                              </Badge>
                            </td>
                            <td className="font-mono text-xs text-muted whitespace-nowrap">
                              {formatJobDate(tx.createdAt)}
                            </td>
                            <td>
                              {tx.status !== "completed" ? (
                                <Button
                                  variant="accent-outline"
                                  size="xs"
                                  disabled={reverifyingTxId === tx.id}
                                  onClick={() =>
                                    void handleReverifyTransaction(tx.id)
                                  }
                                >
                                  <CheckCircle2
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {reverifyingTxId === tx.id
                                      ? "Checking..."
                                      : "Re-verify"}
                                  </span>
                                </Button>
                              ) : (
                                <span className="font-mono text-[11px] text-muted">
                                  Settled
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {activeTab === "audit" ? (
                <div className="space-y-2">
                  {detail.auditLogs.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted">
                      No admin actions recorded for this customer yet.
                    </p>
                  ) : (
                    detail.auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-xl border border-foreground/10 bg-background/70 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="primary-outline" size="xs">
                              {log.action}
                            </Badge>
                            <span className="font-mono text-foreground">
                              {log.actorEmail}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-muted">
                            {formatJobDate(log.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1.5 text-muted-soft">{log.reason}</p>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </Card>
          )}
        </div>
      </div>

      <AdminDialog
        open={creditsDialogOpen}
        onClose={() => setCreditsDialogOpen(false)}
        title="Adjust Customer Credits"
        subtitle={
          detail
            ? `${detail.user.email || detail.user.uid} (Current: ${detail.user.credits} CR)`
            : undefined
        }
      >
        <div className="space-y-4">
          {supportCap !== null && supportCap !== undefined ? (
            <Alert variant="warning">
              Support role is capped at +/-{supportCap} credits per adjustment.
            </Alert>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="credit-delta-input"
                className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
              >
                Credit Delta (+/-)
              </label>
              <input
                id="credit-delta-input"
                type="number"
                autoFocus
                value={creditDelta}
                onChange={(e) => setCreditDelta(e.target.value)}
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 font-mono text-sm text-foreground focus:border-primary-soft focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="credit-reason-select"
                className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
              >
                Reason Code
              </label>
              <select
                id="credit-reason-select"
                value={creditReason}
                onChange={(e) =>
                  setCreditReason(e.target.value as AdminCreditReason)
                }
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground focus:border-primary-soft focus:outline-none"
              >
                {CREDIT_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="credit-note-input"
              className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
            >
              Audit Note (Required)
            </label>
            <input
              id="credit-note-input"
              type="text"
              value={creditNote}
              onChange={(e) => setCreditNote(e.target.value)}
              placeholder="e.g., Customer ticket #412 - Kling clip stalled"
              className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCreditsDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={adjustingCredits || creditNote.trim().length < 3}
              onClick={() => void handleAdjustCredits()}
            >
              {adjustingCredits ? "Applying..." : "Apply & Audit"}
            </Button>
          </div>
        </div>
      </AdminDialog>

      <AdminDialog
        open={Boolean(jobAction)}
        onClose={() => setJobAction(null)}
        title={
          jobAction?.type === "refund"
            ? "Confirm Job Refund"
            : "Confirm Job Retry"
        }
        subtitle={jobAction ? `Job ID: ${jobAction.job.id}` : undefined}
      >
        {jobAction ? (
          <div className="space-y-4">
            <p className="text-xs text-muted-soft">
              {jobAction.type === "refund"
                ? `Atomically refund ${jobAction.job.creditsCharged} credits and mark this job refunded.`
                : "Verify the 24h raw upload is still in R2 and re-dispatch this job to the Worker."}
            </p>
            <div className="space-y-1.5">
              <label
                htmlFor="support-job-reason"
                className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
              >
                Reason (Optional)
              </label>
              <input
                id="support-job-reason"
                type="text"
                autoFocus
                value={jobActionReason}
                onChange={(e) => setJobActionReason(e.target.value)}
                placeholder="e.g., Customer reported face mismatch"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setJobAction(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={submittingJobAction}
                onClick={() => void handleConfirmJobAction()}
              >
                {submittingJobAction
                  ? "Working..."
                  : jobAction.type === "refund"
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
        </>
      )}
    </div>
  );
}

export default function AdminSupportPage() {
  return (
    <Suspense
      fallback={
        <Card variant="panel" className="flex items-center gap-3 py-12">
          <Loader2
            className="h-5 w-5 animate-spin text-primary"
            aria-hidden="true"
          />
          <span className="font-mono text-xs text-muted uppercase">
            Loading Support Console...
          </span>
        </Card>
      }
    >
      <SupportLookupContent />
    </Suspense>
  );
}
