import { Suspense } from "react";
import type { Metadata } from "next";
import { StudioClient } from "@/components/StudioClient";
import { StudioSkeleton } from "@/components/StudioSkeleton";
import { getServerCouplesExtraCredits } from "@/lib/couplesPricing";

export const metadata: Metadata = {
  title: "Creation Studio",
  description:
    "Pick an Era V Farewell scene, upload a selfie, and get 3 HD photos or a 1080p video.",
};

export default function StudioPage() {
  const couplesExtraCredits = getServerCouplesExtraCredits();

  return (
    <Suspense fallback={<StudioSkeleton />}>
      <StudioClient couplesExtraCredits={couplesExtraCredits} />
    </Suspense>
  );
}
