import { GoogleGenAI } from "@google/genai";
import {
  type CharacterPlacementAction,
  type CharacterSlot,
  type DetectedFaceAnnotation,
  type FaceBoundingBox,
  type OutputType,
  type PromptDirectorDebugTrace,
  type ResolvedCharacterSlot,
  type RetroTemplate,
  type TargetAspectRatio,
  type TemplateAssetAnnotation,
} from "@retro-studio/shared";
import { z } from "zod";
import { workerConfig } from "../config";
import { DIRECTOR_SYSTEM_PROMPT } from "../prompts/directorSystemPrompt";
import { serializeDebugError } from "./debugTrace";

const NormalizedFaceBoxSchema = z.object({
  ymin: z.number().min(0).max(1000),
  xmin: z.number().min(0).max(1000),
  ymax: z.number().min(0).max(1000),
  xmax: z.number().min(0).max(1000),
});

const GeminiDirectorOutputSchema = z.object({
  validUpload: z.boolean(),
  rejectionReason: z.string().nullable(),
  resolvedSlot: z.enum(["solo", "male_lead", "female_lead", "duo_both"]),
  selfie1FaceBox: NormalizedFaceBoxSchema.nullable().optional(),
  selfie2FaceBox: NormalizedFaceBoxSchema.nullable().optional(),
  baseEditPrompt: z.string(),
  fluxPrompts: z.array(z.string()).min(1).max(3).optional(),
  sunglassesTargetClause: z.string().nullable().optional(),
  klingPrompt: z.string().nullable(),
  klingPrompts: z.array(z.string()).min(1).max(3).nullable().optional(),
});

type GeminiDirectorOutput = z.infer<typeof GeminiDirectorOutputSchema>;

export const PromptDirectorResultSchema = z.object({
  validUpload: z.boolean(),
  rejectionReason: z.string().nullable(),
  resolvedSlot: z.enum(["solo", "male_lead", "female_lead", "duo_both"]),
  selfie1FaceBox: NormalizedFaceBoxSchema.nullable().optional(),
  selfie2FaceBox: NormalizedFaceBoxSchema.nullable().optional(),
  baseEditPrompt: z.string().optional(),
  sunglassesTargetClause: z.string().nullable().optional(),
  fluxPrompts: z.array(z.string()).min(1).max(3),
  styleEditPrompts: z.array(z.string()).length(4).optional(),
  klingPrompt: z.string().nullable(),
  klingPrompts: z.array(z.string()).min(1).max(3).optional(),
});

export type PromptDirectorResult = z.infer<typeof PromptDirectorResultSchema>;

export interface PromptDirectorInput {
  template: RetroTemplate;
  outputType: OutputType;
  requestedSlot: CharacterSlot;
  placementAction?: CharacterPlacementAction;
  selectedFaceIds?: string[];
  targetAspectRatio: TargetAspectRatio;
  baseAnnotation?: TemplateAssetAnnotation;
  templateBaseBuffer?: Buffer;
  destinationAnnotation?: TemplateAssetAnnotation;
  selfie1Buffer?: Buffer;
  selfie2Buffer?: Buffer;
  hasSecondSelfie: boolean;
}

export interface FaceScaleMetrics {
  headHeightPct: number;
  eyeLinePct: number;
}

export interface EnrichedDetectedFace extends DetectedFaceAnnotation {
  headHeightPct: number;
  eyeLinePct: number;
}

export function computeFaceScaleMetrics(
  box: FaceBoundingBox
): FaceScaleMetrics {
  const heightSpan = Math.max(0, box.ymax - box.ymin);
  const headHeightPct = Math.round((heightSpan / 10) * 10) / 10;
  const eyeLinePct =
    Math.round(((box.ymin + heightSpan * 0.42) / 10) * 10) / 10;
  return { headHeightPct, eyeLinePct };
}

function enrichFaceWithScale(
  face: DetectedFaceAnnotation
): EnrichedDetectedFace {
  return {
    ...face,
    ...computeFaceScaleMetrics(face.box),
  };
}

function resolveTargetAndFrozenFaces(
  detectedFaces: DetectedFaceAnnotation[],
  selectedFaceIds: string[] | undefined,
  effectivePlacement: CharacterPlacementAction,
  hasSecondSelfie: boolean
): {
  targetFaces: DetectedFaceAnnotation[];
  frozenFaces: DetectedFaceAnnotation[];
} {
  if (detectedFaces.length === 0) {
    return { targetFaces: [], frozenFaces: [] };
  }

  if (effectivePlacement === "add") {
    return { targetFaces: [], frozenFaces: detectedFaces };
  }

  const faceById = new Map(detectedFaces.map((face) => [face.faceId, face]));
  let orderedTargets: DetectedFaceAnnotation[] = [];

  if (selectedFaceIds && selectedFaceIds.length > 0) {
    orderedTargets = selectedFaceIds
      .map((id) => faceById.get(id))
      .filter((face): face is DetectedFaceAnnotation => Boolean(face));
  }

  const maxTargets = hasSecondSelfie ? 2 : 1;
  if (orderedTargets.length === 0) {
    orderedTargets = detectedFaces.slice(
      0,
      Math.min(maxTargets, detectedFaces.length)
    );
  } else {
    orderedTargets = orderedTargets.slice(0, maxTargets);
  }

  const targetIdSet = new Set(orderedTargets.map((face) => face.faceId));
  const frozenFaces = detectedFaces.filter(
    (face) => !targetIdSet.has(face.faceId)
  );

  return { targetFaces: orderedTargets, frozenFaces };
}

function countToWords(count: number): string {
  const words: Record<number, string> = {
    0: "zero",
    1: "one",
    2: "two",
    3: "three",
    4: "four",
    5: "five",
    6: "six",
    7: "seven",
    8: "eight",
  };
  return words[count] ?? String(count);
}

