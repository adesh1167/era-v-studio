import crypto from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import {
  GeminiAnnotationPayloadSchema,
  TemplateAssetAnnotationSchema,
  sanitizeDetectedFaces,
  type GeminiAnnotationPayload,
  type TargetAspectRatio,
  type TemplateAssetAnnotation,
} from "@retro-studio/shared";
import { z } from "zod";
import { workerConfig } from "../config";
import { saveAnnotationDebugTrace, serializeDebugError } from "./debugTrace";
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
4. SLOT & MODE IDENTIFICATION (CHARACTER-COUNT FLEXIBLE: 0, 1, 2, 3, 4, 5+):
   - A scene may contain ANY number of people (0, 1, 2, 3, 4, 5, or more)—never assume a fixed 3-person composition.
   - "solo_swap": One primary replaceable foreground lead (or a group composition of 3, 4, 5+ people where one primary foreground lead holds the camera—set that primary camera-holder as slotId "solo", and list all other companions in fixedElements with their exact appearance and clothing!).
   - "duo_swap": Two replaceable foreground leads ("male_lead" and "female_lead") in a genuine two-lead duo/couple composition. NEVER assign "female_lead" to a male crew companion just to create two slots.
   - "group_insert": Use ONLY when there is an intentionally empty/open foreground space meant to insert a new person beside fixed crew members without replacing anyone.
   - "world_destination": Pure destination scenery/environment with no replaceable foreground character (or destination scenery with background figures).
   - For each replaceable slot, describe exact position, exact clothing, poseAndExpression (explicitly noting if they wear dark sunglasses!), genderPresentation ("male" | "female" | "neutral"), and EVERY disconnected exposed skin part in visibleSkinAreas (e.g. ["face and ears", "open-collar neck", "extended bottom-left forearm from rolled suit sleeve", "raised ringed hand making shaka/thumbs-up gesture"]).
5. FIXED ELEMENTS: Explicitly list every non-replaced background/companion character (position, build, hair, outfit, gesture), vehicles, architecture, landmarks, and background props that image editors must preserve 100% untouched.
6. COMPLIANCE FLAGS: Report visible logos/text overlays, watermarks, or weapon-like props honestly in complianceFlags.
7. FACE BOUNDING BOXES (detectedFaces):
   - When role = "base": Detect EVERY clearly visible human face in the image (whether 1, 2, 3, 4, 5, or more), ordered left-to-right ("face_1", "face_2", "face_3", ...). For each face, return:
     - faceId: "face_1", "face_2", ...
     - label: Short, human-friendly label (e.g. "Left man in grey suit", "Center woman in leather jacket", "Right man in beige tee") with zero prohibited IP names.
     - position: Exact position in frame.
     - clothing: Exact clothing worn by that character.
     - poseAndExpression: Exact pose, expression, and whether they wear sunglasses.
     - visibleSkinAreas: Every disconnected exposed skin region for that character (face, neck, forearms, hands, etc.).
     - genderPresentation: "male" | "female" | "neutral".
     - box: Tight normalized face bounding box on a 0..1000 scale { ymin, xmin, ymax, xmax } where 0 is top/left and 1000 is bottom/right, tightly framing the head/face.
   - When role = "destination": Return detectedFaces = [] (face bounding boxes are only required on the base image).
