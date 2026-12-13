import {
  TemplateAnnotationsManifestSchema,
  type CharacterPlacementAction,
  type TargetAspectRatio,
  type TemplateAnnotationEntry,
  type TemplateAnnotationsManifest,
  type TemplateAssetAnnotation,
  type TemplatePlacementSupport,
} from "./annotations";
import rawAnnotationsManifest from "./generated/template-annotations.json";
import type { GameWorld, OutputType, RetroTemplate } from "./types";

export const GAME_WORLDS: GameWorld[] = [
  {
    id: "west-coast-heist",
    title: "West Coast Heist — Era V Farewell",
    subtitle: "Chapter V → Chapter VI Tribute Collection",
    eraTag: "CHAPTER V LIVE",
    description:
      "Celebrate 13 years of golden-hour hillside overlooks, desert outlaw trails, and coastal heist legends with one final squad selfie or cinematic transition into the next era.",
    status: "live",
    accentFrom: "#F59E0B",
    accentTo: "#F43F5E",
    assetSlotId: "west-coast-heist",
  },
  {
    id: "frontier-outlaws",
    title: "Frontier Outlaws — Wild West Tribute",
    subtitle: "Dusty Trails, Campfires & Saddlebag Legends",
    eraTag: "COMING SOON",
    description:
      "Ride alongside weathered frontier companions through amber canyons, lantern-lit saloons, and mist-drenched mountain outposts.",
    status: "coming_soon",
    accentFrom: "#B45309",
    accentTo: "#7C2D12",
    assetSlotId: "frontier-outlaws",
  },
  {
    id: "midnight-drift",
    title: "Midnight Drift Syndicate",
    subtitle: "Rain-Slicked Touge & Twin-Turbo Street Crews",
    eraTag: "COMING SOON",
    description:
      "Underground expressway meets, carbon widebody coupes, and high-contrast street-racing loading screen portraits.",
    status: "coming_soon",
    accentFrom: "#6366F1",
    accentTo: "#F43F5E",
    assetSlotId: "midnight-drift",
  },
  {
    id: "post-apocalyptic-wasteland",
    title: "Post-Apocalyptic Wasteland",
    subtitle: "Rust-Belt Bunkers & Wasteland Wanderers",
    eraTag: "COMING SOON",
    description:
      "Sun-bleached scraplands, armored highway interceptors, and cinematic survivor portraits under amber dust storms.",
    status: "coming_soon",
    accentFrom: "#D97706",
    accentTo: "#52525B",
    assetSlotId: "post-apocalyptic-wasteland",
  },
];