function buildPlacementDirective(params: {
  effectivePlacement: CharacterPlacementAction;
  hasSecondSelfie: boolean;
  baseCharacterCount: number;
  targetFaces: EnrichedDetectedFace[];
  frozenFaces: EnrichedDetectedFace[];
  baseAnnotation?: TemplateAssetAnnotation;
}): string {
  const {
    effectivePlacement,
    hasSecondSelfie,
    baseCharacterCount,
    targetFaces,
    frozenFaces,
    baseAnnotation,
  } = params;

  const wardrobeHint =
    baseAnnotation?.wardrobeStyle || "natural attire fitting the scene";
  const cameraHint = baseAnnotation?.cameraGeometry
    ? `${baseAnnotation.cameraGeometry.shotType} (${baseAnnotation.cameraGeometry.lensFeel}, ${baseAnnotation.cameraGeometry.cameraAngle})`
    : "the base camera framing and lens feel";

  if (effectivePlacement === "add") {
    const addedCount = hasSecondSelfie ? 2 : 1;
    const totalCount = baseCharacterCount + addedCount;

    if (baseCharacterCount === 0) {
      return hasSecondSelfie
        ? `CHARACTER ADDITION (2 PEOPLE INTO BASE SCENERY -> 2 PEOPLE TOTAL): Use the exact background from @image1 (${cameraHint}). Add the person from @image2 and the person from @image3 in dedicated sentences, preserving each person's exact face, skin tone and features, hairstyle, notable facial hair, and actual visible headwear/outfit (falling back to ${wardrobeHint} only for head-only crops or period/costume worlds), together naturally with consistent lighting and color across everyone, natural skin texture, and everyone fully in frame.`
        : `CHARACTER ADDITION (1 PERSON INTO BASE SCENERY -> 1 PERSON TOTAL): Use the exact background from @image1 (${cameraHint}). Add the person from @image2 preserving their exact face, skin tone and features, hairstyle, notable facial hair, and actual visible headwear/outfit (falling back to ${wardrobeHint} only for head-only crops or period/costume worlds), with consistent lighting and color, natural skin texture, and fully in frame.`;
    }

    const originalCastList =
      frozenFaces.length > 0
        ? ` Original subjects from @image1 to include with their exact faces, hairstyles and outfits: ${frozenFaces
            .map(
              (face) =>
                `${face.label} (wearing ${face.clothing}, ${face.poseAndExpression})`
            )
            .join("; ")}.`
        : "";

    return hasSecondSelfie
      ? `CHARACTER ADDITION (COUPLES -> ${baseCharacterCount} ORIGINAL + 2 ADDED = ${totalCount} FRIENDS/PEOPLE TOTAL): Use the exact background from @image1 (${cameraHint}). Include all ${baseCharacterCount} original subjects from @image1 with their exact faces, hairstyles and outfits. Write a dedicated sentence adding the person from @image2 and a separate dedicated sentence adding the person from @image3, preserving each person's exact face, skin tone and features, hairstyle, notable facial hair, and actual visible headwear/outfit (falling back to ${wardrobeHint} only for head-only crops or period/costume worlds). Bring all ${totalCount} people close together in a natural candid group pose (arms around each other's shoulders, laughing and smiling genuinely, relaxed candid friendship energy) with consistent lighting and color across everyone, natural skin texture, and everyone fully in frame.${originalCastList}`
      : `CHARACTER ADDITION (SOLO -> ${baseCharacterCount} ORIGINAL + 1 ADDED = ${totalCount} FRIENDS/PEOPLE TOTAL): Use the exact background from @image1 (${cameraHint}). Include all ${baseCharacterCount} original subjects from @image1 with their exact faces, hairstyles and outfits. Write a dedicated sentence adding the person from @image2, preserving their exact face, skin tone and features, hairstyle, notable facial hair, and actual visible headwear/outfit (falling back to ${wardrobeHint} only for head-only crops or period/costume worlds). Bring all ${totalCount} people close together in a natural candid group pose (arms around each other's shoulders, laughing and smiling genuinely, relaxed candid friendship energy) with consistent lighting and color across everyone, natural skin texture, and everyone fully in frame.${originalCastList}`;
  }

  if (targetFaces.length > 0) {
    const frozenSummary =
      frozenFaces.length === 0
        ? "This is a single-subject frame; use the exact background and framing from @image1."
        : `Include all ${frozenFaces.length} other subject${frozenFaces.length === 1 ? "" : "s"} from @image1 with their exact faces, hairstyles and outfits: ${frozenFaces
            .map(
              (face) =>
                `${face.label} (${face.position}, wearing ${face.clothing}, ${face.poseAndExpression})`
            )
            .join("; ")}.`;

    if (hasSecondSelfie && targetFaces.length >= 2) {
      const f1 = targetFaces[0];
      const f2 = targetFaces[1];
      return `CHARACTER REPLACEMENT (COUPLES DUO): Replace ${f1.label} (${f1.position}, wearing ${f1.clothing}, pose: ${f1.poseAndExpression}, exposed skin: ${f1.visibleSkinAreas.join(", ")}) with the person from @image2 and replace ${f2.label} (${f2.position}, wearing ${f2.clothing}, pose: ${f2.poseAndExpression}, exposed skin: ${f2.visibleSkinAreas.join(", ")}) with the person from @image3. Anchor each replacement with their exact face, hairstyle, notable facial hair, and natural skin tone across their listed exposed skin areas while keeping the poses and outfits from @image1 (or ${wardrobeHint} if cross-gender). ${frozenSummary}`;
    }

    const f1 = targetFaces[0];
    return `CHARACTER REPLACEMENT (SINGLE TARGET): Replace ${f1.label} (${f1.position}, wearing ${f1.clothing}, pose: ${f1.poseAndExpression}, exposed skin: ${f1.visibleSkinAreas.join(", ")}) with the person from @image2, anchored with their exact face, hairstyle, notable facial hair, and natural skin tone across their listed exposed skin areas while keeping the pose and outfit from @image1 (or ${wardrobeHint} if cross-gender). ${frozenSummary}`;
  }

  return !hasSecondSelfie
    ? `CHARACTER REPLACEMENT (SINGLE SLOT): Replace ONLY the resolved target subject from @image1 with the person from @image2 while keeping all other subjects, poses, outfits, and ${cameraHint} from @image1 intact.`
    : `CHARACTER REPLACEMENT (COUPLES DUO): Replace the two primary leads from @image1 with the people from @image2 and @image3 while keeping any remaining subjects and ${cameraHint} from @image1 intact.`;
}

const LAZY_SHORTHAND_PATTERN =
  /same as (shot|prompt)\s*1|keep all above|as described above|from shot\s*1/i;

function isIndependentShotPromptValid(params: {
  candidate: string | undefined;
  shot1: string;
  templateHasR2Master: boolean;
  resolvedSlot: ResolvedCharacterSlot;
}): boolean {
  const text = params.candidate?.trim();
  if (!text) {
    return false;
  }
  if (text.length < Math.floor(params.shot1.length * 0.65)) {
    return false;
  }
  if (LAZY_SHORTHAND_PATTERN.test(text)) {
    return false;
  }

  const lower = text.toLowerCase();
  const hasRef1 = lower.includes("@image1") || lower.includes("first image");
  const hasRef2 = lower.includes("@image2") || lower.includes("second image");
  const hasRef3 = lower.includes("@image3") || lower.includes("third image");
  if (params.templateHasR2Master) {
    if (!hasRef1 || !hasRef2) {
      return false;
    }
    if (params.resolvedSlot === "duo_both" && !hasRef3) {
      return false;
    }
  } else {
    if (!hasRef1) {
      return false;
    }
    if (params.resolvedSlot === "duo_both" && !hasRef2) {
      return false;
    }
  }

  return true;
}

function buildIndependentEditionFallback(
  shot1: string,
  edition: "golden_sunset" | "night_time"
): string {
  if (edition === "golden_sunset") {
    return `${shot1} Theme override: golden sunset theme — shift the sky and entire scene to a warm golden-orange sunset, bathing the background and everyone in rich golden sunset light with soft amber rim highlights and consistent warm sunset color across everyone.`;
  }
  return `${shot1} Theme override: night time shot — set the entire scene at night under a dark night sky with glowing ambient background, architectural, vehicle, and city lights, and consistent natural night-time lighting and color across everyone.`;
}

