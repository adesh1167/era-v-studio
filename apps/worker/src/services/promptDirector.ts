import { GoogleGenAI } from "@google/genai";
import {
  type CharacterPlacementAction,
  type CharacterSlot,
  type DetectedFaceAnnotation,
  type OutputType,
  type PromptDirectorDebugTrace,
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

export const PromptDirectorResultSchema = z.object({
  validUpload: z.boolean(),
  rejectionReason: z.string().nullable(),
  resolvedSlot: z.enum(["solo", "male_lead", "female_lead", "duo_both"]),
  selfie1FaceBox: NormalizedFaceBoxSchema.nullable().optional(),
  selfie2FaceBox: NormalizedFaceBoxSchema.nullable().optional(),
  fluxPrompts: z.array(z.string()).min(1).max(5),
  klingPrompt: z.string().nullable(),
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
    orderedTargets = detectedFaces.slice(0, Math.min(maxTargets, detectedFaces.length));
  } else {
    orderedTargets = orderedTargets.slice(0, maxTargets);
  }

  const targetIdSet = new Set(orderedTargets.map((face) => face.faceId));
  const frozenFaces = detectedFaces.filter(
    (face) => !targetIdSet.has(face.faceId)
  );

  return { targetFaces: orderedTargets, frozenFaces };
}

function buildPlacementDirective(params: {
  effectivePlacement: CharacterPlacementAction;
  hasSecondSelfie: boolean;
  baseCharacterCount: number;
  targetAspectRatio: TargetAspectRatio;
  targetFaces: DetectedFaceAnnotation[];
  frozenFaces: DetectedFaceAnnotation[];
}): string {
  const {
    effectivePlacement,
    hasSecondSelfie,
    baseCharacterCount,
    targetAspectRatio,
    targetFaces,
    frozenFaces,
  } = params;

  if (effectivePlacement === "add") {
    const addedCount = hasSecondSelfie ? 2 : 1;
    const totalCount = baseCharacterCount + addedCount;

    if (baseCharacterCount === 0) {
      return hasSecondSelfie
        ? "BASE -> ADDITION -> FINAL RESULT (2 PEOPLE ADDED ON LEFT & RIGHT INTO BASE SCENERY): Start from @image1 as the base image preserving 100% of its framing and environment untouched; ADD two new people into the scene (@image2 on the LEFT side, @image3 on the RIGHT side) in clean unbranded West Coast outfits; conclude by emphasizing that the final result is a realistic group photo of both people naturally integrated into @image1."
        : "BASE -> ADDITION -> FINAL RESULT (1 PERSON ADDED INTO BASE SCENERY): Start from @image1 as the base image preserving 100% of its framing and environment untouched; ADD one new person from @image2 into the open foreground space in a clean unbranded West Coast outfit; conclude by emphasizing that the final result is a realistic photograph of that person naturally integrated into @image1.";
    }

    const basePeoplePhrase =
      baseCharacterCount === 1
        ? "the 1 original character"
        : `all ${baseCharacterCount} original characters`;

    const frozenCastList =
      frozenFaces.length > 0
        ? ` Frozen @image1 cast to preserve 100% UNCHANGED in Stage 1 (keep their original faces, eyewear/sunglasses, skin tones, poses, and outfits): ${frozenFaces
            .map((face) => `${face.label} (${face.position}, wearing ${face.clothing})`)
            .join("; ")}.`
        : "";

    return hasSecondSelfie
      ? `BASE -> ADDITION -> FINAL RESULT (COUPLES — ADD 2 PEOPLE ON BOTH LEFT & RIGHT -> ${totalCount} PEOPLE TOTAL): (1) Start by anchoring @image1 as the base image with its exact framing, background landmarks, and ${basePeoplePhrase} completely untouched in their original positions; (2) ADD two new people into the open flanking spaces of @image1—place @image2 on the LEFT side and @image3 on the RIGHT side, dressed in clean concrete unbranded West Coast outfits (NEVER copy raw selfie shirts/text); (3) Conclude by emphasizing that the final result is a cohesive, realistic group photo of all ${totalCount} distinct people together with unified lighting, zero duplication, and zero replacement.${frozenCastList}`
      : `BASE -> ADDITION -> FINAL RESULT (SOLO — ADD 1 PERSON ON OPEN SIDE -> ${totalCount} PEOPLE TOTAL): (1) Start by anchoring @image1 as the base image with its exact framing, background landmarks, and ${basePeoplePhrase} completely untouched in their original positions; (2) ADD one new person from @image2 into the open space on the LEFT or RIGHT side beside them, dressed in a clean concrete unbranded West Coast outfit (NEVER copy raw selfie shirt/text); (3) Conclude by emphasizing that the final result is a cohesive, realistic group photo of all ${totalCount} distinct people together with unified lighting, zero duplication, and zero replacement.${frozenCastList}`;
  }

  if (targetFaces.length > 0) {
    const frozenSummary =
      frozenFaces.length === 0
        ? "There are 0 other characters in @image1; do NOT invent extra people."
        : `EVERY other character in @image1 (${frozenFaces.length} frozen character${frozenFaces.length === 1 ? "" : "s"}: ${frozenFaces
            .map((face) => `${face.label} at ${face.position} wearing ${face.clothing}`)
            .join("; ")}) MUST remain 100% unchanged in face, hair, skin tone, and clothing.`;

    if (hasSecondSelfie && targetFaces.length >= 2) {
      const f1 = targetFaces[0];
      const f2 = targetFaces[1];
      return `CHARACTER REPLACEMENT (COUPLES DUO — USER-SELECTED FACES): Replace ONLY these two user-selected characters in @image1 (describe each visually by position/pose/original clothing in fluxPrompts—NEVER emit raw IDs like "${f1.faceId}" or "${f2.faceId}"; these targets ALWAYS override any person mentioned in baseAnnotation.fixedElements): (1) replace "${f1.label}" (${f1.position}, original clothing: ${f1.clothing}, pose: ${f1.poseAndExpression}, exposed skin: ${f1.visibleSkinAreas.join(", ")}) with @image2; (2) replace "${f2.label}" (${f2.position}, original clothing: ${f2.clothing}, pose: ${f2.poseAndExpression}, exposed skin: ${f2.visibleSkinAreas.join(", ")}) with @image3. Keep @image1's poses and gestures; for same-gender targets KEEP @image1's original outfit cleanly, and for cross-gender targets use a clean unbranded casual top matching the scene palette (NEVER copy raw selfie shirts/text/jerseys). ${frozenSummary}`;
    }

    const f1 = targetFaces[0];
    return `CHARACTER REPLACEMENT (SINGLE USER-SELECTED FACE): Replace ONLY "${f1.label}" (${f1.position}, original clothing: ${f1.clothing}, pose: ${f1.poseAndExpression}, exposed skin: ${f1.visibleSkinAreas.join(", ")}) in @image1 with @image2 (describe visually—NEVER emit raw ID "${f1.faceId}"; this target ALWAYS overrides any person mentioned in baseAnnotation.fixedElements). Keep @image1's pose and gesture; for same-gender targets KEEP @image1's original outfit cleanly, and for cross-gender targets use a clean unbranded casual top matching the scene palette (NEVER copy raw selfie shirts/text/jerseys). ${frozenSummary}`;
  }

  return !hasSecondSelfie
    ? "CHARACTER REPLACEMENT (SINGLE SLOT): Replace ONLY the single resolved target slot in @image1 with @image2. EVERY other character in @image1—including any unselected replaceableSlots—MUST remain 100% unchanged in face, hair, skin tone, and clothing."
    : "CHARACTER REPLACEMENT (COUPLES DUO): Replace the two foreground leads in @image1 with @image2 and @image3 while preserving any remaining companions and background landmarks 100% unchanged.";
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
  const isPhotoreal = input.baseAnnotation?.style === "photorealistic";
  const mediumLabel = isPhotoreal
    ? "photorealistic live-action photograph"
    : "stylized game-art illustration";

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

  const frozenClause =
    frozenFaces.length > 0
      ? ` Keep ${frozenFaces.map((f) => `${f.label} (${f.position})`).join(", ")} 100% unchanged.`
      : "";

  const subjectDirective =
    resolvedSlot === "duo_both"
      ? hasMaster
        ? isGroupInsert
          ? `Using @image1 as the base ${mediumLabel}, keep its exact framing, background, and all ${baseCharacterCount} original character(s) 100% untouched in their original positions. Add two new people into the open spaces on both sides of @image1—@image2 on the LEFT side and @image3 on the RIGHT side—using ONLY @image2's and @image3's heads, uncovered eyes, hairstyles, and exact skin tones across face, neck, forearms, and hands. The final result is a realistic group photo of all ${baseCharacterCount + 2} distinct people together with zero duplication and zero replacement.`
          : targetFaces.length >= 2
            ? `Using @image1 as the base ${mediumLabel}, keep its full scene composition and outfits intact: replace ${targetFaces[0].label} (${targetFaces[0].position}) with @image2 and replace ${targetFaces[1].label} (${targetFaces[1].position}) with @image3 across every exposed face, neck, forearm, and hand.${frozenClause}`
            : `Using @image1 as the base ${mediumLabel}, keep its full scene composition and outfits intact: replace the two target leads in @image1 with the heads, uncovered eyes, facial features, hairstyles, and exact skin tones of @image2 and @image3 across every exposed face, neck, forearm, and hand.${frozenClause}`
        : "Feature both subjects from @image1 and @image2 side-by-side, preserving exact facial identities and skin tones."
      : hasMaster
        ? isGroupInsert
          ? `Using @image1 as the base ${mediumLabel}, keep its exact framing, background, and all ${baseCharacterCount} original character(s) 100% untouched in their original positions. Add one new person from @image2 into the open space on the side of @image1 using ONLY @image2's head, uncovered eyes, facial features, hairstyle, and exact skin tone across face, neck, forearm, and hand. The final result is a realistic group photo of all ${baseCharacterCount + 1} distinct people together with zero duplication and zero replacement.`
          : targetFaces.length >= 1
            ? `Using @image1 as the base ${mediumLabel}, keep its full scene composition and target outfit (${targetFaces[0].clothing}) unchanged: replace ONLY ${targetFaces[0].label} (${targetFaces[0].position}) in @image1 with the head, uncovered eyes, facial features, hairstyle, and exact skin tone of @image2 across ${targetFaces[0].visibleSkinAreas.join(", ") || "face, neck, forearms, and hands"}.${frozenClause}`
            : `Using @image1 as the base ${mediumLabel}, keep its full scene composition, target outfit, and all other companions 100% unchanged: replace ONLY the ${resolvedSlot} character in @image1 with the head, uncovered eyes, facial features, hairstyle, and exact skin tone of @image2 across face, ears, neck, extended forearm, wrist, and raised hand/fingers.`
        : "Feature the person from @image1 with exact facial identity, hair, and skin tone preserved.";

  const baseScene =
    input.baseAnnotation?.sceneSummary || input.template.imagePrompt;

  if (input.outputType === "selfie_pack") {
    const variations = hasMaster
      ? [
          "Crisp natural daylight matching @image1, sunglasses removed so real eyes and a warm confident smile are crystal-clear, all companions and background landmarks preserved untouched.",
          "Warm California golden-hour sunset lighting with amber rim glow across the unchanged full group and background, sunglasses removed, joyful celebratory grin.",
          "Bright afternoon coastal light across the unchanged full group, wearing sleek lightly-tinted translucent aviator glasses with real eyes clearly visible through the lenses and a cool confident smirk.",
          "Vibrant coastal magic-hour twilight lighting with warm glowing estate and terrace lights behind the unchanged full group under a coral-amber dusk sky, sunglasses removed, relaxed charismatic smile.",
          "Punchy 35mm analog cinema film color grade with crisp natural skin texture across the unchanged full group and grounded skyline backdrop, sunglasses removed, candid camaraderie expression.",
        ]
      : [
          "Hero three-quarter framing, confident farewell expression.",
          "Dramatic low-angle golden-hour shot looking toward the amber horizon.",
          "Candid three-quarter angle with warm sunset and coral rim lighting.",
          "Medium portrait framing with crisp lighting and coastal skyline backdrop.",
          "Wide environmental shot showcasing the full outfit, skyline, and tribute crew.",
        ];

    return PromptDirectorResultSchema.parse({
      validUpload: true,
      rejectionReason: null,
      resolvedSlot,
      fluxPrompts: variations.map(
        (edition) => `${subjectDirective} Scene: ${baseScene}. Edition: ${edition}`
      ),
      klingPrompt: null,
    });
  }

  const clipSeconds = input.outputType === "video_5s" ? 5 : 10;
  const heroPrompt = `${subjectDirective} Scene: ${baseScene}. Aspect ratio ${input.targetAspectRatio}, ${mediumLabel} with uncovered eyes and full face-to-hand skin-tone continuity.`;

  const identityRef =
    resolvedSlot === "duo_both"
      ? hasDest
        ? "anchored to @Image3 and @Image4"
        : "anchored to @Image2 and @Image3"
      : hasDest
        ? "anchored to @Image3"
        : "anchored to @Image2";

  const transitionClause = hasDest
    ? ` Mid-clip, sweep smoothly into the tropical coral-crimson twilight world of @Image2.`
    : "";

  const klingPrompt = `0-${clipSeconds}s: Smooth cinematic camera glide across @Image1 featuring the subject ${identityRef}, warm golden-hour rim lighting, subtle celebratory smile, and palm breeze motion.${transitionClause}`;

  return PromptDirectorResultSchema.parse({
    validUpload: true,
    rejectionReason: null,
    resolvedSlot,
    fluxPrompts: [heroPrompt],
    klingPrompt,
  });
}

export interface PromptDirectorWithTraceResult {
  result: PromptDirectorResult;
  trace: PromptDirectorDebugTrace;
}

export interface ErrorWithDirectorTrace extends Error {
  directorTrace?: PromptDirectorDebugTrace;
}

const DIRECTOR_TEMPERATURE = 0.35;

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
  const templateHasDestinationR2 = Boolean(input.destinationAnnotation?.r2Url);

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

  const placementDirective = buildPlacementDirective({
    effectivePlacement,
    hasSecondSelfie: input.hasSecondSelfie,
    baseCharacterCount,
    targetAspectRatio: input.targetAspectRatio,
    targetFaces,
    frozenFaces,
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
    targetFaces,
    frozenFaces,
    placementDirective,
    requestedSlot: input.requestedSlot,
    hasSecondSelfie: input.hasSecondSelfie,
    targetAspectRatio: input.targetAspectRatio,
    templateHasR2Master,
    templateHasVisualMasterAttached: Boolean(input.templateBaseBuffer),
    templateHasDestinationR2,
    baseAnnotation: input.baseAnnotation
      ? isAddMode
        ? {
            mode: "character_addition",
            style: input.baseAnnotation.style,
            lightingAndPalette: input.baseAnnotation.lightingAndPalette,
            existingCast: input.baseAnnotation.detectedFaces ?? [],
            fixedElements: input.baseAnnotation.fixedElements,
            sceneSummary: input.baseAnnotation.sceneSummary,
          }
        : {
            mode: input.baseAnnotation.mode,
            style: input.baseAnnotation.style,
            lightingAndPalette: input.baseAnnotation.lightingAndPalette,
            replaceableSlots: input.baseAnnotation.replaceableSlots,
            detectedFaces: input.baseAnnotation.detectedFaces ?? [],
            fixedElements: input.baseAnnotation.fixedElements,
            sceneSummary: input.baseAnnotation.sceneSummary,
          }
      : {
          fallbackSceneDescription: input.template.imagePrompt,
          fallbackMotionDescription: input.template.videoMotionPrompt,
        },
    destinationAnnotation: input.destinationAnnotation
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
    throw new Error("Selfie 1 buffer is required for live Prompt Director inspection.");
  }

  const ai = new GoogleGenAI({ apiKey: workerConfig.geminiApiKey });

  const parts: Array<
    | { inlineData: { mimeType: string; data: string } }
    | { text: string }
  > = [];

  if (input.templateBaseBuffer && templateHasR2Master) {
    parts.push({
      text: "ATTACHED IMAGE A — TEMPLATE MASTER SCENE (@image1 in FLUX.2): Inspect its true visual medium (photorealistic live-action photography vs. 2D cel-shaded illustration), exact character positions, outfits, sunglasses, exposed forearms/hands, companions, and background landmarks.",
    });
    parts.push({
      inlineData: {
        mimeType: "image/webp",
        data: input.templateBaseBuffer.toString("base64"),
      },
    });
  }

  parts.push({
    text: isAddMode
      ? `ATTACHED IMAGE B — PRIMARY CUSTOMER SELFIE (${templateHasR2Master ? "@image2" : "@image1"} in FLUX.2): Validate face visibility, note exact skin tone/complexion, eye shape, hair/facial hair, and whether they wear sunglasses. Ignore their shirt/printed text/background completely.`
      : `ATTACHED IMAGE B — PRIMARY CUSTOMER SELFIE (${templateHasR2Master ? "@image2" : "@image1"} in FLUX.2): Validate face visibility, note exact skin tone/complexion, eye shape, distinctive facial hair (mustache/goatee/beard), hairstyle/hairline, and whether they wear sunglasses. Ignore their raw selfie shirt/jersey/printed text and indoor background completely.`,
  });
  parts.push({
    inlineData: {
      mimeType: "image/webp",
      data: input.selfie1Buffer.toString("base64"),
    },
  });

  if (input.selfie2Buffer) {
    parts.push({
      text: isAddMode
        ? `ATTACHED IMAGE C — SECOND CUSTOMER SELFIE (${templateHasR2Master ? "@image3" : "@image2"} in FLUX.2): Validate face visibility, note exact skin tone/complexion, eye shape, and hair/facial hair. Ignore their shirt/printed text/background completely.`
        : `ATTACHED IMAGE C — SECOND CUSTOMER SELFIE (${templateHasR2Master ? "@image3" : "@image2"} in FLUX.2): Validate face visibility, note exact skin tone/complexion, eye shape, distinctive facial hair, hairstyle/hairline, and whether they wear sunglasses. Ignore their raw selfie shirt/jersey/printed text and indoor background completely.`,
    });
    parts.push({
      inlineData: {
        mimeType: "image/webp",
        data: input.selfie2Buffer.toString("base64"),
      },
    });
  }

  parts.push({
    text: isAddMode
      ? `Generate the structured PromptDirectorResult JSON in CHARACTER ADDITION MODE (placementAction="add", expectedTotalPeople=${expectedTotalPeople}) keeping each fluxPrompt concise (~110-145 words) in the strict 3-stage Base-First flow for EVERY shot: (1) Start by referencing @image1 as the base image with its exact framing, landmarks, and ALL ${baseCharacterCount} original characters from contextPayload.frozenFaces preserved 100% untouched (in Shot 3, describe frozen glasses strictly as "dark opaque sunglasses", never "aviator"); (2) State clearly that ${input.hasSecondSelfie ? "two new people (@image2 on the LEFT side and @image3 on the RIGHT side)" : "one new person (@image2 on the open LEFT or RIGHT side)"} are being added into the @image1 scene in concrete unbranded West Coast outfits (in Shot 3, put thin gold-wire lightly-tinted translucent sunglasses on the added customer(s) and NEVER write "uncovered eyes"); (3) Conclude with the cohesive group photo of all ${expectedTotalPeople} distinct people and strong lighting/grade for Shots 2/4/5 (NEVER write "midday" in Shots 2/4/5). Also return normalized 0..1000 selfie1FaceBox (and selfie2FaceBox if applicable). CRITICAL: Every shot in fluxPrompts runs as an independent stateless API call—NEVER abbreviate Shots 2-5:\n${JSON.stringify(contextPayload, null, 2)}`
      : `Generate the structured PromptDirectorResult JSON in CHARACTER REPLACEMENT MODE (placementAction="replace", expectedTotalPeople=${expectedTotalPeople}) keeping each fluxPrompt concise (~110-145 words) and obeying all FLUX.2 editing rules: Base-First @image1 anchor, visual medium fidelity, full 1:1 facial likeness (including facial hair, hairline, and clean removal of conflicting original target tattoos/stubble), full face-to-forearm-to-hand skin-tone synchronization across every exposed limb of the target, visual target descriptions ONLY (NEVER write raw IDs like "face_2" or "face_3"), targetFaces overriding fixedElements, KEEP @image1's original outfit on same-gender targets or clean unbranded casual top on cross-gender targets (NEVER copy raw selfie shirts/jerseys/text), non-target frozenFaces locked 100% unchanged (in Shot 3, call frozen glasses "dark opaque sunglasses"—NEVER "aviator"), thin gold-wire lightly-tinted translucent sunglasses ONLY on replaced customer(s) in Shot 3 (NEVER write "uncovered eyes" in Shot 3), and strong lighting/color-grade transforms in Shots 2/4/5 (NEVER write "midday" in Shots 2/4/5). Also return normalized 0..1000 selfie1FaceBox (and selfie2FaceBox if applicable). CRITICAL: Every single prompt in fluxPrompts (all 5 shots for selfie_pack) runs as an independent stateless API call—explicitly describe EVERY frozen character in contextPayload.frozenFaces in full in EVERY shot and NEVER abbreviate Shots 2-5:\n${JSON.stringify(contextPayload, null, 2)}`,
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
        responseJsonSchema: z.toJSONSchema(PromptDirectorResultSchema),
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

    const parsed = PromptDirectorResultSchema.parse(JSON.parse(rawResponseText));

    if (parsed.validUpload) {
      if (input.outputType === "selfie_pack" && parsed.fluxPrompts.length !== 5) {
        while (parsed.fluxPrompts.length < 5) {
          parsed.fluxPrompts.push(parsed.fluxPrompts[0]);
        }
        parsed.fluxPrompts = parsed.fluxPrompts.slice(0, 5);
        parsed.klingPrompt = null;
      } else if (input.outputType !== "selfie_pack") {
        parsed.fluxPrompts = [parsed.fluxPrompts[0]];
        if (!parsed.klingPrompt) {
          parsed.klingPrompt = input.template.videoMotionPrompt;
        }
      }
    }

    return {
      result: parsed,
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
        parsedResult: parsed,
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
}): Promise<CastVerificationResult | null> {
  if (workerConfig.aiMockMode || !workerConfig.geminiApiKey) {
    return null;
  }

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
3. Set backgroundPreserved = false ONLY if the outdoor hillside/city/terrace backdrop looks completely replaced with a generic indoor wall or unrelated empty ocean.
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
