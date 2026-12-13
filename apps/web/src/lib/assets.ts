import {
  inferAspectRatioFromDimensions,
  type RetroTemplate,
} from "@retro-studio/shared";

export interface AssetSlotEntry {
  id: string;
  imageSrc?: string;
  videoSrc?: string;
  alt: string;
  aspectRatio: string;
  dimensions: string;
  accentFrom: string;
  accentTo: string;
  slotTag: string;
}

export const HERO_ASSETS = {
  background: {
    id: "hero-bg",
    imageSrc: "/assets/hero-bg.webp",
    alt: "Atmospheric West Coast hillside overlook at golden hour",
    aspectRatio: "16:9",
    dimensions: "1920x1080",
    accentFrom: "#F59E0B",
    accentTo: "#F43F5E",
    slotTag: "HERO_BACKDROP",
  },
  beforeSelfie: {
    id: "hero-before-selfie",
    imageSrc: "/assets/hero-before-selfie.webp",
    alt: "Original casual portrait before Era V stylization",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#52525B",
    accentTo: "#18181B",
    slotTag: "RAW_SELFIE",
  },
  afterEraV: {
    id: "hero-after-era-v",
    imageSrc: "/assets/hero-after-era-v.webp",
    alt: "Era V Farewell stylized squad selfie at golden hour",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#F59E0B",
    accentTo: "#B45309",
    slotTag: "ERA_V_FAREWELL",
  },
  afterEraVI: {
    id: "hero-after-era-vi",
    imageSrc: "/assets/hero-after-era-vi.webp",
    videoSrc: "/assets/hero-transition-preview.mp4",
    alt: "Era V to Era VI coastal dusk transition preview",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#F59E0B",
    accentTo: "#F43F5E",
    slotTag: "ERA_VI_DUSK",
  },
} satisfies Record<string, AssetSlotEntry>;

export const TEMPLATE_ASSETS: Record<string, AssetSlotEntry> = {
  "farewell-trio": {
    id: "farewell-trio",
    imageSrc: "/assets/templates/farewell-trio.webp",
    // videoSrc: "/assets/templates/farewell-trio.mp4",
    alt: "The Final Squad Selfie at golden-hour hillside overlook",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#F59E0B",
    accentTo: "#B45309",
    slotTag: "SCENE_01 // SQUAD",
  },
  "era-transition": {
    id: "era-transition",
    imageSrc: "/assets/templates/era-transition.webp",
    videoSrc: "/assets/templates/era-transition.mp4",
    alt: "Era V to Era VI cinematic coastal highway transition",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#F59E0B",
    accentTo: "#F43F5E",
    slotTag: "SCENE_02 // TRANSITION",
  },
  "loading-screen": {
    id: "loading-screen",
    imageSrc: "/assets/templates/loading-screen.webp",
    alt: "Iconic hand-inked loading screen character portrait",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#D97706",
    accentTo: "#27272A",
    slotTag: "SCENE_03 // PORTRAIT",
  },
  "hillside-mansion": {
    id: "hillside-mansion",
    // imageSrc: "/assets/templates/hillside-mansion.webp",
    alt: "Hillside Mansion Farewell infinity pool at dusk",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#FBBF24",
    accentTo: "#E11D48",
    slotTag: "SCENE_04 // VILLA",
  },
  "getaway-car": {
    id: "getaway-car",
    // imageSrc: "/assets/templates/getaway-car.webp",
    // videoSrc: "/assets/templates/getaway-car.mp4",
    alt: "Getaway Car Sunset matte-black muscle coupe on coastal road",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#F59E0B",
    accentTo: "#18181B",
    slotTag: "SCENE_05 // GETAWAY",
  },
  "desert-outlaw": {
    id: "desert-outlaw",
    // imageSrc: "/assets/templates/desert-outlaw.webp",
    alt: "Desert Outlaw Campfire beside canyon highway diner",
    aspectRatio: "4:5",
    dimensions: "1080x1350",
    accentFrom: "#EA580C",
    accentTo: "#451A03",
    slotTag: "SCENE_06 // DESERT",
  },
};

export const WORLD_ASSETS: Record<string, AssetSlotEntry> = {
  "west-coast-heist": {
    id: "west-coast-heist",
    // imageSrc: "/assets/worlds/west-coast-heist.webp",
    alt: "West Coast Heist Era V Farewell world cover",
    aspectRatio: "16:10",
    dimensions: "1600x1000",
    accentFrom: "#F59E0B",
    accentTo: "#F43F5E",
    slotTag: "WORLD_01 // LIVE",
  },
  "frontier-outlaws": {
    id: "frontier-outlaws",
    // imageSrc: "/assets/worlds/frontier-outlaws.webp",
    alt: "Frontier Outlaws Wild West Tribute world preview",
    aspectRatio: "16:10",
    dimensions: "1600x1000",
    accentFrom: "#B45309",
    accentTo: "#7C2D12",
    slotTag: "WORLD_02 // LOCKED",
  },
  "midnight-drift": {
    id: "midnight-drift",
    // imageSrc: "/assets/worlds/midnight-drift.webp",
    alt: "Midnight Drift Syndicate world preview",
    aspectRatio: "16:10",
    dimensions: "1600x1000",
    accentFrom: "#6366F1",
    accentTo: "#F43F5E",
    slotTag: "WORLD_03 // LOCKED",
  },
  "post-apocalyptic-wasteland": {
    id: "post-apocalyptic-wasteland",
    // imageSrc: "/assets/worlds/post-apocalyptic-wasteland.webp",
    alt: "Post-Apocalyptic Wasteland world preview",
    aspectRatio: "16:10",
    dimensions: "1600x1000",
    accentFrom: "#D97706",
    accentTo: "#52525B",
    slotTag: "WORLD_04 // LOCKED",
  },
};