export const RETRO_TEMPLATES: RetroTemplate[] = [
  {
    id: "final-squad-selfie",
    worldId: "west-coast-heist",
    name: "The Final Squad Selfie",
    tagline: "Golden-hour hillside overlook with the iconic trio",
    description:
      "Candid wide-angle farewell selfie taken alongside three outgoing West Coast heist-crew archetypes above a sprawling sunlit metropolis and palm-lined hills.",
    category: "squad",
    badge: "Flagship",
    eraTag: "CHAPTER V",
    formatTag: "Selfie Flagship",
    recommendedOutput: "selfie_pack",
    supportsCouplesMode: true,
    placementSupport: "both",
    defaultPlacementAction: "add",
    assetSlotId: "farewell-trio",
    gradientFrom: "#F59E0B",
    gradientTo: "#B45309",
    accentHex: "#F59E0B",
    imagePrompt:
      "Stylized high-detail crime-drama video game tribute illustration of the person taking a candid golden-hour selfie at a scenic hillside overlook above a sprawling sunlit West Coast metropolis with palm trees, standing shoulder-to-shoulder with three original outgoing heist-crew companions: a sharp-suited veteran strategist, a young street-smart getaway driver in a clean bomber jacket, and an eccentric sun-baked desert outlaw in a weathered flannel, warm amber sunset rim lighting, subtle hand-inked loading-screen shading, celebratory farewell mood.",
    videoMotionPrompt:
      "Natural handheld selfie camera sway at golden hour, the three heist-crew companions smiling and raising a subtle farewell toast behind the subject, warm sunset breeze moving palm trees and city haze below, cinematic West Coast finale atmosphere.",
    negativePrompt:
      "blurry, distorted face, extra limbs, watermark, text, logo, low resolution, modern smartphone UI overlay",
  },
  {
    id: "era-v-to-vi-transition",
    worldId: "west-coast-heist",
    name: "Era V → Era VI Cinematic Transition",
    tagline: "Amber West Coast goodbye into coral coastal dusk",
    description:
      "Opens with your final farewell wave beside the outgoing West Coast crew at sunset, then glides seamlessly into a sleek tropical coastal highway built for the next chapter.",
    category: "transition",
    badge: "Video Flagship",
    eraTag: "CHAPTER V → VI",
    formatTag: "Video Transition",
    recommendedOutput: "video_10s",
    supportsCouplesMode: true,
    placementSupport: "both",
    defaultPlacementAction: "add",
    assetSlotId: "era-transition",
    gradientFrom: "#F59E0B",
    gradientTo: "#F43F5E",
    accentHex: "#F43F5E",
    imagePrompt:
      "Cinematic stylized video game key art portrait of the person standing beside a sleek convertible on a coastal overlook at the crossroads between a sun-bleached amber West Coast skyline and a glowing coral-crimson tropical ocean highway ahead, dramatic dusk sky, crisp illustrated cel-shaded realism, high-budget game launcher aesthetic.",
    videoMotionPrompt:
      "Smooth cinematic camera whip-pan and forward dolly transition: begins with the subject and outgoing West Coast crew waving goodbye in warm amber sunset light, transitioning fluidly into a sleek modern tropical coastal boulevard under vibrant coral-crimson twilight skies, palm silhouettes rushing past.",
    negativePrompt:
      "blurry, deformed anatomy, watermark, text, logo, jump cut glitch, washed out colors",
  },
  {
    id: "loading-screen-portrait",
    worldId: "west-coast-heist",
    name: "Iconic Loading Screen Portrait",
    tagline: "Bold hand-inked contours & sun-bleached gold rim light",
    description:
      "High-contrast cel-shaded loading-screen character art with razor-sharp ink linework, warm amber highlights, and unmistakable crime-drama cover posture.",
    category: "portrait",
    badge: "Classic Art",
    eraTag: "CHAPTER V",
    formatTag: "HD Portrait",
    recommendedOutput: "selfie_pack",
    assetSlotId: "loading-screen",
    gradientFrom: "#D97706",
    gradientTo: "#27272A",
    accentHex: "#F59E0B",
    imagePrompt:
      "Iconic open-world crime-drama video game loading screen illustration portrait of the person wearing a tailored open-collar silk shirt and tinted aviator shades, confident composed pose against an illustrated West Coast palm boulevard and sunset skyline backdrop, bold hand-inked outlines, warm sun-bleached gold and deep obsidian shadows, painterly cel-shaded realism.",
    videoMotionPrompt:
      "Classic 2.5D loading-screen parallax camera push-in, foreground subject gliding subtly against layered palm-lined city horizon, warm golden light flare sweeping gently across aviator lenses.",
    negativePrompt:
      "blurry, asymmetrical eyes, watermark, text, cartoon chibi, low detail, flat shading",
  },
  {
    id: "hillside-mansion-farewell",
    worldId: "west-coast-heist",
    name: "Hillside Mansion Farewell",
    tagline: "Infinity pool terrace, twilight skyline & final toast",
    description:
      "Luxury hillside villa overlooking the shimmering West Coast basin at dusk, styled with warm champagne-gold reflections and final-night celebration energy.",
    category: "mansion",
    badge: "VIP Finale",
    eraTag: "CHAPTER V",
    formatTag: "Selfie & Video",
    recommendedOutput: "selfie_pack",
    assetSlotId: "hillside-mansion",
    gradientFrom: "#FBBF24",
    gradientTo: "#E11D48",
    accentHex: "#FBBF24",
    imagePrompt:
      "Stylized crime-drama game illustration of the person in a crisp ivory linen blazer holding a celebratory glass beside a glass-edge hillside infinity pool overlooking a glittering West Coast metropolis at dusk, warm amber terrace lanterns and coral sunset horizon, sharp ink contours, refined painterly shading.",
    videoMotionPrompt:
      "Smooth cinematic crane glide across the hillside infinity pool terrace, water surface reflecting amber city lights and coral dusk sky, subtle confident smile and toast gesture.",
    negativePrompt:
      "blurry, deformed hands, watermark, text, cluttered background, low resolution",
  },
  {
    id: "getaway-car-sunset",
    worldId: "west-coast-heist",
    name: "Getaway Car Sunset",
    tagline: "Matte-black muscle coupe, coastal highway & choppers",
    description:
      "Leaning against a matte-black vintage muscle car along the Pacific coastal highway as amber dusk light cuts past distant helicopter searchlights.",
    category: "getaway",
    badge: "Cinematic",
    eraTag: "CHAPTER V",
    formatTag: "Selfie & Video",
    recommendedOutput: "video_10s",
    assetSlotId: "getaway-car",
    gradientFrom: "#F59E0B",
    gradientTo: "#18181B",
    accentHex: "#F59E0B",
    imagePrompt:
      "Stylized open-world heist game illustration of the person wearing a dark leather flight jacket leaning against a classic matte-black muscle coupe on a coastal cliffside highway at sunset, distant police helicopter silhouettes in warm amber and crimson clouds, dramatic rim lighting, bold graphic novel ink outlines.",
    videoMotionPrompt:
      "Low-angle cinematic orbit around the subject and matte-black muscle coupe, warm sunset lens flare drifting across chrome trim, distant helicopter blades and ocean waves moving slowly on the horizon.",
    negativePrompt:
      "blurry, extra fingers, watermark, text, license plate letters, low quality",
  },
  {
    id: "desert-outlaw-campfire",
    worldId: "west-coast-heist",
    name: "Desert Outlaw Campfire",
    tagline: "Sun-scorched canyon diner, pickup truck & embers",
    description:
      "Gritty desert highway stop beside a weathered pickup truck and glowing campfire embers, paying tribute to the chaotic desert chapter of the era.",
    category: "desert",
    badge: "Gritty",
    eraTag: "CHAPTER V",
    formatTag: "Selfie & Video",
    recommendedOutput: "selfie_pack",
    assetSlotId: "desert-outlaw",
    gradientFrom: "#EA580C",
    gradientTo: "#451A03",
    accentHex: "#EA580C",
    imagePrompt:
      "Stylized action-drama video game illustration of the person wearing a rugged denim and flannel layer beside a glowing desert campfire and dusty vintage pickup truck near a weathered highway diner at twilight, towering red-rock mesas and burnt-amber sky, crisp ink linework, warm ember highlights.",
    videoMotionPrompt:
      "Atmospheric medium push-in as campfire sparks drift upward into the twilight desert sky, warm amber firelight flickering across the subject and dusty pickup truck hood.",
    negativePrompt:
      "blurry, distorted anatomy, watermark, text, modern smartphone, cold blue lighting",
  },
];