function buildFallbackVideoPrompts(params: {
  outputType: Exclude<OutputType, "selfie_pack">;
  resolvedSlot: ResolvedCharacterSlot;
  templateHasDestinationR2: boolean;
}): string[] {
  const { outputType, resolvedSlot, templateHasDestinationR2 } = params;
  const isDuo = resolvedSlot === "duo_both";

  const worldAIdRef = isDuo ? "Image 2 and Image 3" : "Image 2";
  const worldBIdRef = templateHasDestinationR2
    ? isDuo
      ? "Image 3 and Image 4"
      : "Image 3"
    : worldAIdRef;

  const buildIdentityBullet = (refLabel: string) =>
    isDuo
      ? `- ${refLabel} are the ground-truth facial identity references for the two main protagonists in Image 1: strictly preserve each person's exact facial structure, eyes, nose, skin tone, and hairstyle from ${refLabel} across every single shot with zero face morphing. Completely ignore and discard the backgrounds of ${refLabel}.`
      : `- ${refLabel} is the ground-truth facial identity reference for the main protagonist in Image 1: strictly preserve their exact facial structure, eyes, nose, skin tone, and hairstyle from ${refLabel} across every single shot with zero face morphing. Completely ignore and discard the background of ${refLabel}.`;

  const image1OpeningBullet = `- Image 1 provides the opening scene setting, ${isDuo ? "both protagonists' outfits" : "the protagonist's outfit"} (carried consistently across all shots, keeping any logos or text intact), and the outgoing friends standing in the group: keep all outgoing friends' exact faces, hairstyles, and clothes unchanged, and note that the opening setting and outgoing friends appear in Shot 1 ONLY and never reappear in Shot 2 or Shot 3.`;
  const image2DestBullet = `- Image 2 provides the destination world setting, lighting, and welcoming friends, appearing ONLY after the smooth fade transition (Shots 2-3): render them as completely photorealistic real-life humans matching Shot 1's live-action camera realism, with open, empty hands raised in relaxed welcoming gestures and zero floating text, watermarks, or logos.`;

  if (outputType === "video_5s") {
    return [
      [
        "5 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots.",
        "",
        "REFERENCES:",
        buildIdentityBullet(worldAIdRef),
        image1OpeningBullet,
        "",
        `Shot 1 (0-3s): Starting directly from the exact framing of Image 1. ${isDuo ? "The two protagonists" : "The protagonist"} (matching the exact ${isDuo ? "faces" : "face"} of ${worldAIdRef} and ${isDuo ? "outfits" : "outfit"} of Image 1) ${isDuo ? "lower any selfie arm, share warm smiles and brief goodbye waves with the remaining friends from Image 1, and walk forward past the camera" : "lowers any selfie arm, shares warm smiles and brief goodbye waves with the remaining friends from Image 1, and walks forward past the camera"} while the friends stay behind smiling and waving goodbye.`,
        "",
        "Shot 2 (3-5s): Smooth cinematic pan and tilt upward past the waving friends into the open sky as a helicopter glides across overhead.",
        "",
        "Audio: Warm nostalgic sunset ambience, gentle footsteps, and a soft uplifting acoustic swell.",
      ].join("\n"),
    ];
  }

  if (outputType === "video_10s") {
    if (templateHasDestinationR2) {
      return [
        [
          "10 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots.",
          "",
          "REFERENCES:",
          buildIdentityBullet(worldBIdRef),
          image1OpeningBullet,
          image2DestBullet,
          "",
          `Shot 1 (0-3.5s): Starting directly from the exact framing of Image 1. ${isDuo ? "The two protagonists" : "The protagonist"} (matching the exact ${isDuo ? "faces" : "face"} of ${worldBIdRef} and ${isDuo ? "outfits" : "outfit"} of Image 1) ${isDuo ? "lower any selfie arm, exchange warm smiles and brief, genuine goodbye waves with the outgoing friends from Image 1, and turn to step away from the group" : "lowers any selfie arm, exchanges warm smiles and brief, genuine goodbye waves with the outgoing friends from Image 1, and turns to step away from the group"} as the scene ends with a smooth cross-fade transition out of the opening setting. All faces stay sharp, natural, and consistent.`,
          "",
          `Shot 2 (3.5-6.5s): Smooth fade transition into a brand new scene: the destination world of Image 2. The opening setting and all outgoing friends from Image 1 are completely gone and do not appear anywhere in this shot or the next. Smooth medium tracking shot as ${isDuo ? "the two protagonists walk confidently forward into the setting and natural lighting of Image 2 (faces matching " + worldBIdRef + " identically, outfits matching Image 1 identically)" : "the protagonist walks confidently forward into the setting and natural lighting of Image 2 (face matching " + worldBIdRef + " identically, outfit matching Image 1 identically)"}, looking ahead toward their new chapter.`,
          "",
          `Shot 3 (6.5-10s): Continuing seamlessly inside the destination world of Image 2 with zero characters from Image 1. Smooth medium front shot of ${isDuo ? "the two protagonists" : "the protagonist"} (${isDuo ? "faces matching " + worldBIdRef + " identically and outfits matching Image 1 identically" : "face matching " + worldBIdRef + " identically and outfit matching Image 1 identically"}) under the natural light of Image 2. The photorealistic welcoming characters from Image 2 smile warmly with relaxed, open, empty hands, stepping forward to greet and welcome ${isDuo ? "them" : "the protagonist"} with a friendly wave and fist bump into their new world.`,
          "",
          "Audio: Warm nostalgic sunset ambience and gentle footsteps transitioning smoothly into upbeat, atmospheric twilight synth pads and coastal breeze.",
        ].join("\n"),
      ];
    }
    return [
      [
        "10 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots.",
        "",
        "REFERENCES:",
        buildIdentityBullet(worldAIdRef),
        image1OpeningBullet,
        "",
        `Shot 1 (0-3.5s): Starting directly from the exact framing of Image 1. ${isDuo ? "The two protagonists" : "The protagonist"} (matching the exact ${isDuo ? "faces" : "face"} of ${worldAIdRef} and ${isDuo ? "outfits" : "outfit"} of Image 1) exchange warm smiles and brief, genuine goodbye waves with the remaining friends from Image 1 and turn to step away as the scene closes with a smooth fade transition.`,
        "",
        `Shot 2 (3.5-7s): Smooth fade transition to a clean medium tracking shot as ${isDuo ? "the two protagonists walk confidently forward alone toward the horizon" : "the protagonist walks confidently forward alone toward the horizon"}; none of the outgoing friends from Image 1 appear in this shot or the next.`,
        "",
        "Shot 3 (7-10s): Smooth cinematic camera tilt upward into the open sky and wide horizon as a helicopter glides across overhead.",
        "",
        "Audio: Warm nostalgic sunset ambience, gentle footsteps, and an atmospheric cinematic swell.",
      ].join("\n"),
    ];
  }

  // video_30s — 3 chained 10-second acts
  const act1 = [
    "10 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots.",
    "",
    "REFERENCES:",
    buildIdentityBullet(worldAIdRef),
    image1OpeningBullet,
    "",
    `Shot 1 (0-4s): Starting directly from the exact framing of Image 1, ${isDuo ? "the two protagonists" : "the protagonist"} (matching ${worldAIdRef}) share one final nostalgic hangout moment with the friends from Image 1—warm smiles, brief goodbye waves, quick fist bumps, and shoulder pats—before turning to step away as the scene ends with a smooth cross-fade transition out of the group.`,
    "",
    `Shot 2 (4-7s): Smooth fade transition to a clean medium tracking shot as ${isDuo ? "the two protagonists walk confidently forward alone toward the horizon" : "the protagonist walks confidently forward alone toward the horizon"}; none of the outgoing friends from Image 1 appear in this shot or the next.`,
    "",
    "Shot 3 (7-10s): Smooth cinematic tilt upward into the open sky as a helicopter glides past, ending on a clean open-sky frame.",
    "",
    "Audio: Warm nostalgic sunset ambience, lighthearted farewell laughter, and gentle footsteps.",
  ].join("\n");

  if (templateHasDestinationR2) {
    const act2 = [
      "10 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots.",
      "",
      "REFERENCES:",
      buildIdentityBullet(worldBIdRef),
      "- Image 1 provides the opening open-sky transition frame continuing directly from Act 1.",
      image2DestBullet,
      "",
      "Shot 1 (0-3.5s): Starting seamlessly from the open-sky frame of Image 1, the camera tilts smoothly downward to reveal the vibrant destination world of Image 2.",
      "",
      `Shot 2 (3.5-6.5s): Smooth medium tracking shot as ${isDuo ? "the two protagonists" : "the protagonist"} (matching the exact ${isDuo ? "faces" : "face"} of ${worldBIdRef}) walk confidently forward into the setting of Image 2 under its signature lighting.`,
      "",
      `Shot 3 (6.5-10s): The photorealistic welcoming characters from Image 2 spot ${isDuo ? "the arriving couple" : "the arriving protagonist"}, stepping forward warmly with relaxed, open, empty hands, friendly waves, and fist bumps into their new world.`,
      "",
      "Audio: Soft rushing breeze transitioning smoothly into upbeat, atmospheric twilight synth pads and warm greeting energy.",
    ].join("\n");
    const act3 = [
      "10 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots.",
      "",
      "REFERENCES:",
      buildIdentityBullet(worldBIdRef),
      "- Image 1 provides the opening welcome frame continuing directly from Act 2 inside the destination world.",
      image2DestBullet,
      "",
      `Shot 1 (0-4s): Continuing seamlessly from Image 1 inside Image 2, ${isDuo ? "the two protagonists" : "the protagonist"} (matching ${worldBIdRef}) and the photorealistic destination characters celebrate together with genuine laughter and camaraderie.`,
      "",
      "Shot 2 (4-7s): Medium group shot capturing relaxed smiles, high-fives, and natural friendship energy under Image 2's lighting.",
      "",
      "Shot 3 (7-10s): Slow cinematic pullback and crane-up revealing the wider destination skyline and horizon of Image 2 as the new chapter begins.",
      "",
      "Audio: Upbeat atmospheric twilight synth pads, warm celebratory laughter, and gentle coastal breeze.",
    ].join("\n");
    return [act1, act2, act3];
  }

  const act2Fallback = [
    "10 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots.",
    "",
    "REFERENCES:",
    buildIdentityBullet(worldAIdRef),
    "- Image 1 provides the opening transition frame continuing directly from Act 1.",
    "",
    `Shot 1 (0-5s): Starting seamlessly from the open-sky frame of Image 1, the camera tilts smoothly downward to reveal a golden-hour overlook as ${isDuo ? "the two protagonists" : "the protagonist"} (matching ${worldAIdRef}) walk forward in high spirits.`,
    "",
    `Shot 2 (5-10s): Warm sunset light washes across the skyline as ${isDuo ? "they share a joyful celebratory laugh together" : "the protagonist pauses with a confident celebratory smile"}.`,
    "",
    "Audio: Golden-hour breeze and an uplifting warm synth progression.",
  ].join("\n");
  const act3Fallback = [
    "10 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots.",
    "",
    "REFERENCES:",
    buildIdentityBullet(worldAIdRef),
    "- Image 1 provides the opening twilight frame continuing directly from Act 2.",
    "",
    `Shot 1 (0-6s): Continuing seamlessly from Image 1, ${isDuo ? "the two protagonists" : "the protagonist"} (matching ${worldAIdRef}) celebrate the close of the era with relaxed candid energy under glowing twilight skies.`,
    "",
    "Shot 2 (6-10s): Slow cinematic crane-out pulling back over the illuminated skyline and palm-lined horizon to close the farewell.",
    "",
    "Audio: Warm glowing twilight synth progression and gentle coastal breeze.",
  ].join("\n");
  return [act1, act2Fallback, act3Fallback];
}

/**
 * Deterministic guardrail preventing `Image 2` / `Image 3` index collisions when a
 * destination reference image is attached (`Image 1` = hero/prev frame, `Image 2` =
 * destination world, `Image 3` = primary customer selfie, `Image 4` = second customer
 * selfie in duo mode).
 */
