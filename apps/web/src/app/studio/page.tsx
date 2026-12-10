import { Suspense } from "react";
import type { Metadata } from "next";
import { StudioClient } from "@/components/StudioClient";

export const metadata: Metadata = {
  title: "Creation Studio",
  description:
    "Select your Game World, pick an Era V Farewell scene, upload a selfie, and render 5 HD portraits or a 1080p Chapter transition video.",
};

function StudioLoadingFallback() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <div className="space-y-6">
        <div className="h-12 w-72 animate-pulse rounded-xl bg-white/10" />
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-2xl border border-white/10 bg-surface lg:col-span-8" />
          <div className="h-96 animate-pulse rounded-2xl border border-white/10 bg-surface lg:col-span-4" />
        </div>
      </div>
    </div>
  );
}

export default function StudioPage() {
  return (
    <Suspense fallback={<StudioLoadingFallback />}>
      <StudioClient />
    </Suspense>
  );
}
