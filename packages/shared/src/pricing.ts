import type { CreditPack, CurrencyCode, OutputType } from "./types";

export interface GenerationCostOption {
  type: OutputType;
  credits: number;
  label: string;
  shortLabel: string;
  durationBadge: string;
  description: string;
  recommended?: boolean;
}

export const GENERATION_COSTS: Record<OutputType, GenerationCostOption> = {
  selfie_pack: {
    type: "selfie_pack",
    credits: 2,
    label: "HD Selfie Pack (3 photos)",
    shortLabel: "3 HD photos",
    durationBadge: "3X HD",
    description:
      "3 detailed Era V Farewell portraits, each with different lighting and color.",
  },
  video_5s: {
    type: "video_5s",
    credits: 4,
    label: "5s Video (1080p)",
    shortLabel: "5s Video",
    durationBadge: "00:05",
    description:
      "A quick 1080p clip, ready to post on Discord, X and Reels.",
  },
  video_10s: {
    type: "video_10s",
    credits: 6,
    label: "10s Era Transition (1080p)",
    shortLabel: "10s Video",
    durationBadge: "00:10",
    description:
      "Our most popular video. Goes from Chapter V to Chapter VI, made for TikTok and YouTube Shorts.",
    recommended: true,
  },
  video_30s: {
    type: "video_30s",
    credits: 18,
    label: "30s Finale (1080p)",
    shortLabel: "30s Video",
    durationBadge: "00:30",
    description:
      "Our longest video: three connected 10 second scenes with music.",
  },
};

export const CREDIT_PACKS: CreditPack[] = [
  {
    id: "starter",
    name: "Starter Pack",
    credits: 6,
    usdPrice: 4.99,
    usdCents: 499,
    ngnPrice: 7500,
    ngnKobo: 750000,
    description:
      "Enough for one 10s transition or 3 HD Selfie Packs.",
    features: [
      "6 credits that never expire",
      "Up to 3 HD Selfie Packs or one 10s video",
      "1080p MP4 and PNG downloads",
      "Files kept in your vault for 14 days",
    ],
  },
  {
    id: "creator",
    name: "Creator Pack",
    credits: 18,
    usdPrice: 12.99,
    usdCents: 1299,
    ngnPrice: 19500,
    ngnKobo: 1950000,
    popular: true,
    description:
      "Great for TikTok, Reels, Shorts and stream outros.",
    features: [
      "18 credits (save about 13%)",
      "3 10s videos or one 30s finale",
      "Faster queue and email alerts",
      "Original art styles, safe to post",
    ],
  },
  {
    id: "legend",
    name: "Legend Pack",
    credits: 45,
    usdPrice: 29.99,
    usdCents: 2999,
    ngnPrice: 45000,
    ngnKobo: 4500000,
    description:
      "For heavy creators, streamers and full squad farewell series.",
    features: [
      "45 credits (save about 20%)",
      "7 10s videos or 2 30s finales",
      "All 6 Era V Farewell scenes",
      "No watermarks on paid downloads",
    ],
  },
];

export function getCreditPackById(packId: string): CreditPack | undefined {
  return CREDIT_PACKS.find((pack) => pack.id === packId);
}

export function parseCouplesModeExtraCredits(
  rawValue: string | number | undefined | null
): number {
  if (typeof rawValue === "number") {
    return Number.isFinite(rawValue) && rawValue > 0
      ? Math.floor(rawValue)
      : 0;
  }
  if (typeof rawValue === "string") {
    const parsed = Number.parseInt(rawValue.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

export function getGenerationCost(
  outputType: OutputType,
  options?: {
    isCouplesMode?: boolean;
    couplesExtraCredits?: number;
  }
): number {
  const base = GENERATION_COSTS[outputType].credits;
  if (!options?.isCouplesMode) {
    return base;
  }
  return base + parseCouplesModeExtraCredits(options.couplesExtraCredits);
}

export function formatPackPrice(pack: CreditPack, currency: CurrencyCode): string {
  if (currency === "NGN") {
    return `₦${pack.ngnPrice.toLocaleString("en-NG")}`;
  }
  return `$${pack.usdPrice.toFixed(2)}`;
}
