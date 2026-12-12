import crypto from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import {
  GeminiAnnotationPayloadSchema,
  TemplateAssetAnnotationSchema,
  type GeminiAnnotationPayload,
  type TargetAspectRatio,
  type TemplateAssetAnnotation,
} from "@retro-studio/shared";
import { z } from "zod";
import { workerConfig } from "../config";
import { resizeBufferToMax1Mp } from "./imagePrep";
import {
  downloadR2ObjectToBuffer,
  getR2PublicUrl,
  isR2Configured,
  uploadBufferToR2,
} from "./r2";

const ANNOTATOR_SYSTEM_PROMPT = `You are a visual scene cataloger for Era V Studio (an original West Coast cinema & multi-world tribute art platform).
Analyze the provided template image and return a strict JSON description matching the requested schema.

CRITICAL RULES:
1. ZERO PROHIBITED IP NAMES: Never mention any real-world video game franchise, publisher, studio, trademarked character name, or trademarked/fictional city name (never transcribe hillside landmark letters verbatim; describe them generically as "white hillside landmark lettering"). Describe everything purely by visual appearance, clothing, lighting, and setting.
2. SAFE CONTENT HYGIENE: Never emit weapon, crime, robbery, or violence trigger words. If a prop looks questionable, flag complianceFlags.hasVisibleWeapon = true and describe the pose neutrally without naming weapons.
3. VISUAL STYLE ACCURACY ("photorealistic" vs "stylized_game_art"):
   - Set style = "photorealistic" whenever the image looks like a real photograph, live-action cinema frame, or hyper-realistic render with natural human skin pores, real fabric weave, and optical lighting.
   - Set style = "stylized_game_art" ONLY when the image visibly has 2D painted brushwork, cel-shading, or drawn ink outlines.
4. SLOT & MODE IDENTIFICATION:
   - "solo_swap": One primary replaceable foreground lead (including 3+ person crew selfies where ONE foreground person holds the camera—set that primary camera-holder as slotId "solo", and list all other crew companions in fixedElements with their exact appearance and clothing!).
   - "duo_swap": Two replaceable foreground leads ("male_lead" and "female_lead") in a genuine two-lead duo/couple composition. NEVER assign "female_lead" to a male crew companion just to create two slots.
   - "group_insert": Use ONLY when there is an intentionally empty/open foreground space meant to insert a new person beside fixed crew members without replacing anyone.
   - "world_destination": Pure destination scenery/environment with no replaceable foreground character.
   - For each replaceable slot, describe exact position, exact clothing, poseAndExpression (explicitly noting if they wear dark sunglasses!), genderPresentation ("male" | "female" | "neutral"), and EVERY disconnected exposed skin part in visibleSkinAreas (e.g. ["face and ears", "open-collar neck", "extended bottom-left forearm from rolled suit sleeve", "raised ringed hand making shaka/thumbs-up gesture"]).
5. FIXED ELEMENTS: Explicitly list every non-replaced background/companion character (position, build, hair, outfit, gesture), vehicles, architecture, pools, helicopters, skyline landmarks, and hillside signs that image editors must preserve 100% untouched.
6. COMPLIANCE FLAGS: Report visible logos/text overlays, watermarks, or weapon-like props honestly in complianceFlags.`;

function inferAspectRatio(width: number, height: number): TargetAspectRatio {
  const ratio = width / height;
  const targets: Array<{ label: TargetAspectRatio; value: number }> = [
    { label: "4:5", value: 4 / 5 },
    { label: "9:16", value: 9 / 16 },
    { label: "16:9", value: 16 / 9 },
  ];

  let best = targets[0];
  let smallestDiff = Math.abs(ratio - best.value);
  for (const candidate of targets.slice(1)) {
    const diff = Math.abs(ratio - candidate.value);
    if (diff < smallestDiff) {
      best = candidate;
      smallestDiff = diff;
    }
  }
  return best.label;
}