export function enforceVideoReferenceIndices(params: {
  prompt: string;
  hasDestination: boolean;
  isDuo: boolean;
}): string {
  const { prompt, hasDestination, isDuo } = params;
  if (!hasDestination) {
    return prompt;
  }

  const missingExpectedIdentityIndex = isDuo
    ? !/\bImage\s*4\b/i.test(prompt)
    : !/\bImage\s*3\b/i.test(prompt);

  if (!missingExpectedIdentityIndex) {
    return prompt.replace(/\bImage\s*2\s*\(destination\)/gi, "Image 2");
  }

  const lines = prompt.split("\n");
  const repairedLines = lines.map((line) => {
    const isIdentityBullet =
      /ground-truth\s+facial\s+identity|discard\s+the\s+backgrounds?/i.test(line) &&
      !/^\s*-\s*Image\s*2\s*\(?destination\)?/i.test(line);

    if (isIdentityBullet) {
      if (isDuo) {
        return line
          .replace(/\bImage\s*3\b/gi, "__IMG4__")
          .replace(/\bImage\s*2\b/gi, "Image 3")
          .replace(/__IMG4__/g, "Image 4");
      }
      return line.replace(/\bImage\s*2\b/gi, "Image 3");
    }

    const isDestinationBullet =
      /^\s*-\s*Image\s*2\b/i.test(line) &&
      /destination|welcoming/i.test(line);
    if (isDestinationBullet) {
      return line.replace(/\bImage\s*2\s*\(destination\)/gi, "Image 2");
    }

    let updated = line.replace(/\bImage\s*2\s*\(destination\)/gi, "Image 2");
    if (isDuo) {
      updated = updated.replace(
        /\bImage\s*2\s+and\s+Image\s*3\b/gi,
        "Image 3 and Image 4"
      );
    } else {
      updated = updated
        .replace(
          /(\b(?:exact\s+)?faces?\s+(?:of|from)\s+)Image\s*2\b/gi,
          "$1Image 3"
        )
        .replace(
          /(\bmatch(?:es|ing)?\s+(?:the\s+exact\s+faces?\s+of\s+)?)Image\s*2\b/gi,
          "$1Image 3"
        )
        .replace(/(\bprofiles?\s+matching\s+)Image\s*2\b/gi, "$1Image 3")
        .replace(/(\bbackgrounds?\s+of\s+)Image\s*2\b/gi, "$1Image 3")
        .replace(
          /(\bfrom\s+)Image\s*2(\s+across\s+every\s+single\s+shot\b)/gi,
          "$1Image 3$2"
        );
    }
    return updated;
  });

  const repaired = repairedLines.join("\n");
  console.warn(
    `[promptDirector] Repaired missing customer identity reference index (${isDuo ? "Image 3/4" : "Image 3"}) in destination video prompt.`
  );
  return repaired;
}

export function assembleDirectorResult(params: {
  raw: GeminiDirectorOutput;
  outputType: OutputType;
  fallbackMotionPrompt: string;
  templateHasR2Master: boolean;
  templateHasDestinationR2?: boolean;
}): PromptDirectorResult {
  const {
    raw,
    outputType,
    fallbackMotionPrompt,
    templateHasR2Master,
    templateHasDestinationR2 = false,
  } = params;

  if (!raw.validUpload) {
    return PromptDirectorResultSchema.parse({
      validUpload: false,
      rejectionReason:
        raw.rejectionReason ||
        "Uploaded photo could not be verified. Please upload a clear front-facing portrait.",
      resolvedSlot: raw.resolvedSlot,
      selfie1FaceBox: raw.selfie1FaceBox ?? null,
      selfie2FaceBox: raw.selfie2FaceBox ?? null,
      baseEditPrompt: raw.baseEditPrompt || "invalid upload placeholder",
      sunglassesTargetClause: null,
      fluxPrompts: ["invalid upload placeholder"],
      klingPrompt: null,
    });
  }

  const shot1 = (raw.fluxPrompts?.[0]?.trim() || raw.baseEditPrompt).trim();
  const sunglassesTargetClause = raw.sunglassesTargetClause?.trim() || null;

  if (outputType === "selfie_pack") {
    const rawShot2 = raw.fluxPrompts?.[1];
    const rawShot3 = raw.fluxPrompts?.[2];

    const shot2 = isIndependentShotPromptValid({
      candidate: rawShot2,
      shot1,
      templateHasR2Master,
      resolvedSlot: raw.resolvedSlot,
    })
      ? rawShot2!.trim()
      : buildIndependentEditionFallback(shot1, "golden_sunset");

    const shot3 = isIndependentShotPromptValid({
      candidate: rawShot3,
      shot1,
      templateHasR2Master,
      resolvedSlot: raw.resolvedSlot,
    })
      ? rawShot3!.trim()
      : buildIndependentEditionFallback(shot1, "night_time");

    return PromptDirectorResultSchema.parse({
      validUpload: true,
      rejectionReason: null,
      resolvedSlot: raw.resolvedSlot,
      selfie1FaceBox: raw.selfie1FaceBox ?? null,
      selfie2FaceBox: raw.selfie2FaceBox ?? null,
      baseEditPrompt: shot1,
      sunglassesTargetClause,
      fluxPrompts: [shot1, shot2, shot3],
      klingPrompt: null,
    });
  }

  const fallbackVideoPrompts = buildFallbackVideoPrompts({
    outputType,
    resolvedSlot: raw.resolvedSlot,
    templateHasDestinationR2:
      outputType === "video_5s" ? false : templateHasDestinationR2,
  });

  const rawVideoList = (raw.klingPrompts ?? [])
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !LAZY_SHORTHAND_PATTERN.test(p));

  const isDuoVideo = raw.resolvedSlot === "duo_both";
  let resolvedKlingPrompts: string[];
  if (outputType === "video_30s") {
    const act1 =
      rawVideoList[0] || raw.klingPrompt?.trim() || fallbackVideoPrompts[0];
    const act2 = enforceVideoReferenceIndices({
      prompt: rawVideoList[1] || fallbackVideoPrompts[1],
      hasDestination: templateHasDestinationR2,
      isDuo: isDuoVideo,
    });
    const act3 = enforceVideoReferenceIndices({
      prompt: rawVideoList[2] || fallbackVideoPrompts[2],
      hasDestination: templateHasDestinationR2,
      isDuo: isDuoVideo,
    });
    resolvedKlingPrompts = [act1, act2, act3];
  } else {
    const singlePrompt = enforceVideoReferenceIndices({
      prompt:
        rawVideoList[0] ||
        raw.klingPrompt?.trim() ||
        fallbackVideoPrompts[0] ||
        fallbackMotionPrompt,
      hasDestination: outputType === "video_10s" && templateHasDestinationR2,
      isDuo: isDuoVideo,
    });
    resolvedKlingPrompts = [singlePrompt];
  }

  return PromptDirectorResultSchema.parse({
    validUpload: true,
    rejectionReason: null,
    resolvedSlot: raw.resolvedSlot,
    selfie1FaceBox: raw.selfie1FaceBox ?? null,
    selfie2FaceBox: raw.selfie2FaceBox ?? null,
    baseEditPrompt: shot1,
    sunglassesTargetClause,
    fluxPrompts: [shot1],
    klingPrompt: resolvedKlingPrompts[0],
    klingPrompts: resolvedKlingPrompts,
  });
}

function resolveMockSlot(
  requestedSlot: CharacterSlot,
  hasSecondSelfie: boolean,
  baseAnnotation?: TemplateAssetAnnotation
): PromptDirectorResult["resolvedSlot"] {
  if (hasSecondSelfie || requestedSlot === "duo_both") {
    return "duo_both";
  }
  if (
    requestedSlot === "solo" ||
    requestedSlot === "male_lead" ||
    requestedSlot === "female_lead"
  ) {
    return requestedSlot;
  }
  const firstSlot = baseAnnotation?.replaceableSlots[0]?.slotId;
  return firstSlot ?? "solo";
}