const SELFIE_PACK_VARIATIONS = [
  "crisp natural daylight framing preserving the full scene composition, clear uncovered eyes, and confident warm smile",
  "warm California golden-hour sunset lighting with glowing amber rim highlights and joyful celebratory grin across the full scene",
  "bright West Coast afternoon sunlight with cool confident attitude and sleek lightly-tinted translucent aviator glasses showing the eyes clearly",
  "vibrant coastal magic-hour twilight lighting with warm glowing terrace and skyline lights under a coral-amber dusk sky",
  "punchy 35mm analog cinema film color grade showcasing full outfit, untouched companions, and grounded skyline landmarks",
];

const parsedAnnotations = TemplateAnnotationsManifestSchema.safeParse(
  rawAnnotationsManifest
);

export const TEMPLATE_ANNOTATIONS: TemplateAnnotationsManifest =
  parsedAnnotations.success
    ? parsedAnnotations.data
    : {
        version: 1,
        generatedAt: "",
        templates: {},
      };

export function getWorldById(worldId: string): GameWorld | undefined {
  return GAME_WORLDS.find((world) => world.id === worldId);
}

export function getTemplateAnnotations(
  templateId: string
): TemplateAnnotationEntry | undefined {
  return TEMPLATE_ANNOTATIONS.templates[templateId];
}

export function getTemplateBaseAnnotation(
  templateId: string
): TemplateAssetAnnotation | undefined {
  return getTemplateAnnotations(templateId)?.base;
}

export function getTemplateDestinationAnnotation(
  templateId: string
): TemplateAssetAnnotation | undefined {
  return getTemplateAnnotations(templateId)?.destination;
}