function buildMockPayload(
  templateId: string,
  role: "base" | "destination"
): GeminiAnnotationPayload {
  if (role === "destination") {
    return GeminiAnnotationPayloadSchema.parse({
      mode: "world_destination",
      style: "stylized_game_art",
      lightingAndPalette:
        "Warm coral twilight sky, neon palm reflections, sunlit coastal highway",
      replaceableSlots: [],
      fixedElements: [
        "Tropical palm-lined boulevard",
        "Distant ocean horizon",
        "Vintage convertible silhouette",
      ],
      sceneSummary: `[MOCK] Destination coastal chapter scenery for ${templateId}.`,
      complianceFlags: {
        hasVisibleLogoOrText: false,
        hasWatermark: false,
        hasVisibleWeapon: false,
        notes: null,
      },
    });
  }

  return GeminiAnnotationPayloadSchema.parse({
    mode: "solo_swap",
    style: "stylized_game_art",
    lightingAndPalette:
      "Golden-hour amber rim lighting with deep obsidian shadows and hand-inked contours",
    replaceableSlots: [
      {
        slotId: "solo",
        position: "centered foreground portrait",
        clothing: "tailored open-collar sunset silk shirt",
        poseAndExpression: "confident relaxed smile facing the camera",
        visibleSkinAreas: ["face", "neck", "forearms"],
        genderPresentation: "neutral",
      },
    ],
    fixedElements: [
      "West Coast hillside overlook",
      "Palm tree silhouettes",
      "Warm sunset skyline",
    ],
    sceneSummary: `[MOCK] Golden-hour West Coast tribute scene for ${templateId}.`,
    complianceFlags: {
      hasVisibleLogoOrText: false,
      hasWatermark: false,
      hasVisibleWeapon: false,
      notes: null,
    },
  });
}

export interface AnnotateTemplateFromR2Input {
  templateId: string;
  role: "base" | "destination";
  sourceR2Key: string;
  defaultAspectRatio?: TargetAspectRatio;
}

export interface AnnotateTemplateFromR2Result {
  annotation: TemplateAssetAnnotation;
  normalizedKey: string;
  r2Url: string;
}

export async function annotateTemplateFromR2(
  input: AnnotateTemplateFromR2Input
): Promise<AnnotateTemplateFromR2Result> {
  const { templateId, role, sourceR2Key, defaultAspectRatio } = input;
  const normalizedKey = `templates/${templateId}/${role}.webp`;

  if (workerConfig.aiMockMode && !isR2Configured()) {
    const mockPayload = buildMockPayload(templateId, role);
    const r2Url = getR2PublicUrl(normalizedKey);
    const annotation = TemplateAssetAnnotationSchema.parse({
      ...mockPayload,
      templateId,
      role,
      localPath: normalizedKey,
      sha256: crypto
        .createHash("sha256")
        .update(`${templateId}:${role}:mock`)
        .digest("hex"),
      r2Url,
      width: 896,
      height: 1120,
      aspectRatio: defaultAspectRatio ?? "4:5",
      annotatedAt: new Date().toISOString(),
    });
    return { annotation, normalizedKey, r2Url };
  }

  const rawBuffer = await downloadR2ObjectToBuffer(sourceR2Key);
  const sha256 = crypto.createHash("sha256").update(rawBuffer).digest("hex");
  const prepared = await resizeBufferToMax1Mp(rawBuffer);

  const uploaded = await uploadBufferToR2({
    key: normalizedKey,
    body: prepared.buffer,
    contentType: "image/webp",
    cacheControl: "public, max-age=31536000, immutable",
  });
  const r2Url = `${uploaded.publicUrl}?v=${sha256.slice(0, 8)}`;

  const aspectRatio: TargetAspectRatio =
    role === "base" && defaultAspectRatio
      ? defaultAspectRatio
      : inferAspectRatio(prepared.width, prepared.height);

  let payload: GeminiAnnotationPayload;
  if (workerConfig.aiMockMode) {
    payload = buildMockPayload(templateId, role);
  } else {
    if (!workerConfig.geminiApiKey) {
      throw new Error(
        "GEMINI_API_KEY is required on the worker to annotate templates when AI_MOCK_MODE=false."
      );
    }

    const ai = new GoogleGenAI({ apiKey: workerConfig.geminiApiKey });
    const response = await ai.models.generateContent({
      model: workerConfig.geminiAnnotatorModel,
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: "image/webp",
                data: prepared.buffer.toString("base64"),
              },
            },
            {
              text: `Annotate template "${templateId}" (role: "${role}").`,
            },
          ],
        },
      ],
      config: {
        systemInstruction: ANNOTATOR_SYSTEM_PROMPT,
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(GeminiAnnotationPayloadSchema),
        temperature: 0.2,
      },
    });

    const text = response.text?.trim();
    if (!text) {
      throw new Error(
        `Gemini returned an empty annotation payload for ${templateId}/${role}`
      );
    }
    payload = GeminiAnnotationPayloadSchema.parse(JSON.parse(text));
  }

  const annotation = TemplateAssetAnnotationSchema.parse({
    ...payload,
    templateId,
    role,
    localPath: normalizedKey,
    sha256,
    r2Url,
    width: prepared.width,
    height: prepared.height,
    aspectRatio,
    annotatedAt: new Date().toISOString(),
  });

  return {
    annotation,
    normalizedKey,
    r2Url,
  };
}