function buildMockDirectorResult(
  input: PromptDirectorInput
): PromptDirectorResult {
  const resolvedSlot = resolveMockSlot(
    input.requestedSlot,
    input.hasSecondSelfie,
    input.baseAnnotation
  );

  const hasMaster = Boolean(input.baseAnnotation?.r2Url);
  const hasDest = Boolean(input.destinationAnnotation?.r2Url);
  const effectivePlacement: CharacterPlacementAction =
    input.placementAction ??
    (input.baseAnnotation?.mode === "group_insert" ? "add" : "replace");
  const isGroupInsert = effectivePlacement === "add";
  const isPhotorealistic =
    !input.baseAnnotation || input.baseAnnotation.style === "photorealistic";
  const baseScene =
    input.baseAnnotation?.sceneSummary || input.template.imagePrompt;
  const lensFeel =
    input.baseAnnotation?.cameraGeometry?.lensFeel ||
    "natural handheld camera perspective";

  const detectedFaces = input.baseAnnotation?.detectedFaces ?? [];
  const baseCharacterCount =
    detectedFaces.length > 0
      ? detectedFaces.length
      : (input.baseAnnotation?.replaceableSlots.length ?? 0);
  const { targetFaces, frozenFaces } = resolveTargetAndFrozenFaces(
    detectedFaces,
    input.selectedFaceIds,
    effectivePlacement,
    input.hasSecondSelfie
  );
  const enrichedFrozen = frozenFaces.map(enrichFaceWithScale);
  const enrichedTargets = targetFaces.map(enrichFaceWithScale);

  const addedCount = resolvedSlot === "duo_both" ? 2 : 1;
  const totalCount = isGroupInsert
    ? baseCharacterCount + addedCount
    : Math.max(1, baseCharacterCount);
  const totalWord = countToWords(totalCount);
  const personWord = totalCount === 1 ? "friend" : "friends";
  const isSelfieScene =
    lensFeel.toLowerCase().includes("selfie") ||
    baseScene.toLowerCase().includes("selfie");
  const cameraPhrase = isPhotorealistic
    ? isSelfieScene
      ? "Photorealistic wide-angle smartphone selfie"
      : "Photorealistic 35mm candid photo"
    : "Stylized game-art illustration matching the exact brushwork and palette of @image1";

  const frozenCastDescriptions = enrichedFrozen
    .map((f) => `${f.label} in ${f.clothing}`)
    .join("; ");

  const includeFrozenSentence =
    enrichedFrozen.length > 0
      ? ` Include all ${countToWords(enrichedFrozen.length)} ${enrichedFrozen.length === 1 ? "person" : "people"} from @image1 with their exact faces, hairstyles and outfits: ${frozenCastDescriptions}.`
      : "";

  const buildPromptForLighting = (
    lightingVariant: "native" | "golden_sunset" | "night_time"
  ) => {
    const sceneWithLighting =
      lightingVariant === "golden_sunset"
        ? `${baseScene}, all bathed in a golden sunset theme with a warm glowing orange-amber sunset sky and rich golden sunset light across the scene`
        : lightingVariant === "night_time"
          ? `${baseScene}, captured as a night time shot under a dark night sky with glowing architectural, vehicle, and city lights`
          : baseScene;

    const lightingCohesion =
      lightingVariant === "golden_sunset"
        ? "consistent warm golden sunset lighting and color across everyone"
        : lightingVariant === "night_time"
          ? "consistent natural night-time lighting and color across everyone"
          : "consistent lighting and color across everyone";

    const closerSentence = isPhotorealistic
      ? `${cameraPhrase}, ${lightingCohesion}, natural skin texture, everyone fully in frame.`
      : `${cameraPhrase}, ${lightingCohesion}, cohesive painted texture, everyone fully in frame.`;

    const groupPoseSentence =
      totalCount > 1
        ? ` All ${totalWord} are close together, arms around each other's shoulders, laughing and smiling genuinely, peace signs and thumbs up, relaxed candid friendship energy.`
        : " Standing naturally in the scene with a relaxed, genuine expression and effortless candid energy.";

    if (!hasMaster) {
      return resolvedSlot === "duo_both"
        ? `Create a new, natural, jolly group ${isSelfieScene ? "selfie " : ""}photo of two friends. Use the exact background from @image1: ${sceneWithLighting}. Add the person from @image1 with their exact face, skin tone and features, wearing their visible outfit. Add the person from @image2 with their exact face, skin tone and features, wearing their visible outfit.${groupPoseSentence} ${closerSentence}`
        : `Create a new, natural, jolly ${isSelfieScene ? "selfie " : ""}photo of one person. Use the exact background from @image1: ${sceneWithLighting}. Feature the person from @image1 with their exact face, skin tone and features, wearing their visible outfit.${groupPoseSentence} ${closerSentence}`;
    }

    if (isGroupInsert) {
      const opening = isPhotorealistic
        ? `Create a new, natural, jolly group ${isSelfieScene ? "selfie " : ""}photo of ${totalWord} ${personWord}. Use the exact background from @image1: ${sceneWithLighting}.`
        : `Create a stylized game-art group scene of ${totalWord} ${personWord}. Use the exact background from @image1: ${sceneWithLighting}.`;

      const addSentence =
        resolvedSlot === "duo_both"
          ? ` Add the person from @image2 with their exact face, skin tone and features, wearing their visible outfit. Add the person from @image3 with their exact face, skin tone and features, wearing their visible outfit.`
          : ` Add the person from @image2 with their exact face, skin tone and features, wearing their visible outfit.`;

      return `${opening}${includeFrozenSentence}${addSentence}${groupPoseSentence} ${closerSentence}`;
    }

    if (resolvedSlot === "duo_both") {
      const opening = isPhotorealistic
        ? `Create a new, natural, jolly ${totalCount > 1 ? "group " : ""}${isSelfieScene ? "selfie " : ""}photo of ${totalWord} ${totalCount === 1 ? "person" : "friends"}. Use the exact background from @image1: ${sceneWithLighting}.`
        : `Create a stylized game-art scene of ${totalWord} ${totalCount === 1 ? "person" : "people"}. Use the exact background from @image1: ${sceneWithLighting}.`;

      const replaceSentence =
        enrichedTargets.length >= 2
          ? ` Replace ${enrichedTargets[0].label} (${enrichedTargets[0].position}, wearing ${enrichedTargets[0].clothing}) from @image1 with the person from @image2 with their exact face and natural skin tone across ${enrichedTargets[0].visibleSkinAreas.join(", ") || "face and neck"}, keeping the original outfit. Replace ${enrichedTargets[1].label} (${enrichedTargets[1].position}, wearing ${enrichedTargets[1].clothing}) from @image1 with the person from @image3 with their exact face and natural skin tone across ${enrichedTargets[1].visibleSkinAreas.join(", ") || "face and neck"}, keeping the original outfit.`
          : ` Replace the two primary subjects from @image1 with the person from @image2 and the person from @image3, preserving their exact faces, hairstyles, and natural skin tones while keeping the original poses and outfits.`;

      return `${opening}${includeFrozenSentence}${replaceSentence}${groupPoseSentence} ${closerSentence}`;
    }

    const opening = isPhotorealistic
      ? `Create a new, natural, jolly ${totalCount > 1 ? "group " : ""}${isSelfieScene ? "selfie " : ""}photo of ${totalWord} ${totalCount === 1 ? "person" : "friends"}. Use the exact background from @image1: ${sceneWithLighting}.`
      : `Create a stylized game-art scene of ${totalWord} ${totalCount === 1 ? "person" : "people"}. Use the exact background from @image1: ${sceneWithLighting}.`;

    const replaceSentence =
      enrichedTargets.length >= 1
        ? ` Replace ${enrichedTargets[0].label} (${enrichedTargets[0].position}, wearing ${enrichedTargets[0].clothing}) from @image1 with the person from @image2 with their exact face, hairstyle, and natural skin tone across ${enrichedTargets[0].visibleSkinAreas.join(", ") || "face and neck"}, keeping the original pose and outfit.`
        : ` Replace the ${resolvedSlot} subject from @image1 with the person from @image2 with their exact face, hairstyle, and natural skin tone, keeping the original pose and outfit.`;

    return `${opening}${includeFrozenSentence}${replaceSentence}${groupPoseSentence} ${closerSentence}`;
  };

  const baseEditPrompt = buildPromptForLighting("native");
  const mockFluxPrompts =
    input.outputType === "selfie_pack"
      ? [
          baseEditPrompt,
          buildPromptForLighting("golden_sunset"),
          buildPromptForLighting("night_time"),
        ]
      : [baseEditPrompt];

  let klingPrompt: string | null = null;
  let klingPrompts: string[] | null = null;
  if (input.outputType !== "selfie_pack") {
    const generatedActs = buildFallbackVideoPrompts({
      outputType: input.outputType,
      resolvedSlot,
      templateHasDestinationR2:
        input.outputType === "video_5s" ? false : hasDest,
    });
    klingPrompt = generatedActs[0] ?? null;
    klingPrompts = generatedActs;
  }

  return assembleDirectorResult({
    raw: {
      validUpload: true,
      rejectionReason: null,
      resolvedSlot,
      selfie1FaceBox: { ymin: 150, xmin: 300, ymax: 480, xmax: 650 },
      selfie2FaceBox:
        resolvedSlot === "duo_both"
          ? { ymin: 220, xmin: 310, ymax: 540, xmax: 630 }
          : null,
      baseEditPrompt,
      fluxPrompts: mockFluxPrompts,
      sunglassesTargetClause: null,
      klingPrompt,
      klingPrompts,
    },
    outputType: input.outputType,
    fallbackMotionPrompt: input.template.videoMotionPrompt,
    templateHasR2Master: hasMaster,
    templateHasDestinationR2:
      input.outputType === "video_5s" ? false : hasDest,
  });
}

