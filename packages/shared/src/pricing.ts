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
    label: "HD Selfie Pack (5 Images)",
    shortLabel: "5 HD Selfies",
    durationBadge: "5X HD",
    description:
      "5 high-detail Era V Farewell portraits with varied angles, crew framing, and golden-hour lighting.",
  },
  video_5s: {
    type: "video_5s",
    credits: 4,
    label: "5s Tribute Clip (1080p)",
    shortLabel: "5s Clip",
    durationBadge: "00:05",
    description:
      "Fast 1080p animated farewell clip ready for Discord, X, and Reels.",
  },
  video_10s: {
    type: "video_10s",
    credits: 6,
    label: "10s Era Transition (1080p)",
    shortLabel: "10s Transition",
    durationBadge: "00:10",
    description:
      "Default cinematic 1080p Chapter V → Chapter VI motion clip built for TikTok and YouTube Shorts.",
    recommended: true,
  },
  video_30s: {
    type: "video_30s",
    credits: 18,
    label: "30s Cinematic Finale (1080p)",
    shortLabel: "30s Cinematic",
    durationBadge: "00:30",
    description:
      "Premium 3x10s stitched continuous narrative sequence with atmospheric soundtrack.",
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
      "Ideal for creating a 10s Era Transition video or 3 HD Selfie Packs.",
    features: [
      "6 generation credits (never expire)",
      "Up to 3 HD Selfie Packs or 1x 10s Transition",
      "1080p MP4 & lossless PNG downloads",
      "14-day cloud Media Vault hosting",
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
      "Best value for TikTok, Reels, YouTube Shorts, and stream outro tributes.",
    features: [
      "18 generation credits (save ~13%)",
      "3x 10s Transitions or 1x 30s Cinematic Finale",
      "Priority worker queue & email alerts",
      "Commercial-safe original tribute art styles",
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
      "Built for heavy creators, streamers, and full squad farewell series.",
    features: [
      "45 generation credits (save ~20%)",
      "7x 10s Transitions or 2x 30s Cinematic Finales",
      "All 6 Era V Farewell tribute scenes",
      "Zero watermarks on all paid exports",
    ],
  },
];

export function getCreditPackById(packId: string): CreditPack | undefined {
  return CREDIT_PACKS.find((pack) => pack.id === packId);
}

export function getGenerationCost(outputType: OutputType): number {
  return GENERATION_COSTS[outputType].credits;
}

export function formatPackPrice(pack: CreditPack, currency: CurrencyCode): string {
  if (currency === "NGN") {
    return `₦${pack.ngnPrice.toLocaleString("en-NG")}`;
  }
  return `$${pack.usdPrice.toFixed(2)}`;
}
