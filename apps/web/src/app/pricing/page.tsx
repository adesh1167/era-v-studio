import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import type { CurrencyCode } from "@retro-studio/shared";
import { PricingClient } from "@/components/PricingClient";
import { Card } from "@/components/ui/Card";
import { getServerCouplesExtraCredits } from "@/lib/couplesPricing";

export const metadata: Metadata = {
  title: "Pricing & Credit Packs",
  description:
    "Buy Era V Studio credits in USD or NGN. Credits never expire.",
};

async function GeoRoutedPricing() {
  const headerList = await headers();
  const country = headerList.get("x-vercel-ip-country")?.toUpperCase() ?? null;
  const initialCurrency: CurrencyCode = country === "NG" ? "NGN" : "USD";
  const couplesExtraCredits = getServerCouplesExtraCredits();

  return (
    <PricingClient
      initialCurrency={initialCurrency}
      detectedCountry={country}
      couplesExtraCredits={couplesExtraCredits}
    />
  );
}

function PricingFallback() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading pricing"
      className="mx-auto w-full min-w-0 max-w-6xl px-4 py-14 sm:px-6 lg:py-20"
    >
      {/* Header & Currency Toggle */}
      <div className="mx-auto max-w-3xl text-center">
        <div className="mx-auto h-10 w-full max-w-xl animate-pulse rounded-xl bg-foreground/10 sm:h-14" />
        <div className="mx-auto mt-4 h-4 w-full max-w-lg animate-pulse rounded bg-foreground/10" />
        <div className="mx-auto mt-2 h-4 w-3/4 max-w-md animate-pulse rounded bg-foreground/10" />

        <div className="mt-8 flex flex-col items-center gap-3">
          <div className="inline-flex gap-1 rounded-xl border border-foreground/15 bg-surface p-1">
            <div className="h-10 w-36 animate-pulse rounded-lg bg-foreground/15" />
            <div className="h-10 w-36 animate-pulse rounded-lg bg-foreground/5" />
          </div>
          <div className="h-3.5 w-64 max-w-full animate-pulse rounded bg-foreground/10" />
        </div>
      </div>

      {/* Credit Pack Grid */}
      <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
        {[0, 1, 2].map((idx) => {
          const isPopular = idx === 1;
          return (
            <Card
              key={idx}
              variant={isPopular ? "active" : "panel"}
              className="flex h-full flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="h-5 w-28 animate-pulse rounded bg-foreground/10" />
                  {isPopular ? (
                    <div className="h-5 w-24 animate-pulse rounded-full bg-foreground/15" />
                  ) : null}
                </div>

                <div className="mt-4 flex items-baseline gap-2">
                  <div className="h-9 w-24 animate-pulse rounded-lg bg-foreground/10" />
                  <div className="h-3.5 w-20 animate-pulse rounded bg-foreground/10" />
                </div>

                <div className="mt-2 h-3.5 w-24 animate-pulse rounded bg-foreground/10" />

                <div className="mt-3 space-y-1.5">
                  <div className="h-3.5 w-full animate-pulse rounded bg-foreground/10" />
                  <div className="h-3.5 w-4/5 animate-pulse rounded bg-foreground/10" />
                </div>

                <div className="mt-5 space-y-2.5">
                  {[0, 1, 2, 3].map((featIdx) => (
                    <div key={featIdx} className="flex items-center gap-2">
                      <div className="h-4 w-4 shrink-0 animate-pulse rounded-full bg-foreground/10" />
                      <div className="h-3.5 w-4/5 animate-pulse rounded bg-foreground/10" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-6 h-11 w-full animate-pulse rounded-xl bg-foreground/10" />
            </Card>
          );
        })}
      </div>

      {/* Credit Cost Breakdown */}
      <div className="mt-16">
        <div className="mb-4 space-y-2">
          <div className="h-8 w-52 animate-pulse rounded-lg bg-foreground/10" />
          <div className="h-4 w-80 max-w-full animate-pulse rounded bg-foreground/10" />
        </div>

        {/* Mobile Carousel Placeholder */}
        <div className="h-44 animate-pulse rounded-2xl border border-foreground/10 bg-surface md:hidden" />

        {/* Desktop Table Placeholder */}
        <div className="hidden overflow-hidden rounded-2xl border border-foreground/10 bg-surface md:block">
          <div className="grid grid-cols-3 gap-4 border-b border-foreground/10 bg-surface-elevated px-5 py-3.5">
            <div className="h-3.5 w-20 animate-pulse rounded bg-foreground/10" />
            <div className="h-3.5 w-20 animate-pulse rounded bg-foreground/10" />
            <div className="h-3.5 w-20 animate-pulse rounded bg-foreground/10" />
          </div>
          <div className="divide-y divide-white/10">
            {[0, 1, 2, 3].map((rowIdx) => (
              <div
                key={rowIdx}
                className="grid grid-cols-3 gap-4 px-5 py-4"
              >
                <div className="h-4 w-40 animate-pulse rounded bg-foreground/10" />
                <div className="h-4 w-16 animate-pulse rounded bg-foreground/10" />
                <div className="h-4 w-48 animate-pulse rounded bg-foreground/10" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense fallback={<PricingFallback />}>
      <GeoRoutedPricing />
    </Suspense>
  );
}