export interface PromptDirectorWithTraceResult {
  result: PromptDirectorResult;
  trace: PromptDirectorDebugTrace;
}

export interface ErrorWithDirectorTrace extends Error {
  directorTrace?: PromptDirectorDebugTrace;
}

const DIRECTOR_TEMPERATURE = 0.3;

export async function directPrompts(
  input: PromptDirectorInput
): Promise<PromptDirectorResult> {
  const { result } = await directPromptsWithTrace(input);
  return result;
}

export async function directPromptsWithTrace(
  input: PromptDirectorInput
): Promise<PromptDirectorWithTraceResult> {
  const startMs = Date.now();
  const templateHasR2Master = Boolean(input.baseAnnotation?.r2Url);
  const rawTemplateHasDestinationR2 = Boolean(
    input.destinationAnnotation?.r2Url
  );
  const templateHasDestinationR2 =
    rawTemplateHasDestinationR2 && input.outputType !== "video_5s";

  const effectivePlacement: CharacterPlacementAction =
    input.placementAction ??
    (input.baseAnnotation?.mode === "group_insert" ? "add" : "replace");

  const detectedFaces = input.baseAnnotation?.detectedFaces ?? [];
  const baseCharacterCount =
    detectedFaces.length > 0
      ? detectedFaces.length
      : (input.baseAnnotation?.replaceableSlots.length ?? 0);
  const { targetFaces, frozenFaces } = resolveTargetAndFrozenFaces(
    detectedFaces,
    input.selectedFaceIds,
    effectivePlacement,
    input.hasSecondSelfie
  );

  const enrichedDetectedFaces = detectedFaces.map(enrichFaceWithScale);
  const enrichedTargetFaces = targetFaces.map(enrichFaceWithScale);
  const enrichedFrozenFaces = frozenFaces.map(enrichFaceWithScale);

  const placementDirective = buildPlacementDirective({
    effectivePlacement,
    hasSecondSelfie: input.hasSecondSelfie,
    baseCharacterCount,
    targetFaces: enrichedTargetFaces,
    frozenFaces: enrichedFrozenFaces,
    baseAnnotation: input.baseAnnotation,
  });

  const isAddMode = effectivePlacement === "add";
  const expectedTotalPeople = isAddMode
    ? baseCharacterCount + (input.hasSecondSelfie ? 2 : 1)
    : baseCharacterCount;

  const contextPayload: Record<string, unknown> = {
    templateId: input.template.id,
    templateName: input.template.name,
    outputType: input.outputType,
    placementAction: effectivePlacement,
    baseCharacterCount,
    expectedTotalPeople,
    selectedFaceIds: isAddMode ? [] : (input.selectedFaceIds ?? []),
    targetFaces: enrichedTargetFaces,
    frozenFaces: enrichedFrozenFaces,
    placementDirective,
    requestedSlot: input.requestedSlot,
    hasSecondSelfie: input.hasSecondSelfie,
    targetAspectRatio: input.targetAspectRatio,
    templateHasR2Master,
    templateHasVisualMasterAttached: Boolean(input.templateBaseBuffer),
    templateHasDestinationR2,
    videoReferenceIndexMap:
      input.outputType === "selfie_pack"
        ? null
        : input.outputType === "video_5s"
          ? {
              Image_1:
                "Step 1 generated hero image (opening setting, protagonist outfit, outgoing friends — Shot 1 ONLY)",
              Image_2:
                "Primary customer selfie (ground-truth facial identity reference)",
              ...(input.hasSecondSelfie
                ? {
                    Image_3:
                      "Second customer selfie (ground-truth facial identity reference)",
                  }
                : {}),
            }
          : input.outputType === "video_10s"
            ? templateHasDestinationR2
              ? {
                  Image_1:
                    "Step 1 generated hero image (opening setting & outgoing friends appear in Shot 1 ONLY; outfit carries across all shots)",
                  Image_2:
                    "Destination world scene & welcoming characters ONLY (NEVER use Image 2 for customer identity)",
                  Image_3:
                    "Primary customer selfie (ground-truth facial identity reference — NOT Image 2)",
                  ...(input.hasSecondSelfie
                    ? {
                        Image_4:
                          "Second customer selfie (ground-truth facial identity reference — NOT Image 3)",
                      }
                    : {}),
                }
              : {
                  Image_1:
                    "Step 1 generated hero image (opening setting & outgoing friends appear in Shot 1 ONLY; outfit carries across all shots)",
                  Image_2:
                    "Primary customer selfie (ground-truth facial identity reference)",
                  ...(input.hasSecondSelfie
                    ? {
                        Image_3:
                          "Second customer selfie (ground-truth facial identity reference)",
                      }
                    : {}),
                }
            : {
                act1: {
                  Image_1:
                    "Step 1 generated hero image (opening setting & outgoing friends appear in Shot 1 ONLY)",
                  Image_2:
                    "Primary customer selfie (ground-truth facial identity reference)",
                  ...(input.hasSecondSelfie
                    ? {
                        Image_3:
                          "Second customer selfie (ground-truth facial identity reference)",
                      }
                    : {}),
                },
                act2AndAct3: templateHasDestinationR2
                  ? {
                      Image_1: "Previous act end frame",
                      Image_2:
                        "Destination world scene & welcoming characters ONLY (NEVER use Image 2 for customer identity)",
                      Image_3:
                        "Primary customer selfie (ground-truth facial identity reference — NOT Image 2)",
                      ...(input.hasSecondSelfie
                        ? {
                            Image_4:
                              "Second customer selfie (ground-truth facial identity reference — NOT Image 3)",
                          }
                        : {}),
                    }
                  : {
                      Image_1: "Previous act end frame",
                      Image_2:
                        "Primary customer selfie (ground-truth facial identity reference)",
                      ...(input.hasSecondSelfie
                        ? {
                            Image_3:
                              "Second customer selfie (ground-truth facial identity reference)",
                          }
                        : {}),
                    },
              },
    baseAnnotation: input.baseAnnotation
      ? isAddMode
        ? {
            mode: "character_addition",
            style: input.baseAnnotation.style,
            lightingAndPalette: input.baseAnnotation.lightingAndPalette,
            cameraGeometry: input.baseAnnotation.cameraGeometry ?? null,
            insertionZones: input.baseAnnotation.insertionZones ?? [],
            canFitCoupleAddition:
              input.baseAnnotation.canFitCoupleAddition ?? null,
            wardrobeStyle: input.baseAnnotation.wardrobeStyle ?? null,
            existingCast: enrichedDetectedFaces,
            fixedElements: input.baseAnnotation.fixedElements,
            sceneSummary: input.baseAnnotation.sceneSummary,
          }
        : {
            mode: input.baseAnnotation.mode,
            style: input.baseAnnotation.style,
            lightingAndPalette: input.baseAnnotation.lightingAndPalette,
            cameraGeometry: input.baseAnnotation.cameraGeometry ?? null,
            insertionZones: input.baseAnnotation.insertionZones ?? [],
            canFitCoupleAddition:
              input.baseAnnotation.canFitCoupleAddition ?? null,
            wardrobeStyle: input.baseAnnotation.wardrobeStyle ?? null,
            replaceableSlots: input.baseAnnotation.replaceableSlots,
            detectedFaces: enrichedDetectedFaces,
            fixedElements: input.baseAnnotation.fixedElements,
            sceneSummary: input.baseAnnotation.sceneSummary,
          }
      : {
          fallbackSceneDescription: input.template.imagePrompt,
          fallbackMotionDescription: input.template.videoMotionPrompt,
        },
    destinationAnnotation:
      templateHasDestinationR2 && input.destinationAnnotation
        ? {
            mode: input.destinationAnnotation.mode,
            style: input.destinationAnnotation.style,
            lightingAndPalette: input.destinationAnnotation.lightingAndPalette,
            fixedElements: input.destinationAnnotation.fixedElements,
            sceneSummary: input.destinationAnnotation.sceneSummary,
          }
        : null,
  };

  const attachedImages: Array<{ role: string; mimeType: string; bytes: number }> =
    [];
  if (input.templateBaseBuffer && templateHasR2Master) {
    attachedImages.push({
      role: "template_master",
      mimeType: "image/webp",
      bytes: input.templateBaseBuffer.length,
    });
  }
  if (input.selfie1Buffer) {
    attachedImages.push({
      role: "selfie_1",
      mimeType: "image/webp",
      bytes: input.selfie1Buffer.length,
    });
  }
  if (input.selfie2Buffer) {
    attachedImages.push({
      role: "selfie_2",
      mimeType: "image/webp",
      bytes: input.selfie2Buffer.length,
    });
  }

  if (workerConfig.aiMockMode) {
    const mockResult = buildMockDirectorResult(input);
    return {
      result: mockResult,
      trace: {
        model: workerConfig.geminiDirectorModel,
        temperature: DIRECTOR_TEMPERATURE,
        mockMode: true,
        systemPrompt: DIRECTOR_SYSTEM_PROMPT,
        attachedImages,
        contextPayload,
        placementDirective,
        targetFaces,
        frozenFaces,
        rawResponseText: JSON.stringify(mockResult),
        parsedResult: mockResult,
        usageMetadata: null,
        latencyMs: Date.now() - startMs,
      },
    };
  }

  if (!workerConfig.geminiApiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Set GEMINI_API_KEY or enable AI_MOCK_MODE=true."
    );
  }

  if (!input.selfie1Buffer) {
    throw new Error(
      "Selfie 1 buffer is required for live Prompt Director inspection."
    );
  }

  const ai = new GoogleGenAI({ apiKey: workerConfig.geminiApiKey });

  const parts: Array<
    | { inlineData: { mimeType: string; data: string } }
    | { text: string }
  > = [];

  if (input.templateBaseBuffer && templateHasR2Master) {
    parts.push({
      text: "ATTACHED IMAGE A — TEMPLATE MASTER SCENE (@image1): Carefully inventory its concrete visible background details (spatial placement like left/right, architecture, stairs, pool, vehicles, road/guardrail, palm trees, generic hillside sign, skyline, sky details, and native lighting), camera/lens feel, visual medium, and every original person's face, eyewear, hairstyle, distinctive traits, outfit, and camera-holder role.",
    });
    parts.push({
      inlineData: {
        mimeType: "image/webp",
        data: input.templateBaseBuffer.toString("base64"),
      },
    });
  }

  parts.push({
    text: `ATTACHED IMAGE B — PRIMARY CUSTOMER SELFIE (${templateHasR2Master ? "@image2" : "@image1"}): Validate face visibility and return normalized 0..1000 selfie1FaceBox. Visually observe their gender presentation, skin tone, macro hairstyle/facial hair (if present), and exact visible headwear/clothing (including patterns, lettering, or jersey details) so you can anchor them cleanly in a dedicated sentence without fine facial-geometry prose.`,
  });
  parts.push({
    inlineData: {
      mimeType: "image/webp",
      data: input.selfie1Buffer.toString("base64"),
    },
  });

  if (input.selfie2Buffer) {
    parts.push({
      text: `ATTACHED IMAGE C — SECOND CUSTOMER SELFIE (${templateHasR2Master ? "@image3" : "@image2"}): Validate face visibility and return normalized 0..1000 selfie2FaceBox. Visually observe their gender presentation, skin tone, macro hairstyle/facial hair (if present), and exact visible headwear/clothing (including patterns, lettering, or jersey details) so you can anchor them cleanly in a dedicated sentence without fine facial-geometry prose.`,
    });
    parts.push({
      inlineData: {
        mimeType: "image/webp",
        data: input.selfie2Buffer.toString("base64"),
      },
    });
  }

  const videoInstruction =
    input.outputType === "selfie_pack"
      ? "klingPrompt = null and klingPrompts = null"
      : input.outputType === "video_5s"
        ? `klingPrompt (and klingPrompts = [klingPrompt]): 1 structured 5-second MiniMax H3 Max video prompt using plain "Image 1", "Image 2" (and "Image 3" if duo_both) with NO "@" prefix — header ("5 seconds, cinematic realistic live-action video..."), REFERENCES: block (Image 2 [and Image 3] ground-truth facial identity reference discarding their background; Image 1 opening setting, outfit, and outgoing friends), Shot 1 (0-3s) farewell smiles/waves and walking past camera, Shot 2 (3-5s) smooth pan/tilt up to sky + helicopter/sky element, and Audio: line (NO destination image in video_5s)`
        : input.outputType === "video_10s"
          ? templateHasDestinationR2
            ? `klingPrompt (and klingPrompts = [klingPrompt]): 1 structured 10-second MiniMax H3 Max Era Transition video prompt using plain "Image 1", "Image 2", "Image 3" (and "Image 4" if duo_both) with NO "@" prefix. CRITICAL INDEXING: Image 1 = Step 1 hero image; Image 2 = destination world scene ONLY; Image 3 = primary customer selfie (NEVER use Image 2 for the customer face); Image 4 = second customer selfie if duo_both. Structure: header ("10 seconds, cinematic realistic live-action video with smooth camera motion and unified photorealistic film grain across all shots."), REFERENCES: block (Image 3 [and Image 4] ground-truth facial identity reference strictly preserving facial structure/eyes/nose/skin tone/hairstyle with zero face morphing and discarding its background; Image 1 opening setting, protagonist outfit carried across all shots keeping clothing logos/text intact, and outgoing friends scoped strictly to Shot 1 ONLY who never reappear in Shot 2 or Shot 3; Image 2 destination setting & welcoming friends appearing ONLY after the smooth fade transition rendered as completely photorealistic real-life humans matching Shot 1's live-action realism with open, empty hands and zero floating text/watermarks/logos), Shot 1 (0-3.5s) starting from exact framing of Image 1 with warm goodbye smiles/waves and protagonist turning to leave ending in a smooth cross-fade transition, Shot 2 (3.5-6.5s) smooth fade transition into the brand new destination world of Image 2 with ZERO outgoing friends from Image 1 appearing as protagonist(s) walk confidently forward into Image 2 (never looking back), Shot 3 (6.5-10s) continuing inside Image 2 (zero Image 1 characters) where photorealistic welcoming characters with open, empty hands greet protagonist(s) with warm smiles, friendly waves, and fist bumps, and Audio: line`
            : `klingPrompt (and klingPrompts = [klingPrompt]): 1 structured 10-second MiniMax H3 Max farewell video prompt using plain "Image 1", "Image 2" (and "Image 3" if duo_both) with NO "@" prefix — header, REFERENCES: block (Image 2 [and Image 3] identity reference discarding background; Image 1 opening setting, outfit, and outgoing friends scoped to Shot 1 ONLY), Shot 1 (0-3.5s) warm farewell smiles/waves and protagonist turning to leave ending in a smooth fade transition, Shot 2 (3.5-7s) smooth fade transition to protagonist(s) walking confidently forward alone (zero outgoing friends reappearing), Shot 3 (7-10s) smooth tilt up to sky + helicopter/sky element, and Audio: line`
          : templateHasDestinationR2
            ? `klingPrompts (EXACTLY 3 distinct 10-second acts for 30s Cinematic Farewell, with klingPrompt = klingPrompts[0], each using the full "10 seconds, cinematic realistic live-action video... / REFERENCES: / Shot 1 / Shot 2 / Shot 3 / Audio:" structure with plain "Image 1", "Image 2", "Image 3", "Image 4" and NO "@" prefix): Act 1 (World A only: Image 1=hero with outgoing friends scoped to Shot 1 ONLY, Image 2=selfie1, Image 3=selfie2 if duo) Shot 1 (0-4s) final hangout + goodbye waves + protagonist turning away into smooth fade transition, Shot 2 (4-7s) smooth fade transition to protagonist walking confidently forward alone with ZERO Image 1 friends reappearing, Shot 3 (7-10s) tilt up to open sky + helicopter ending on clean sky frame; Act 2 (Sky->World B: CRITICAL Image 1=Act 1 sky end frame, Image 2=destination ONLY, Image 3=selfie1 NEVER Image 2, Image 4=selfie2 if duo) tilt down into Image 2 as protagonist(s) walk confidently in and photorealistic welcoming characters with open, empty hands greet warmly; Act 3 (World B: same refs, Image 3=selfie1) celebration & camaraderie before slow crane-out over Image 2's skyline`
            : `klingPrompts (EXACTLY 3 distinct 10-second acts for 30s farewell, with klingPrompt = klingPrompts[0], each using the full "10 seconds... / REFERENCES: / Shot 1 / Shot 2 / Shot 3 / Audio:" structure with plain "Image 1", "Image 2", "Image 3" and NO "@" prefix): Act 1 Shot 1 hangout + goodbye waves (outgoing friends Shot 1 ONLY) -> smooth fade into Shot 2 solo forward walk -> Shot 3 sky tilt/helicopter; Act 2 sky-drop into golden-hour walk-off; Act 3 celebratory twilight finale + crane-out`;

  parts.push({
    text: isAddMode
      ? `Generate the structured GeminiDirectorOutput JSON in CHARACTER ADDITION MODE (placementAction="add", outputType="${input.outputType}", expectedTotalPeople=${expectedTotalPeople}). ${input.outputType === "selfie_pack" ? "Output EXACTLY 3 complete, independent, unabbreviated multi-sentence prompts in fluxPrompts — (1) Variant 1: Native scene with NO additional instruction on theme or weather, (2) Variant 2: Golden sunset theme, (3) Variant 3: Night time shot — every one referencing from @image1, from @image2, and from @image3 if duo_both with ZERO shorthand and ZERO possessive @image1's — and set baseEditPrompt equal to fluxPrompts[0]." : "Output 1 prompt in fluxPrompts (Variant 1 Native Scene, and baseEditPrompt equal to fluxPrompts[0])."} Follow the natural multi-sentence blueprint (~120-210 words each): (1) lively natural opening with exact headcount in words (e.g. "Create a new, natural, jolly group selfie photo of ${countToWords(expectedTotalPeople)} friends."); (2) "Use the exact background from @image1: ..." listing concrete background landmarks and ONLY the variant's sky/lighting; (3) "Include all ... from @image1 with their exact faces, hairstyles and outfits: ..." listing each original subject concisely; (4) dedicated sentence(s) starting "Add the [woman/man/person] from @image2 with [her/his/their] exact face, ..." (and separate sentence for "from @image3" if duo_both) with skin tone/features or macro hair/facial hair and exact visible headwear/outfit; (5) unified candid group pose sentence ("All ${countToWords(expectedTotalPeople)} are close together, arms around each other's shoulders, laughing and smiling genuinely, peace signs and thumbs up, relaxed candid friendship energy."); (6) concise technical camera, lighting/color cohesion, natural skin texture, and "everyone fully in frame." closer. Also output selfie1FaceBox (and selfie2FaceBox when applicable), and ${videoInstruction}:\n${JSON.stringify(contextPayload, null, 2)}`
      : `Generate the structured GeminiDirectorOutput JSON in CHARACTER REPLACEMENT MODE (placementAction="replace", outputType="${input.outputType}", expectedTotalPeople=${expectedTotalPeople}). ${input.outputType === "selfie_pack" ? "Output EXACTLY 3 complete, independent, unabbreviated multi-sentence prompts in fluxPrompts — (1) Variant 1: Native scene with NO additional instruction on theme or weather, (2) Variant 2: Golden sunset theme, (3) Variant 3: Night time shot — every one referencing from @image1, from @image2, and from @image3 if duo_both with ZERO shorthand and ZERO possessive @image1's — and set baseEditPrompt equal to fluxPrompts[0]." : "Output 1 prompt in fluxPrompts (Variant 1 Native Scene, and baseEditPrompt equal to fluxPrompts[0])."} Follow the natural multi-sentence blueprint (~120-210 words each): (1) natural opening matching @image1's genre and headcount; (2) "Use the exact background from @image1: ..." with concrete scene inventory and ONLY the variant's sky/lighting; (3) include all non-target subjects from @image1 with their exact faces, hairstyles and outfits (zero raw face IDs); (4) dedicated sentence(s) replacing target(s) with the person from @image2/@image3 anchored by exact face, macro hair, notable facial hair, and natural skin tone across listed visibleSkinAreas while keeping original poses and outfits (or wardrobeStyle if cross-gender); (5) natural integration and cohesion; (6) concise medium, lighting/color cohesion, texture, and "everyone fully in frame." closer. Also output selfie1FaceBox (and selfie2FaceBox when applicable), and ${videoInstruction}:\n${JSON.stringify(contextPayload, null, 2)}`,
  });

  let rawResponseText: string | null = null;
  let usageMetadata: Record<string, unknown> | null = null;

  try {
    const response = await ai.models.generateContent({
      model: workerConfig.geminiDirectorModel,
      contents: [
        {
          role: "user",
          parts,
        },
      ],
      config: {
        systemInstruction: DIRECTOR_SYSTEM_PROMPT,
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(GeminiDirectorOutputSchema),
        temperature: DIRECTOR_TEMPERATURE,
      },
    });

    rawResponseText = response.text?.trim() ?? null;
    usageMetadata = response.usageMetadata
      ? (JSON.parse(JSON.stringify(response.usageMetadata)) as Record<
          string,
          unknown
        >)
      : null;

    if (!rawResponseText) {
      throw new Error("Gemini Prompt Director returned an empty response.");
    }

    const rawParsed = GeminiDirectorOutputSchema.parse(
      JSON.parse(rawResponseText)
    );

    const assembled = assembleDirectorResult({
      raw: rawParsed,
      outputType: input.outputType,
      fallbackMotionPrompt: input.template.videoMotionPrompt,
      templateHasR2Master,
      templateHasDestinationR2,
    });

    return {
      result: assembled,
      trace: {
        model: workerConfig.geminiDirectorModel,
        temperature: DIRECTOR_TEMPERATURE,
        mockMode: false,
        systemPrompt: DIRECTOR_SYSTEM_PROMPT,
        attachedImages,
        contextPayload,
        placementDirective,
        targetFaces,
        frozenFaces,
        rawResponseText,
        parsedResult: assembled,
        usageMetadata,
        latencyMs: Date.now() - startMs,
      },
    };
  } catch (error) {
    const errObj: ErrorWithDirectorTrace =
      error instanceof Error
        ? (error as ErrorWithDirectorTrace)
        : new Error(String(error));
    errObj.directorTrace = {
      model: workerConfig.geminiDirectorModel,
      temperature: DIRECTOR_TEMPERATURE,
      mockMode: false,
      systemPrompt: DIRECTOR_SYSTEM_PROMPT,
      attachedImages,
      contextPayload,
      placementDirective,
      targetFaces,
      frozenFaces,
      rawResponseText,
      parsedResult: null,
      usageMetadata,
      latencyMs: Date.now() - startMs,
      error: serializeDebugError(error),
    };
    throw errObj;
  }
}