export function isTemplateDuoCapable(templateId: string): boolean {
  const base = getTemplateBaseAnnotation(templateId);
  if (base) {
    if (base.mode === "duo_swap") {
      return true;
    }
    if ((base.detectedFaces?.length ?? 0) >= 2) {
      return true;
    }
    const slotIds = new Set(base.replaceableSlots.map((slot) => slot.slotId));
    return slotIds.has("male_lead") && slotIds.has("female_lead");
  }

  const template = RETRO_TEMPLATES.find((item) => item.id === templateId);
  return Boolean(template?.supportsCouplesMode);
}

export function getTemplateTargetAspectRatio(
  templateId: string,
  outputType?: OutputType
): TargetAspectRatio {
  const base = getTemplateBaseAnnotation(templateId);
  if (base?.aspectRatio) {
    return base.aspectRatio;
  }

  const template = RETRO_TEMPLATES.find((item) => item.id === templateId);
  if (template?.defaultAspectRatio) {
    return template.defaultAspectRatio;
  }

  if (outputType && outputType !== "selfie_pack") {
    return "9:16";
  }

  return "4:5";
}

function resolvePlacementFields(
  tpl: Pick<
    RetroTemplate,
    "placementSupport" | "defaultPlacementAction"
  >,
  annotations?: TemplateAnnotationEntry
): {
  placementSupport: TemplatePlacementSupport;
  defaultPlacementAction: CharacterPlacementAction;
} {
  const inferredSupport: TemplatePlacementSupport =
    tpl.placementSupport ??
    (annotations?.base?.mode === "group_insert" ? "add" : "replace");

  const defaultPlacementAction: CharacterPlacementAction =
    inferredSupport === "add"
      ? "add"
      : inferredSupport === "replace"
        ? "replace"
        : tpl.defaultPlacementAction ?? "add";

  return {
    placementSupport: inferredSupport,
    defaultPlacementAction,
  };
}

export function getTemplatePlacementConfig(
  template: Pick<
    RetroTemplate,
    "placementSupport" | "defaultPlacementAction" | "annotations"
  >
): {
  support: TemplatePlacementSupport;
  defaultAction: CharacterPlacementAction;
} {
  const resolved = resolvePlacementFields(template, template.annotations);
  return {
    support: resolved.placementSupport,
    defaultAction: resolved.defaultPlacementAction,
  };
}

function mergeTemplateWithAnnotations(template: RetroTemplate): RetroTemplate {
  const annotations = getTemplateAnnotations(template.id);
  const base = annotations?.base;
  const duoCapable = isTemplateDuoCapable(template.id);
  const placement = resolvePlacementFields(template, annotations);

  return {
    ...template,
    defaultAspectRatio: base?.aspectRatio ?? template.defaultAspectRatio,
    supportsCouplesMode: duoCapable || template.supportsCouplesMode,
    placementSupport: placement.placementSupport,
    defaultPlacementAction: placement.defaultPlacementAction,
    ...(annotations ? { annotations } : {}),
  };
}

export function getTemplatesWithAnnotations(): RetroTemplate[] {
  return RETRO_TEMPLATES.map(mergeTemplateWithAnnotations);
}

export function getTemplateById(templateId: string): RetroTemplate | undefined {
  const template = RETRO_TEMPLATES.find((item) => item.id === templateId);
  return template ? mergeTemplateWithAnnotations(template) : undefined;
}

function isEntryDuoCapable(
  entry: TemplateAnnotationEntry | undefined,
  fallbackFlag?: boolean
): boolean {
  const base = entry?.base;
  if (base) {
    if (base.mode === "duo_swap") {
      return true;
    }
    if ((base.detectedFaces?.length ?? 0) >= 2) {
      return true;
    }
    const slotIds = new Set(base.replaceableSlots.map((slot) => slot.slotId));
    return slotIds.has("male_lead") && slotIds.has("female_lead");
  }
  return Boolean(fallbackFlag);
}

/**
 * Pure runtime catalog merger combining built-in RETRO_TEMPLATES, Firestore CMS overrides
 * (including newly created templates), and a live R2/bundled TemplateAnnotationsManifest.
 */
