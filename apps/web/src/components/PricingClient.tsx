"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Globe,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  CREDIT_PACKS,
  GENERATION_COSTS,
  formatPackPrice,
  getCreditPackById,
  type CreditPack,
  type CreditTransaction,
  type CurrencyCode,
  type PaymentProvider,
} from "@retro-studio/shared";
import { useAuth } from "@/components/AuthProvider";
import { getClientCouplesExtraCredits } from "@/lib/couplesPricing";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CreditPackCard,
  MissionCostCarousel,
  ServerPaginationControls,
  type MissionCostRow,
} from "@/components/ui";
import type { CursorPaginationMeta } from "@/lib/serverPagination";

const TX_PAGE_SIZE = 8;

interface PricingClientProps {
  initialCurrency: CurrencyCode;
  detectedCountry: string | null;
  couplesExtraCredits?: number;
}

const COST_ROWS: MissionCostRow[] = [
  {
    option: GENERATION_COSTS.selfie_pack,
    delivery: "3 PNG photos",
  },
  {
    option: GENERATION_COSTS.video_5s,
    delivery: "5 second 1080p video",
  },
  {
    option: GENERATION_COSTS.video_10s,
    delivery: "10 second 1080p video",
  },
  {
    option: GENERATION_COSTS.video_30s,
    delivery: "30 second 1080p video with sound",
  },
];

interface CheckoutReturnBannerProps {
  onVerified: () => void;
}

function CheckoutReturnBanner({ onVerified }: CheckoutReturnBannerProps) {
  const searchParams = useSearchParams();
  const { user, getIdToken } = useAuth();
  const checkoutStatus = searchParams.get("checkout");
  const provider = searchParams.get("provider") as PaymentProvider | null;
  const packId = searchParams.get("pack");
  const reference =
    searchParams.get("reference") ?? searchParams.get("trxref");
  const checkoutId = searchParams.get("checkout_id");

  const [verifyState, setVerifyState] = useState<
    "idle" | "verifying" | "completed" | "pending" | "failed"
  >("idle");
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const attemptedRef = useRef<string | null>(null);

  useEffect(() => {
    if (checkoutStatus !== "success" || !user) {
      return;
    }

    const lookupId = provider === "paystack" ? reference : checkoutId;
    if (!provider || !lookupId) {
      return;
    }

    const attemptKey = `${provider}:${lookupId}`;
    if (attemptedRef.current === attemptKey) {
      return;
    }
    attemptedRef.current = attemptKey;

    let cancelled = false;

    async function verifyReturn() {
      setVerifyState("verifying");
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;

        const res = await fetch("/api/checkout/verify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            provider,
            reference: provider === "paystack" ? lookupId : undefined,
            checkoutId: provider === "polar" ? lookupId : undefined,
          }),
        });

        const data = (await res.json()) as {
          status?: string;
          credits?: number;
          message?: string;
          error?: string;
        };

        if (cancelled) return;

        if (res.ok && data.status === "completed") {
          setVerifyState("completed");
          setVerifyMessage(
            `Payment confirmed for ${data.credits ?? ""} credits`.trim()
          );
          onVerified();
        } else if (data.status === "failed" || data.status === "expired") {
          setVerifyState("failed");
          setVerifyMessage(
            data.message || data.error || "Payment could not be confirmed."
          );
          onVerified();
        } else {
          setVerifyState("pending");
          setVerifyMessage(
            data.message ||
              "Your payment is still being confirmed. You can check again in your purchases below."
          );
          onVerified();
        }
      } catch {
        if (!cancelled) {
          setVerifyState("pending");
          setVerifyMessage(
            "We could not check your payment just now. Use Check status in your purchases below."
          );
        }
      }
    }

    void verifyReturn();
    return () => {
      cancelled = true;
    };
  }, [checkoutStatus, provider, reference, checkoutId, user, getIdToken, onVerified]);

  if (checkoutStatus !== "success") {
    return null;
  }

  const providerLabel = provider === "paystack" ? "Paystack" : "Polar.sh";
  const matchedPack = CREDIT_PACKS.find((p) => p.id === packId);

  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-8 flex flex-col justify-between gap-4 rounded-2xl border border-success-soft/40 bg-success/10 p-5 sm:flex-row sm:items-center"
    >
      <div className="flex items-start gap-3">
        {verifyState === "verifying" ? (
          <Loader2
            className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-primary-light"
            aria-hidden="true"
          />
        ) : (
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-success-light"
            aria-hidden="true"
          />
        )}
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">
            {verifyState === "verifying"
              ? `Confirming ${providerLabel} payment...`
              : `Back from ${providerLabel}`}
            {matchedPack ? `: ${matchedPack.name}` : ""}
          </p>
          <p className="text-xs leading-relaxed text-success-pale/90">
            {verifyMessage ??
              "Your credits will show up as soon as your payment is confirmed."}
          </p>
        </div>
      </div>
      <ButtonLink
        href="/studio"
        variant="success"
        size="md"
        className="shrink-0 px-4 font-mono"
      >
        Open the Studio
      </ButtonLink>
    </div>
  );
}