const CastVerificationSchema = z.object({
  detectedPersonCount: z.number().int().min(0).max(20),
  hasDuplicatePerson: z.boolean(),
  backgroundPreserved: z.boolean(),
  issueSummary: z.string().nullable(),
});

export interface CastVerificationResult {
  passed: boolean;
  detectedPersonCount: number;
  expectedPersonCount: number;
  hasDuplicatePerson: boolean;
  backgroundPreserved: boolean;
  issueSummary: string | null;
}

/**
 * Lightweight Gemini Vision QA check for Addition Mode outputs.
 * Verifies that the generated image actually contains at least `expectedPersonCount`
 * distinct people, did not duplicate a subject, and preserved the template background.
 */
export async function verifyAddedCastOutput(params: {
  imageBuffer: Buffer;
  expectedPersonCount: number;
  baseCharacterCount: number;
  sceneSummary?: string;
}): Promise<CastVerificationResult | null> {
  if (workerConfig.aiMockMode || !workerConfig.geminiApiKey) {
    return null;
  }

  const settingCheck = params.sceneSummary?.trim()
    ? `3. Set backgroundPreserved = false ONLY if the original template's setting and lighting ("${params.sceneSummary.trim()}") were replaced by an unrelated background.`
    : `3. Set backgroundPreserved = false ONLY if the original template's setting and lighting were replaced by an unrelated plain wall or mismatched backdrop.`;

  try {
    const ai = new GoogleGenAI({ apiKey: workerConfig.geminiApiKey });
    const response = await ai.models.generateContent({
      model: workerConfig.geminiDirectorModel,
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: "image/png",
                data: params.imageBuffer.toString("base64"),
              },
            },
            {
              text: `Inspect this generated group photo strictly.
1. Count the exact number of distinct human people clearly visible in the foreground/midground group (expected: ${params.expectedPersonCount}, consisting of ${params.baseCharacterCount} original cast members plus ${params.expectedPersonCount - params.baseCharacterCount} newly added people).
2. Set hasDuplicatePerson = true ONLY if two people in the photo clearly have the exact same cloned face.
${settingCheck}
4. Provide a brief 1-sentence issueSummary if any check fails, otherwise null.`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(CastVerificationSchema),
        temperature: 0.1,
      },
    });

    const raw = response.text?.trim();
    if (!raw) {
      return null;
    }

    const parsed = CastVerificationSchema.parse(JSON.parse(raw));
    const passed =
      parsed.detectedPersonCount >= params.expectedPersonCount &&
      !parsed.hasDuplicatePerson &&
      parsed.backgroundPreserved;

    return {
      passed,
      detectedPersonCount: parsed.detectedPersonCount,
      expectedPersonCount: params.expectedPersonCount,
      hasDuplicatePerson: parsed.hasDuplicatePerson,
      backgroundPreserved: parsed.backgroundPreserved,
      issueSummary: parsed.issueSummary,
    };
  } catch (err) {
    console.warn(
      "[promptDirector] Non-fatal verifyAddedCastOutput error:",
      err instanceof Error ? err.message : err
    );
    return null;
  }
}
