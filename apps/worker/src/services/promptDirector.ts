import { GoogleGenAI } from "@google/genai";
import {
  type CharacterPlacementAction,
  type CharacterSlot,
  type OutputType,
  type RetroTemplate,
  type TargetAspectRatio,
  type TemplateAssetAnnotation,
} from "@retro-studio/shared";
import { z } from "zod";
import { workerConfig } from "../config";
import { DIRECTOR_SYSTEM_PROMPT } from "../prompts/directorSystemPrompt";

export const PromptDirectorResultSchema = z.object({
  validUpload: z.boolean(),
  rejectionReason: z.string().nullable(),
  resolvedSlot: z.enum(["solo", "male_lead", "female_lead", "duo_both"]),
  fluxPrompts: z.array(z.string()).min(1).max(5),
  klingPrompt: z.string().nullable(),
});

export type PromptDirectorResult = z.infer<typeof PromptDirectorResultSchema>;

export interface PromptDirectorInput {
  template: RetroTemplate;
  outputType: OutputType;
  requestedSlot: CharacterSlot;
  placementAction?: CharacterPlacementAction;
  targetAspectRatio: TargetAspectRatio;
  baseAnnotation?: TemplateAssetAnnotation;
  templateBaseBuffer?: Buffer;
  destinationAnnotation?: TemplateAssetAnnotation;
  selfie1Buffer?: Buffer;
  selfie2Buffer?: Buffer;
  hasSecondSelfie: boolean;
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