function formatRemainingWindow(expiresAt?: string | null): string | null {
  if (!expiresAt) return null;
  const remainingMs = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return "Window expired";
  }
  const hours = Math.floor(remainingMs / (1000 * 60 * 60));
  const mins = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
  if (hours >= 1) {
    return `${hours}h ${mins}m left to confirm`;
  }
  return `${Math.max(1, mins)}m left to confirm`;
}

export function PricingClient({
  initialCurrency,
  detectedCountry,
  couplesExtraCredits,
}: PricingClientProps) {
  const extraCouplesCredits = getClientCouplesExtraCredits(couplesExtraCredits);
  const router = useRouter();
  const { user, profile, loading: authLoading, getIdToken } = useAuth();

  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [activePackId, setActivePackId] = useState<CreditPack["id"] | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<CreditTransaction[]>([]);
  const [txCursorStack, setTxCursorStack] = useState<Array<string | null>>([null]);
  const [txPageIndex, setTxPageIndex] = useState(0);
  const [txPagination, setTxPagination] = useState<CursorPaginationMeta>({
    pageSize: TX_PAGE_SIZE,
    hasMore: false,
    nextCursor: null,
  });
  const [txLoading, setTxLoading] = useState(false);
  const [confirmingTxId, setConfirmingTxId] = useState<string | null>(null);
  const [txFeedback, setTxFeedback] = useState<string | null>(null);

  const isNgn = currency === "NGN";
  const gatewayName = isNgn ? "Paystack (NGN)" : "Polar.sh (USD)";

  const fetchTransactions = useCallback(
    async (cursor: string | null = null) => {
      if (!user) {
        setTransactions([]);
        return;
      }
      setTxLoading(true);
      try {
        const token = await getIdToken();
        if (!token) return;
        const params = new URLSearchParams();
        params.set("limit", String(TX_PAGE_SIZE));
        if (cursor) params.set("cursor", cursor);
        const res = await fetch(`/api/transactions?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          transactions?: CreditTransaction[];
          pagination?: CursorPaginationMeta;
        };
        const items = data.transactions ?? [];
        setTransactions(items);
        setTxPagination(
          data.pagination ?? {
            pageSize: TX_PAGE_SIZE,
            hasMore: false,
            nextCursor: null,
            totalCount: items.length,
          }
        );
        if (!cursor) {
          setTxCursorStack([null]);
          setTxPageIndex(0);
        }
      } catch {
        // Non-fatal
      } finally {
        setTxLoading(false);
      }
    },
    [user, getIdToken]
  );

  const handleTxNext = () => {
    if (!txPagination.hasMore || !txPagination.nextCursor || txLoading) return;
    const nextCursor = txPagination.nextCursor;
    const nextIdx = txPageIndex + 1;
    setTxCursorStack((prev) => {
      const copy = prev.slice(0, nextIdx);
      copy.push(nextCursor);
      return copy;
    });
    setTxPageIndex(nextIdx);
    void fetchTransactions(nextCursor);
  };

  const handleTxPrev = () => {
    if (txPageIndex <= 0 || txLoading) return;
    const prevIdx = Math.max(0, txPageIndex - 1);
    const prevCursor = txCursorStack[prevIdx] ?? null;
    setTxPageIndex(prevIdx);
    void fetchTransactions(prevCursor);
  };

  useEffect(() => {
    if (authLoading || !user) {
      return;
    }

    let cancelled = false;

    async function loadInitialTransactions() {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const res = await fetch(`/api/transactions?limit=${TX_PAGE_SIZE}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          transactions?: CreditTransaction[];
          pagination?: CursorPaginationMeta;
        };
        if (!cancelled) {
          const items = data.transactions ?? [];
          setTransactions(items);
          setTxPagination(
            data.pagination ?? {
              pageSize: TX_PAGE_SIZE,
              hasMore: false,
              nextCursor: null,
              totalCount: items.length,
            }
          );
        }
      } catch {
        // Non-fatal
      }
    }

    void loadInitialTransactions();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, getIdToken]);

  async function handleConfirmTransaction(tx: CreditTransaction) {
    setTxFeedback(null);
    setConfirmingTxId(tx.id);
    try {
      const token = await getIdToken();
      if (!token) {
        router.push("/login");
        return;
      }

      const res = await fetch("/api/checkout/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider: tx.provider,
          reference: tx.provider === "paystack" ? tx.transactionId : undefined,
          checkoutId: tx.provider === "polar" ? tx.checkoutId ?? tx.transactionId : undefined,
        }),
      });

      const data = (await res.json()) as {
        status?: string;
        credits?: number;
        message?: string;
        error?: string;
      };

      if (res.ok && data.status === "completed") {
        setTxFeedback(
          `Payment confirmed. ${data.credits ?? tx.credits} credits added to your balance.`
        );
      } else {
        setTxFeedback(
          data.message || data.error || "Transaction is still pending confirmation."
        );
      }

      await fetchTransactions();
    } catch {
      setTxFeedback("Network error. Please try again.");
    } finally {
      setConfirmingTxId(null);
    }
  }

  async function handlePurchase(pack: CreditPack) {
    setErrorMsg(null);

    if (!user) {
      router.push("/login");
      return;
    }

    setActivePackId(pack.id);
    try {
      const token = await getIdToken();
      if (!token) {
        router.push("/login");
        return;
      }

      const endpoint = isNgn ? "/api/checkout/paystack" : "/api/checkout/polar";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ packId: pack.id }),
      });

      const payload = (await response.json()) as {
        url?: string;
        error?: string;
      };

      if (!response.ok || !payload.url) {
        setErrorMsg(
          payload.error ||
            "We could not start checkout. Please try again."
        );
        return;
      }

      window.location.assign(payload.url);
    } catch {
      setErrorMsg(
        "Network error. Please check your connection and try again."
      );
    } finally {
      setActivePackId(null);
    }
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl px-4 py-14 sm:px-6 lg:py-20">
      <Suspense fallback={null}>
        <CheckoutReturnBanner onVerified={() => void fetchTransactions()} />
      </Suspense>

      {/* Header & Currency Toggle */}
      <div className="mx-auto max-w-3xl text-center">
        <h1 className="font-display text-4xl tracking-wide text-foreground sm:text-6xl">
          SIMPLE CREDITS,{" "}
          <span className="text-brand-gradient">NO SUBSCRIPTIONS.</span>
        </h1>

        <p className="mt-4 text-sm leading-relaxed text-muted-soft sm:text-base">
          Buy credits once and use them on any Era V Farewell scene and
          future world. Credits never expire, and failed creations are
          refunded automatically.
        </p>

        {/* Currency Switcher */}
        <div className="mt-8 flex flex-col items-center gap-3">
          <div
            role="group"
            aria-label="Billing currency"
            className="inline-flex rounded-xl border border-foreground/15 bg-surface p-1"
          >
            <Button
              variant={currency === "USD" ? "primary" : "ghost"}
              size="md"
              aria-pressed={currency === "USD"}
              onClick={() => setCurrency("USD")}
              className={`rounded-lg px-4 py-2 font-mono shadow-none ${
                currency === "USD" ? "shadow-sm" : ""
              }`}
            >
              USD ($) Global
            </Button>
            <Button
              variant={currency === "NGN" ? "primary" : "ghost"}
              size="md"
              aria-pressed={currency === "NGN"}
              onClick={() => setCurrency("NGN")}
              className={`rounded-lg px-4 py-2 font-mono shadow-none ${
                currency === "NGN" ? "shadow-sm" : ""
              }`}
            >
              NGN (₦) Nigeria
            </Button>
          </div>

          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted">
            <Globe className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span className="text-trim\">
              PAY WITH <strong className="text-muted-soft">{gatewayName}</strong>
              {detectedCountry
                && ` (${detectedCountry})`}
            </span>
          </p>

          {!authLoading && user ? (
            <Badge
              variant="primary-outline"
              size="md"
              rounded="full"
              icon={
                <Coins className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              }
              className="font-semibold tracking-normal"
            >
              {profile?.email || user.email}, BALANCE:{" "}
              <strong>{profile?.credits ?? 0} CR</strong>
            </Badge>
          ) : null}
        </div>
      </div>

      {errorMsg ? (
        <Alert variant="error" className="mx-auto mt-8 max-w-2xl">
          {errorMsg}
        </Alert>
      ) : null}

      {/* Credit Pack Grid */}
      <section aria-labelledby="credit-packs-heading" className="mt-12">
        <h2 id="credit-packs-heading" className="visually-hidden">
          Credit packs
        </h2>

        <div className="grid gap-6 md:grid-cols-3">
          {CREDIT_PACKS.map((pack, idx) => {
            const isBusy = activePackId === pack.id;
            const disabled = activePackId !== null;
            const unitPrice = isNgn
              ? `₦${Math.round(pack.ngnPrice / pack.credits).toLocaleString("en-NG")}`
              : `$${(pack.usdPrice / pack.credits).toFixed(2)}`;

            const buttonLabel =
              !authLoading && !user
                ? `Log in to buy ${pack.name}`
                : `Buy ${pack.name}`;

            return (
              <motion.div
                key={pack.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: idx * 0.06 }}
                className="h-full"
              >
                <CreditPackCard
                  pack={pack}
                  priceDisplay={formatPackPrice(pack, currency)}
                  priceSubtext={`(${unitPrice} / CR)`}
                  action={
                    <Button
                      variant={pack.popular ? "primary" : "secondary"}
                      size="lg"
                      fullWidth
                      disabled={disabled}
                      onClick={() => void handlePurchase(pack)}
                    >
                      {isBusy ? (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <CreditCard className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {isBusy ? "Taking you to checkout..." : buttonLabel}
                      </span>
                    </Button>
                  }
                />
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Credit Cost Breakdown (Mobile Slide Carousel + Desktop Table) */}
      <section className="mt-16">
        <div className="mb-4">
          <h2
            id="credit-costs-heading"
            className="font-display text-3xl tracking-wide text-foreground"
          >
            WHAT THINGS COST
          </h2>
          <p className="mt-1 text-sm text-muted">
            Credits are taken when you start a creation
            and returned automatically if it fails.
          </p>
          {extraCouplesCredits > 0 ? (
            <p className="mt-2 inline-flex items-center rounded-lg border border-primary-soft/30 bg-primary/10 px-3 py-1 font-mono text-xs font-semibold text-primary-pale">
              Couples Mode (2 photos) adds +{extraCouplesCredits} CR to any
              format.
            </p>
          ) : null}
        </div>

        <MissionCostCarousel
          rows={COST_ROWS}
          labelledById="credit-costs-heading"
        />

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="credit-costs-caption"
          className="pricing-table-wrapper hidden rounded-2xl border border-foreground/10 bg-surface md:block"
        >
          <table className="pricing-table text-left text-sm">
            <caption id="credit-costs-caption" className="visually-hidden">
              Credit cost for each format
            </caption>
            <thead className="bg-surface-elevated font-mono text-xs font-semibold tracking-wider text-muted-soft uppercase">
              <tr>
                <th scope="col" className="border-b border-foreground/10 px-5 py-3.5">
                  Format
                </th>
                <th scope="col" className="border-b border-foreground/10 px-5 py-3.5">
                  Credits
                </th>
                <th scope="col" className="border-b border-foreground/10 px-5 py-3.5">
                  Delivery
                </th>
                <th scope="col" className="border-b border-foreground/10 px-5 py-3.5">
                  Details
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {COST_ROWS.map(({ option, delivery }) => (
                <tr key={option.type} className="hover:bg-foreground/[0.025]">
                  <th
                    scope="row"
                    className="bg-surface px-5 py-4 font-semibold whitespace-nowrap text-foreground"
                  >
                    <div className="inline-flex items-center gap-2">
                      <span>{option.label}</span>
                      {option.recommended ? (
                        <Badge variant="primary" size="xs">
                          Popular
                        </Badge>
                      ) : null}
                    </div>
                  </th>
                  <td className="px-5 py-4 font-mono font-bold whitespace-nowrap text-primary-light">
                    {option.credits} CR
                  </td>
                  <td className="px-5 py-4 font-mono text-xs whitespace-nowrap text-muted-soft">
                    {delivery}
                  </td>
                  <td className="px-5 py-4 text-muted">
                    {option.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pending & Recent Transactions */}
      {!authLoading && user ? (
        <section aria-labelledby="transactions-heading" className="mt-16">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                id="transactions-heading"
                className="font-display text-3xl tracking-wide text-foreground"
              >
                YOUR PURCHASES
              </h2>
              <p className="mt-1 text-sm text-muted">
                You can confirm a started checkout for up to 72 hours.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={txLoading}
              onClick={() => void fetchTransactions()}
              className="font-mono"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${txLoading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
          </div>

          {txFeedback ? (
            <Alert variant="warning" role="status" className="mb-4">
              {txFeedback}
            </Alert>
          ) : null}

          {txLoading && transactions.length === 0 ? (
            <Card variant="panel" padding="md" className="text-sm text-muted">
              Loading your purchases...
            </Card>
          ) : transactions.length === 0 ? (
            <Card variant="panel" padding="md" className="text-sm text-muted">
              No purchases yet.
            </Card>
          ) : (
            <div className="space-y-3">
              {transactions.map((tx) => {
                const pack = tx.packId ? getCreditPackById(tx.packId) : undefined;
                const isPending = tx.status === "pending";
                const isConfirming = confirmingTxId === tx.id;
                const remaining = isPending
                  ? formatRemainingWindow(tx.expiresAt)
                  : null;
                const amountDisplay =
                  tx.currency === "NGN"
                    ? `₦${Number(tx.amount).toLocaleString("en-NG")}`
                    : `$${Number(tx.amount).toFixed(2)}`;

                return (
                  <Card
                    key={tx.id}
                    variant="panel"
                    padding="md"
                    className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {pack ? pack.name : "Credit Pack"} ({tx.credits} CR)
                        </span>
                        <Badge
                          variant={
                            tx.status === "completed"
                              ? "success"
                              : tx.status === "pending"
                                ? "primary-outline"
                                : "secondary-outline"
                          }
                          size="xs"
                          icon={
                            tx.status === "completed" ? (
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            ) : tx.status === "pending" ? (
                              <Clock className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <XCircle className="h-3 w-3" aria-hidden="true" />
                            )
                          }
                        >
                          {tx.status.toUpperCase()}
                        </Badge>
                        {remaining ? (
                          <span className="font-mono text-[11px] text-primary-light">
                            {remaining}
                          </span>
                        ) : null}
                      </div>
                      <p className="font-mono text-xs text-muted">
                        {tx.provider.toUpperCase()}, {amountDisplay}, REF:{" "}
                        {tx.transactionId},{" "}
                        {new Date(tx.createdAt).toLocaleString()}
                      </p>
                      {tx.statusReason ? (
                        <p className="text-xs text-muted-soft">{tx.statusReason}</p>
                      ) : null}
                    </div>

                    {isPending ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={isConfirming}
                        onClick={() => void handleConfirmTransaction(tx)}
                        className="shrink-0 font-mono"
                      >
                        {isConfirming ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isConfirming ? "Checking..." : "Check status"}
                        </span>
                      </Button>
                    ) : null}
                  </Card>
                );
              })}

              <ServerPaginationControls
                page={txPageIndex + 1}
                pageSize={txPagination.pageSize}
                itemCount={transactions.length}
                hasMore={txPagination.hasMore}
                totalCount={txPagination.totalCount}
                loading={txLoading}
                onPrev={handleTxPrev}
                onNext={handleTxNext}
                itemLabel="purchases"
              />
            </div>
          )}
        </section>
      ) : null}

      {/* Compliance & Refund Assurance */}
      <Card
        variant="panel"
        padding="md"
        className="mt-10 flex flex-col justify-between gap-4 text-xs text-muted sm:flex-row sm:items-center"
      >
        <div className="flex items-start gap-2.5">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            Payments are handled securely by Polar.sh (USD) and
            Paystack (NGN cards, bank transfer and
            USSD).
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-4 font-medium">
          <Link href="/refunds" className="text-primary-light hover:underline">
            Refund Policy
          </Link>
          <Link
            href="/terms"
            className="text-muted-soft hover:text-foreground"
          >
            Terms
          </Link>
          <Link
            href="/privacy"
            className="text-muted-soft hover:text-foreground"
          >
            Privacy
          </Link>
        </div>
      </Card>
    </div>
  );
}
