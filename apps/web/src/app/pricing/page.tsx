import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import type { CurrencyCode } from "@retro-studio/shared";
import { PricingClient } from "@/components/PricingClient";

export const metadata: Metadata = {
  title: "Pricing & Credit Packs",
  description:
    "Purchase Era V Studio AI selfie and 1080p Chapter transition video credit packs in USD via Polar.sh or NGN via Paystack.",
};

async function GeoRoutedPricing() {
  const headerList = await headers();
  const country = headerList.get("x-vercel-ip-country")?.toUpperCase() ?? null;
  const initialCurrency: CurrencyCode = country === "NG" ? "NGN" : "USD";

  return (
    <PricingClient
      initialCurrency={initialCurrency}
      detectedCountry={country}
    />
  );
}

function PricingFallback() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-4 text-center">
        <div className="mx-auto h-6 w-48 animate-pulse rounded-full bg-white/10" />
        <div className="mx-auto h-12 w-full max-w-lg animate-pulse rounded-xl bg-white/10" />
        <div className="mx-auto h-4 w-full max-w-md animate-pulse rounded bg-white/10" />
      </div>
      <div className="mt-12 grid gap-6 md:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="h-96 animate-pulse rounded-2xl border border-white/10 bg-surface"
          />
        ))}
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