8. CAMERA GEOMETRY, INSERTION ZONES, COUPLE FIT & WARDROBE STYLE:
   - When role = "base":
     - cameraGeometry:
       - shotType: one of "close_up" | "medium_bust" | "waist_up" | "three_quarter" | "full_body".
       - lensFeel: concise lens description (e.g. "24mm wide handheld selfie" or "50mm cinematic portrait").
       - cameraAngle: concise angle description (e.g. "eye-level slight low angle").
       - lightingDirection: concise lighting direction and quality (e.g. "high bright sunlight from upper-left with soft ambient fill").
     - insertionZones: list genuinely open spaces where a new person can stand naturally without overlapping existing faces. For each zone:
       - zoneId: one of "left" | "right" | "foreground_left" | "foreground_right" | "center_foreground".
       - depthPlane: "foreground" | "midground".
       - availableWidthPct: estimated open horizontal frame width (0..100).
       - referenceFaceId: nearest detectedFaces[].faceId to match head scale and eye-line against, or null when 0 faces exist.
       - recommendedPose: concise natural pose fitting the scene (e.g. "relaxed shoulder-angled stance smiling toward camera").
     - canFitCoupleAddition: Set canFitCoupleAddition = true whenever there is at least 15% open flanking space (foreground OR midground) on both the left and right sides of the existing subjects where two people can stand beside the group—even if an existing character's arm or shoulder extends near the bottom edge. Otherwise false.
     - wardrobeStyle: concise era and setting wardrobe theme matching the scene (e.g. "modern casual coastal", "1899 western frontier", "cyberpunk streetwear", "tactical urban", "retro 80s neon resort").
   - When role = "destination": Return cameraGeometry = null, insertionZones = [], canFitCoupleAddition = false, wardrobeStyle = null.`;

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
      detectedFaces: [],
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
      cameraGeometry: null,
      insertionZones: [],
      canFitCoupleAddition: false,
      wardrobeStyle: null,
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
    detectedFaces: [
      {
        faceId: "face_1",
        label: "Left foreground character in tailored jacket",
        position: "foreground left",
        clothing: "tailored open-collar sunset silk shirt and jacket",
        poseAndExpression: "confident relaxed smile facing the camera",
        visibleSkinAreas: ["face", "neck", "forearms", "hands"],
        genderPresentation: "male",
        box: { ymin: 180, xmin: 170, ymax: 430, xmax: 410 },
      },
      {
        faceId: "face_2",
        label: "Right foreground character in casual tee",
        position: "foreground right",
        clothing: "casual vintage coastal tee",
        poseAndExpression: "warm celebratory grin facing the camera",
        visibleSkinAreas: ["face", "neck", "arms"],
        genderPresentation: "female",
        box: { ymin: 200, xmin: 560, ymax: 440, xmax: 790 },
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
    cameraGeometry: {
      shotType: "waist_up",
      lensFeel: "28mm handheld portrait",
      cameraAngle: "eye-level",
      lightingDirection: "warm golden-hour rim light from upper-right",
    },
    insertionZones: [
      {
        zoneId: "left",
        depthPlane: "foreground",
        availableWidthPct: 24,
        referenceFaceId: "face_1",
        recommendedPose: "relaxed stance angled slightly inward smiling toward camera",
      },
      {
        zoneId: "right",
        depthPlane: "foreground",
        availableWidthPct: 24,
        referenceFaceId: "face_2",
        recommendedPose: "natural friendly stance beside the right subject",
      },
    ],
    canFitCoupleAddition: true,
    wardrobeStyle: "modern casual coastal",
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
  const startMs = Date.now();
  const { templateId, role, sourceR2Key, defaultAspectRatio } = input;
  const normalizedKey = `templates/${templateId}/${role}.webp`;
  const traceId = `${templateId}__${role}__${startMs}_${crypto.randomBytes(3).toString("hex")}`;
  const temperature = 0.2;
  const userPrompt =
    role === "base"
      ? `Annotate base template "${templateId}" (role: "base"). Detect and return tight 0..1000 face bounding boxes in detectedFaces for EVERY clearly visible face (1, 2, 3, 4, 5, or more) ordered left-to-right, and populate cameraGeometry, insertionZones, canFitCoupleAddition, and wardrobeStyle.`
      : `Annotate destination template "${templateId}" (role: "destination"). Return detectedFaces = [], cameraGeometry = null, insertionZones = [], canFitCoupleAddition = false, and wardrobeStyle = null.`;

  let r2Url: string | undefined;
  let sha256: string | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let aspectRatio: TargetAspectRatio | undefined;
  let preparedBytes: number | undefined;
  let rawResponseText: string | null = null;
  let usageMetadata: Record<string, unknown> | null = null;

  try {
    if (workerConfig.aiMockMode && !isR2Configured()) {
      const mockPayload = buildMockPayload(templateId, role);
      r2Url = getR2PublicUrl(normalizedKey);
      sha256 = crypto
        .createHash("sha256")
        .update(`${templateId}:${role}:mock`)
        .digest("hex");
      width = 896;
      height = 1120;
      aspectRatio = defaultAspectRatio ?? "auto";

      const annotation = TemplateAssetAnnotationSchema.parse({
        ...mockPayload,
        templateId,
        role,
        localPath: normalizedKey,
        sha256,
        r2Url,
        width,
        height,
        aspectRatio,
        annotatedAt: new Date().toISOString(),
      });

      await saveAnnotationDebugTrace({
        traceId,
        templateId,
        role,
        sourceR2Key,
        normalizedKey,
        r2Url,
        sha256,
        width,
        height,
        aspectRatio,
        model: workerConfig.geminiAnnotatorModel,
        temperature,
        mockMode: true,
        systemPrompt: ANNOTATOR_SYSTEM_PROMPT,
        userPrompt,
        rawResponseText: JSON.stringify(mockPayload),
        parsedAnnotation: annotation,
        usageMetadata: null,
        latencyMs: Date.now() - startMs,
        status: "completed",
        createdAt: new Date().toISOString(),
      });

      return { annotation, normalizedKey, r2Url };
    }

    const rawBuffer = await downloadR2ObjectToBuffer(sourceR2Key);
    sha256 = crypto.createHash("sha256").update(rawBuffer).digest("hex");
    const prepared = await resizeBufferToMax1Mp(rawBuffer);
    width = prepared.width;
    height = prepared.height;
    preparedBytes = prepared.buffer.length;

    const uploaded = await uploadBufferToR2({
      key: normalizedKey,
      body: prepared.buffer,
      contentType: "image/webp",
      cacheControl: "public, max-age=31536000, immutable",
    });
    r2Url = `${uploaded.publicUrl}?v=${sha256.slice(0, 8)}`;

    aspectRatio =
      role === "base" && defaultAspectRatio
        ? defaultAspectRatio
        : "auto";

    let payload: GeminiAnnotationPayload;
    if (workerConfig.aiMockMode) {
      payload = buildMockPayload(templateId, role);
      rawResponseText = JSON.stringify(payload);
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
                text: userPrompt,
              },
            ],
          },
        ],
        config: {
          systemInstruction: ANNOTATOR_SYSTEM_PROMPT,
          responseMimeType: "application/json",
          responseJsonSchema: z.toJSONSchema(GeminiAnnotationPayloadSchema),
          temperature,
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
        throw new Error(
          `Gemini returned an empty annotation payload for ${templateId}/${role}`
        );
      }
      const parsedPayload = GeminiAnnotationPayloadSchema.parse(
        JSON.parse(rawResponseText)
      );
      const faces =
        role === "base"
          ? sanitizeDetectedFaces(parsedPayload.detectedFaces)
          : [];
      const zones = role === "base" ? (parsedPayload.insertionZones ?? []) : [];
      const hasLeftZone = zones.some(
        (z) =>
          (z.zoneId === "left" || z.zoneId === "foreground_left") &&
          z.availableWidthPct >= 15
      );
      const hasRightZone = zones.some(
        (z) =>
          (z.zoneId === "right" || z.zoneId === "foreground_right") &&
          z.availableWidthPct >= 15
      );
      const minFaceX =
        faces.length > 0 ? Math.min(...faces.map((f) => f.box.xmin)) : 1000;
      const maxFaceX =
        faces.length > 0 ? Math.max(...faces.map((f) => f.box.xmax)) : 0;
      const hasWideMargins =
        faces.length > 0 && minFaceX >= 180 && 1000 - maxFaceX >= 180;
      const canFitCoupleAddition =
        role === "base"
          ? Boolean(parsedPayload.canFitCoupleAddition) ||
            (hasLeftZone && hasRightZone) ||
            hasWideMargins
          : false;

      payload = {
        ...parsedPayload,
        detectedFaces: faces,
        canFitCoupleAddition,
        ...(role === "destination"
          ? {
              cameraGeometry: null,
              insertionZones: [],
              wardrobeStyle: null,
            }
          : {}),
      };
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

    await saveAnnotationDebugTrace({
      traceId,
      templateId,
      role,
      sourceR2Key,
      normalizedKey,
      r2Url,
      sha256,
      width,
      height,
      aspectRatio,
      preparedBytes,
      model: workerConfig.geminiAnnotatorModel,
      temperature,
      mockMode: workerConfig.aiMockMode,
      systemPrompt: ANNOTATOR_SYSTEM_PROMPT,
      userPrompt,
      rawResponseText,
      parsedAnnotation: annotation,
      usageMetadata,
      latencyMs: Date.now() - startMs,
      status: "completed",
      createdAt: new Date().toISOString(),
    });

    return {
      annotation,
      normalizedKey,
      r2Url,
    };
  } catch (error) {
    await saveAnnotationDebugTrace({
      traceId,
      templateId,
      role,
      sourceR2Key,
      normalizedKey,
      ...(r2Url ? { r2Url } : {}),
      ...(sha256 ? { sha256 } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(aspectRatio ? { aspectRatio } : {}),
      ...(preparedBytes !== undefined ? { preparedBytes } : {}),
      model: workerConfig.geminiAnnotatorModel,
      temperature,
      mockMode: workerConfig.aiMockMode,
      systemPrompt: ANNOTATOR_SYSTEM_PROMPT,
      userPrompt,
      rawResponseText,
      usageMetadata,
      latencyMs: Date.now() - startMs,
      status: "failed",
      error: serializeDebugError(error),
      createdAt: new Date().toISOString(),
    });
    throw error;
  }
}