  const subjectDirective =
    resolvedSlot === "duo_both"
      ? hasMaster
        ? isGroupInsert
          ? `Edit the ${mediumLabel} @image1 by keeping every original character in @image1 100% present and untouched in the center and ADDING both new people from @image2 and @image3 flanking the group—one on the left side (@image2) and one on the right side (@image3)—widening the group selfie framing slightly so everyone fits naturally together, using ONLY @image2's and @image3's heads, uncovered eyes, hairstyles, and exact skin tones across face, neck, forearms, and hands.`
          : `Edit the ${mediumLabel} @image1 while keeping its full scene composition and outfits intact: replace the two foreground leads in @image1 with the heads, uncovered eyes, facial features, hairstyles, and exact skin tones of @image2 and @image3 across every exposed face, neck, forearm, and hand.`
        : "Feature both subjects from @image1 and @image2 side-by-side, preserving exact facial identities and skin tones."
      : hasMaster
        ? isGroupInsert
          ? `Edit the ${mediumLabel} @image1 by keeping every original character in @image1 100% present and untouched and ADDING the new person from @image2 alongside them in the foreground group selfie (widening the framing slightly so all original characters plus the newly added person fit naturally together), using ONLY @image2's head, uncovered eyes, facial features, hairstyle, and exact skin tone across face, neck, forearm, and hand.`
          : `Edit the ${mediumLabel} @image1 while keeping its full scene composition, target outfit, and all other companions 100% unchanged: replace ONLY the ${resolvedSlot} character in @image1 with the head, uncovered eyes, facial features, hairstyle, and exact skin tone of @image2 across face, ears, neck, extended forearm, wrist, and raised hand/fingers.`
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

export async function directPrompts(
  input: PromptDirectorInput
): Promise<PromptDirectorResult> {
  if (workerConfig.aiMockMode) {
    return buildMockDirectorResult(input);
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
  const templateHasR2Master = Boolean(input.baseAnnotation?.r2Url);
  const templateHasDestinationR2 = Boolean(input.destinationAnnotation?.r2Url);

  const effectivePlacement: CharacterPlacementAction =
    input.placementAction ??
    (input.baseAnnotation?.mode === "group_insert" ? "add" : "replace");

  const contextPayload = {
    templateId: input.template.id,
    templateName: input.template.name,
    outputType: input.outputType,
    placementAction: effectivePlacement,
    placementDirective:
      effectivePlacement === "add"
        ? input.hasSecondSelfie
          ? "CHARACTER ADDITION (COUPLES FLANKING): Keep 100% of existing characters in @image1 present and untouched in the center (do NOT replace or remove anyone!). ADD both new customers—place @image2 on the LEFT side of the existing crew and @image3 on the RIGHT side of the existing crew—widening the group selfie framing just enough so all original crew members PLUS both added customers (e.g. 3 crew + 2 customers = 5 people total) stand together naturally."
          : "CHARACTER ADDITION (SOLO JOIN): Keep 100% of existing characters in @image1 present and untouched (do NOT replace or remove anyone!). ADD the new customer from @image2 alongside/in front of the existing crew (widening the group selfie framing just enough so all original crew members PLUS the added customer—e.g. 3 crew + 1 customer = 4 people total—stand together naturally)."
        : !input.hasSecondSelfie
          ? "CHARACTER REPLACEMENT (SINGLE SLOT): Replace ONLY the single resolved target slot in @image1 with @image2. EVERY other character in @image1—including any unselected replaceableSlots—MUST remain 100% unchanged in face, hair, skin tone, and clothing."
          : "CHARACTER REPLACEMENT (COUPLES DUO): Replace the two foreground leads in @image1 with @image2 and @image3 while preserving any remaining companions and background landmarks 100% unchanged.",
    requestedSlot: input.requestedSlot,
    hasSecondSelfie: input.hasSecondSelfie,
    targetAspectRatio: input.targetAspectRatio,
    templateHasR2Master,
    templateHasVisualMasterAttached: Boolean(input.templateBaseBuffer),
    templateHasDestinationR2,
    baseAnnotation: input.baseAnnotation
      ? {
          mode: input.baseAnnotation.mode,
          style: input.baseAnnotation.style,
          lightingAndPalette: input.baseAnnotation.lightingAndPalette,
          replaceableSlots: input.baseAnnotation.replaceableSlots,
          fixedElements: input.baseAnnotation.fixedElements,
          sceneSummary: input.baseAnnotation.sceneSummary,
        }
      : {
          fallbackSceneDescription: input.template.imagePrompt,
          fallbackMotionDescription: input.template.videoMotionPrompt,
        },
    destinationAnnotation: input.destinationAnnotation
      ? {
          lightingAndPalette: input.destinationAnnotation.lightingAndPalette,
          sceneSummary: input.destinationAnnotation.sceneSummary,
        }
      : null,
  };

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
    text: `ATTACHED IMAGE B — PRIMARY CUSTOMER SELFIE (${templateHasR2Master ? "@image2" : "@image1"} in FLUX.2): Validate face visibility, note exact skin tone/complexion, eye shape, hair/facial hair, and whether they wear sunglasses. Ignore their shirt/printed text/background completely.`,
  });
  parts.push({
    inlineData: {
      mimeType: "image/webp",
      data: input.selfie1Buffer.toString("base64"),
    },
  });

  if (input.selfie2Buffer) {
    parts.push({
      text: `ATTACHED IMAGE C — SECOND CUSTOMER SELFIE (${templateHasR2Master ? "@image3" : "@image2"} in FLUX.2): Validate face visibility, note exact skin tone/complexion, eye shape, and hair/facial hair. Ignore their shirt/printed text/background completely.`,
    });
    parts.push({
      inlineData: {
        mimeType: "image/webp",
        data: input.selfie2Buffer.toString("base64"),
      },
    });
  }

  parts.push({
    text: `Generate the structured PromptDirectorResult JSON obeying all FLUX.2 multi-image editing rules (visual medium fidelity, full face-to-forearm-to-hand skin-tone synchronization, uncovered eyes, identity-only extraction ignoring selfie shirt/text, non-target crew freeze, and edit-safe selfie_pack editions) for this job context:\n${JSON.stringify(contextPayload, null, 2)}`,
  });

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
      temperature: 0.35,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error("Gemini Prompt Director returned an empty response.");
  }

  const parsed = PromptDirectorResultSchema.parse(JSON.parse(text));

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

  return parsed;
}