export interface ShowcaseItem {
  id: string;
  creatorHandle: string;
  title: string;
  formatBadge: string;
  durationOrCount: string;
  viewsLabel: string;
  asset: AssetSlotEntry;
}

export const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: "showcase-1",
    creatorHandle: "@kai.renders",
    title: "Saying goodbye to the hillside trio after 13 years",
    formatBadge: "HD Selfie Pack",
    durationOrCount: "5 PORTRAITS",
    viewsLabel: "1.4M VIEWS",
    asset: {
      id: "creator-1",
      // imageSrc: "/assets/showcase/creator-1.webp",
      alt: "Creator farewell squad selfie tribute example",
      aspectRatio: "9:16",
      dimensions: "1080x1920",
      accentFrom: "#F59E0B",
      accentTo: "#B45309",
      slotTag: "CREATOR_CLIP_01",
    },
  },
  {
    id: "showcase-2",
    creatorHandle: "@marcus.gg",
    title: "Chapter V → Chapter VI coastal dusk wipe transition",
    formatBadge: "10s Transition Clip",
    durationOrCount: "00:10 MP4",
    viewsLabel: "890K VIEWS",
    asset: {
      id: "creator-2",
      // imageSrc: "/assets/showcase/creator-2.webp",
      // videoSrc: "/assets/showcase/creator-2.mp4",
      alt: "Creator Chapter V to Chapter VI transition clip preview",
      aspectRatio: "9:16",
      dimensions: "1080x1920",
      accentFrom: "#F59E0B",
      accentTo: "#F43F5E",
      slotTag: "CREATOR_CLIP_02",
    },
  },
  {
    id: "showcase-3",
    creatorHandle: "@elena.streams",
    title: "30s stream outro finale from hillside villa to coast",
    formatBadge: "30s Transition Clip",
    durationOrCount: "00:30 MP4",
    viewsLabel: "620K VIEWS",
    asset: {
      id: "creator-3",
      // imageSrc: "/assets/showcase/creator-3.webp",
      // videoSrc: "/assets/showcase/creator-3.mp4",
      alt: "Creator 30 second stitched stream outro tribute",
      aspectRatio: "9:16",
      dimensions: "1080x1920",
      accentFrom: "#FBBF24",
      accentTo: "#E11D48",
      slotTag: "CREATOR_CLIP_03",
    },
  },
  {
    id: "showcase-4",
    creatorHandle: "@dre.clips",
    title: "Hand-inked loading screen avatar pack for YouTube",
    formatBadge: "HD Selfie Pack",
    durationOrCount: "5 PORTRAITS",
    viewsLabel: "410K VIEWS",
    asset: {
      id: "creator-4",
      // imageSrc: "/assets/showcase/creator-4.webp",
      alt: "Creator hand-inked loading screen portrait example",
      aspectRatio: "9:16",
      dimensions: "1080x1920",
      accentFrom: "#D97706",
      accentTo: "#27272A",
      slotTag: "CREATOR_CLIP_04",
    },
  },
];

export function getTemplateAsset(assetSlotId: string): AssetSlotEntry {
  return (
    TEMPLATE_ASSETS[assetSlotId] ?? {
      id: assetSlotId,
      imageSrc: `/assets/templates/${assetSlotId}.webp`,
      alt: "Era V Farewell tribute template artwork",
      aspectRatio: "4:5",
      dimensions: "1080x1350",
      accentFrom: "#F59E0B",
      accentTo: "#F43F5E",
      slotTag: assetSlotId.toUpperCase(),
    }
  );
}

export function getTemplateAssetForTemplate(
  template: RetroTemplate
): AssetSlotEntry {
  const base = getTemplateAsset(template.assetSlotId);
  const resolvedAspectRatio =
    template.defaultAspectRatio && template.defaultAspectRatio !== "auto"
      ? template.defaultAspectRatio
      : template.annotations?.base?.width && template.annotations?.base?.height
        ? inferAspectRatioFromDimensions(
            template.annotations.base.width,
            template.annotations.base.height
          )
        : undefined;
  return {
    ...base,
    ...(template.previewImageUrl
      ? { imageSrc: template.previewImageUrl }
      : {}),
    ...(template.previewVideoUrl
      ? { videoSrc: template.previewVideoUrl }
      : {}),
    ...(resolvedAspectRatio ? { aspectRatio: resolvedAspectRatio } : {}),
  };
}

export function getWorldAsset(assetSlotId: string): AssetSlotEntry {
  return (
    WORLD_ASSETS[assetSlotId] ?? {
      id: assetSlotId,
      imageSrc: `/assets/worlds/${assetSlotId}.webp`,
      alt: "Game world preview artwork",
      aspectRatio: "16:10",
      dimensions: "1600x1000",
      accentFrom: "#F59E0B",
      accentTo: "#F43F5E",
      slotTag: assetSlotId.toUpperCase(),
    }
  );
}