export function mergeDynamicTemplates(
  baseList: RetroTemplate[],
  overrides: Record<string, Partial<RetroTemplate> & { id: string }>,
  manifest: TemplateAnnotationsManifest,
  opts?: { includeNonLive?: boolean }
): RetroTemplate[] {
  const includeNonLive = Boolean(opts?.includeNonLive);
  const byId = new Map<string, RetroTemplate>();

  baseList.forEach((tpl, idx) => {
    byId.set(tpl.id, {
      ...tpl,
      status: tpl.status ?? "live",
      sortOrder: tpl.sortOrder ?? idx * 10,
    });
  });

  for (const [id, override] of Object.entries(overrides)) {
    const existing = byId.get(id);
    if (existing) {
      byId.set(id, {
        ...existing,
        ...override,
        id,
      });
    } else if (
      override.name &&
      override.worldId &&
      override.imagePrompt &&
      override.videoMotionPrompt
    ) {
      byId.set(id, {
        id,
        worldId: override.worldId,
        name: override.name,
        tagline: override.tagline ?? "",
        description: override.description ?? "",
        category: override.category ?? "squad",
        badge: override.badge ?? "New Scene",
        eraTag: override.eraTag ?? "CHAPTER V",
        formatTag: override.formatTag ?? "Selfie & Video",
        recommendedOutput: override.recommendedOutput ?? "selfie_pack",
        assetSlotId: override.assetSlotId ?? id,
        gradientFrom: override.gradientFrom ?? "#F59E0B",
        gradientTo: override.gradientTo ?? "#F43F5E",
        accentHex: override.accentHex ?? "#F59E0B",
        imagePrompt: override.imagePrompt,
        videoMotionPrompt: override.videoMotionPrompt,
        negativePrompt:
          override.negativePrompt ??
          "blurry, distorted face, extra limbs, watermark, text, logo",
        defaultAspectRatio: override.defaultAspectRatio,
        supportsCouplesMode: override.supportsCouplesMode,
        placementSupport: override.placementSupport,
        defaultPlacementAction: override.defaultPlacementAction,
        status: override.status ?? "draft",
        sortOrder: override.sortOrder ?? 1000,
        previewImageUrl: override.previewImageUrl ?? null,
        previewVideoUrl: override.previewVideoUrl ?? null,
        updatedAt: override.updatedAt,
      });
    }
  }

  const merged: RetroTemplate[] = [];
  for (const tpl of byId.values()) {
    const status = tpl.status ?? "live";
    if (!includeNonLive && status !== "live") {
      continue;
    }

    const annotations =
      manifest.templates[tpl.id] ?? getTemplateAnnotations(tpl.id);
    const base = annotations?.base;
    const explicitCouplesOverride = overrides[tpl.id]?.supportsCouplesMode;
    const duoCapable = isEntryDuoCapable(annotations, tpl.supportsCouplesMode);
    const resolvedCouplesMode =
      typeof explicitCouplesOverride === "boolean"
        ? explicitCouplesOverride
        : duoCapable || Boolean(tpl.supportsCouplesMode);
    const placement = resolvePlacementFields(tpl, annotations);

    merged.push({
      ...tpl,
      status,
      defaultAspectRatio: base?.aspectRatio ?? tpl.defaultAspectRatio,
      supportsCouplesMode: resolvedCouplesMode,
      placementSupport: placement.placementSupport,
      defaultPlacementAction: placement.defaultPlacementAction,
      ...(annotations ? { annotations } : {}),
    });
  }

  merged.sort((a, b) => {
    const orderA = a.sortOrder ?? 9999;
    const orderB = b.sortOrder ?? 9999;
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    return a.name.localeCompare(b.name);
  });

  return merged;
}

export function buildImagePrompt(
  templateId: string,
  variationIndex = 0
): { prompt: string; negativePrompt: string } {
  const template = getTemplateById(templateId) ?? RETRO_TEMPLATES[0];
  const modifier =
    SELFIE_PACK_VARIATIONS[variationIndex % SELFIE_PACK_VARIATIONS.length];

  return {
    prompt: `${template.imagePrompt} Camera framing: ${modifier}. Preserve the exact facial identity, skin tone, and hair of the reference person.`,
    negativePrompt: template.negativePrompt,
  };
}

export function buildVideoPrompt(templateId: string): string {
  const template = getTemplateById(templateId) ?? RETRO_TEMPLATES[0];
  return template.videoMotionPrompt;
}
