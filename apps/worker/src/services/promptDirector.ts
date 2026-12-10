import { GoogleGenAI } from "@google/genai";
import {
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
  targetAspectRatio: TargetAspectRatio;
  baseAnnotation?: TemplateAssetAnnotation;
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

  const subjectDirective =
    resolvedSlot === "duo_both"
      ? hasMaster
        ? "Replace the two foreground leads in @image1 with the two people from @image2 and @image3, preserving both facial identities and natural skin tones."
        : "Feature both subjects from @image1 and @image2 side-by-side, preserving exact facial identities and skin tones."
      : hasMaster
        ? `Replace the ${resolvedSlot} subject in @image1 with the person from @image2, preserving exact facial identity and skin tone.`
        : "Feature the person from @image1 with exact facial identity, hair, and skin tone preserved.";

  const baseScene =
    input.baseAnnotation?.sceneSummary || input.template.imagePrompt;

  if (input.outputType === "selfie_pack") {
    const variations = [
      "Hero three-quarter loading-screen framing, confident farewell expression.",
      "Dramatic low-angle golden-hour shot looking toward the amber horizon.",
      "Candid over-the-shoulder glance with warm sunset and coral rim lighting.",
      "Medium close-up portrait with bold hand-inked contours and shallow depth of field.",
      "Wide environmental shot showcasing the full outfit, skyline, and tribute crew.",
    ];

    return PromptDirectorResultSchema.parse({
      validUpload: true,
      rejectionReason: null,
      resolvedSlot,
      fluxPrompts: variations.map(
        (angle) => `${subjectDirective} Scene: ${baseScene}. Framing: ${angle}`
      ),
      klingPrompt: null,
    });
  }

  const clipSeconds = input.outputType === "video_5s" ? 5 : 10;
  const heroPrompt = `${subjectDirective} Scene: ${baseScene}. Aspect ratio ${input.targetAspectRatio}, crisp hand-inked cel-shaded game art.`;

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

  const contextPayload = {
    templateId: input.template.id,
    templateName: input.template.name,
    outputType: input.outputType,
    requestedSlot: input.requestedSlot,
    hasSecondSelfie: input.hasSecondSelfie,
    targetAspectRatio: input.targetAspectRatio,
    templateHasR2Master,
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
  > = [
    {
      inlineData: {
        mimeType: "image/webp",
        data: input.selfie1Buffer.toString("base64"),
      },
    },
  ];

  if (input.selfie2Buffer) {
    parts.push({
      inlineData: {
        mimeType: "image/webp",
        data: input.selfie2Buffer.toString("base64"),
      },
    });
  }

  parts.push({
    text: `Inspect the attached selfie image(s) and generate the structured PromptDirectorResult JSON for this job context:\n${JSON.stringify(contextPayload, null, 2)}`,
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
