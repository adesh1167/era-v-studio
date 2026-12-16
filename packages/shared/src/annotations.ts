import { z } from "zod";

export const TemplateModeSchema = z.enum([
  "solo_swap",
  "duo_swap",
  "group_insert",
  "world_destination",
]);
export type TemplateMode = z.infer<typeof TemplateModeSchema>;

export const TemplateStyleSchema = z.enum([
  "photorealistic",
  "stylized_game_art",
]);
export type TemplateStyle = z.infer<typeof TemplateStyleSchema>;

export const CharacterSlotSchema = z.enum([
  "auto",
  "solo",
  "male_lead",
  "female_lead",
  "duo_both",
]);
export type CharacterSlot = z.infer<typeof CharacterSlotSchema>;

export const ResolvedCharacterSlotSchema = z.enum([
  "solo",
  "male_lead",
  "female_lead",
  "duo_both",
]);
export type ResolvedCharacterSlot = z.infer<typeof ResolvedCharacterSlotSchema>;

export const CharacterPlacementActionSchema = z.enum(["replace", "add"]);
export type CharacterPlacementAction = z.infer<
  typeof CharacterPlacementActionSchema
>;

export const TemplatePlacementSupportSchema = z.enum([
  "replace",
  "add",
  "both",
]);
export type TemplatePlacementSupport = z.infer<
  typeof TemplatePlacementSupportSchema
>;

export const TARGET_ASPECT_RATIOS = [
  "auto",
  "4:5",
  "5:4",
  "1:1",
  "3:4",
  "4:3",
  "2:3",
  "3:2",
  "9:16",
  "16:9",
  "21:9",
] as const;

export const TargetAspectRatioSchema = z.enum(TARGET_ASPECT_RATIOS);
export type TargetAspectRatio = z.infer<typeof TargetAspectRatioSchema>;

export type ConcreteAspectRatio = Exclude<TargetAspectRatio, "auto">;

export const TARGET_ASPECT_RATIO_OPTIONS: ReadonlyArray<{
  value: TargetAspectRatio;
  label: string;
}> = [
  { value: "auto", label: "Match Base Image (Default)" },
  { value: "4:5", label: "4:5 (Portrait Feed)" },
  { value: "5:4", label: "5:4 (Landscape Classic)" },
  { value: "1:1", label: "1:1 (Square)" },
  { value: "3:4", label: "3:4 (Portrait Photo)" },
  { value: "4:3", label: "4:3 (Landscape Photo)" },
  { value: "2:3", label: "2:3 (Tall Portrait)" },
  { value: "3:2", label: "3:2 (DSLR Landscape)" },
  { value: "9:16", label: "9:16 (Vertical Story / Reel)" },
  { value: "16:9", label: "16:9 (Widescreen Cinema)" },
  { value: "21:9", label: "21:9 (Ultrawide Cinema)" },
];

export function inferAspectRatioFromDimensions(
  width: number,
  height: number
): ConcreteAspectRatio {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return "4:5";
  }
  const ratio = width / height;
  const targets: Array<{ label: ConcreteAspectRatio; value: number }> = [
    { label: "1:1", value: 1 },
    { label: "4:5", value: 4 / 5 },
    { label: "5:4", value: 5 / 4 },
    { label: "3:4", value: 3 / 4 },
    { label: "4:3", value: 4 / 3 },
    { label: "2:3", value: 2 / 3 },
    { label: "3:2", value: 3 / 2 },
    { label: "9:16", value: 9 / 16 },
    { label: "16:9", value: 16 / 9 },
    { label: "21:9", value: 21 / 9 },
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

export const ReplaceableSlotIdSchema = z.enum([
  "solo",
  "male_lead",
  "female_lead",
]);
export type ReplaceableSlotId = z.infer<typeof ReplaceableSlotIdSchema>;

export const FaceBoundingBoxSchema = z.object({
  ymin: z.number().min(0).max(1000),
  xmin: z.number().min(0).max(1000),
  ymax: z.number().min(0).max(1000),
  xmax: z.number().min(0).max(1000),
});
export type FaceBoundingBox = z.infer<typeof FaceBoundingBoxSchema>;

export const DetectedFaceAnnotationSchema = z.object({
  faceId: z.string(),
  label: z.string(),
  position: z.string(),
  clothing: z.string(),
  poseAndExpression: z.string(),
  visibleSkinAreas: z.array(z.string()),
  genderPresentation: z.enum(["male", "female", "neutral"]),
  box: FaceBoundingBoxSchema,
});
export type DetectedFaceAnnotation = z.infer<
  typeof DetectedFaceAnnotationSchema
>;

export function sanitizeDetectedFaces(
  faces: DetectedFaceAnnotation[] | undefined
): DetectedFaceAnnotation[] {
  if (!faces || faces.length === 0) {
    return [];
  }

  const clamp = (value: number) =>
    Math.min(1000, Math.max(0, Math.round(value)));

  const normalized = faces
    .map((face) => {
      const ymin = clamp(face.box.ymin);
      const xmin = clamp(face.box.xmin);
      const ymax = clamp(face.box.ymax);
      const xmax = clamp(face.box.xmax);
      return {
        ...face,
        faceId: face.faceId.trim(),
        label: face.label.trim(),
        position: face.position.trim(),
        clothing: face.clothing.trim(),
        poseAndExpression: face.poseAndExpression.trim(),
        box: { ymin, xmin, ymax, xmax },
      };
    })
    .filter((face) => face.box.ymin < face.box.ymax && face.box.xmin < face.box.xmax);

  normalized.sort((a, b) => a.box.xmin - b.box.xmin || a.box.ymin - b.box.ymin);

  const seenIds = new Set<string>();
  return normalized.map((face, index) => {
    const candidate = face.faceId || `face_${index + 1}`;
    let uniqueId = candidate;
    if (seenIds.has(uniqueId)) {
      let counter = index + 1;
      while (seenIds.has(`face_${counter}`)) {
        counter++;
      }
      uniqueId = `face_${counter}`;
    }
    seenIds.add(uniqueId);
    return {
      ...face,
      faceId: uniqueId,
    };
  });
}

export const ReplaceableSlotAnnotationSchema = z.object({
  slotId: ReplaceableSlotIdSchema,
  position: z.string(),
  clothing: z.string(),
  poseAndExpression: z.string(),
  visibleSkinAreas: z.array(z.string()),
  genderPresentation: z.enum(["male", "female", "neutral"]),
});
export type ReplaceableSlotAnnotation = z.infer<
  typeof ReplaceableSlotAnnotationSchema
>;

export const ComplianceFlagsSchema = z.object({
  hasVisibleLogoOrText: z.boolean(),
  hasWatermark: z.boolean(),
  hasVisibleWeapon: z.boolean(),
  notes: z.string().nullable(),
});
export type ComplianceFlags = z.infer<typeof ComplianceFlagsSchema>;

export const CameraShotTypeSchema = z.enum([
  "close_up",
  "medium_bust",
  "waist_up",
  "three_quarter",
  "full_body",
]);
export type CameraShotType = z.infer<typeof CameraShotTypeSchema>;

export const CameraGeometrySchema = z.object({
  shotType: CameraShotTypeSchema,
  lensFeel: z.string(),
  cameraAngle: z.string(),
  lightingDirection: z.string(),
});
export type CameraGeometry = z.infer<typeof CameraGeometrySchema>;

export const InsertionZoneIdSchema = z.enum([
  "left",
  "right",
  "foreground_left",
  "foreground_right",
  "center_foreground",
]);
export type InsertionZoneId = z.infer<typeof InsertionZoneIdSchema>;

export const InsertionZoneSchema = z.object({
  zoneId: InsertionZoneIdSchema,
  depthPlane: z.enum(["foreground", "midground"]),
  availableWidthPct: z.number().min(0).max(100),
  referenceFaceId: z.string().nullable(),
  recommendedPose: z.string(),
});
export type InsertionZone = z.infer<typeof InsertionZoneSchema>;

/**
 * Structured payload returned directly by Gemini Vision in scripts/annotate-templates.ts.
 */
export const GeminiAnnotationPayloadSchema = z.object({
  mode: TemplateModeSchema,
  style: TemplateStyleSchema,
  lightingAndPalette: z.string(),
  replaceableSlots: z.array(ReplaceableSlotAnnotationSchema),
  detectedFaces: z.array(DetectedFaceAnnotationSchema).optional(),
  fixedElements: z.array(z.string()),
  sceneSummary: z.string(),
  complianceFlags: ComplianceFlagsSchema,
  cameraGeometry: CameraGeometrySchema.nullable().optional(),
  insertionZones: z.array(InsertionZoneSchema).optional(),
  canFitCoupleAddition: z.boolean().optional(),
  wardrobeStyle: z.string().nullable().optional(),
});
export type GeminiAnnotationPayload = z.infer<
  typeof GeminiAnnotationPayloadSchema
>;

export const TemplateAssetAnnotationSchema = GeminiAnnotationPayloadSchema.extend({
  templateId: z.string(),
  role: z.enum(["base", "destination"]),
  localPath: z.string(),
  sha256: z.string(),
  locked: z.boolean().optional(),
  r2Url: z.string().optional(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  aspectRatio: TargetAspectRatioSchema,
  annotatedAt: z.string(),
});
export type TemplateAssetAnnotation = z.infer<
  typeof TemplateAssetAnnotationSchema
>;

export const TemplateAnnotationEntrySchema = z.object({
  base: TemplateAssetAnnotationSchema.optional(),
  destination: TemplateAssetAnnotationSchema.optional(),
});
export type TemplateAnnotationEntry = z.infer<
  typeof TemplateAnnotationEntrySchema
>;

export const TemplateAnnotationsManifestSchema = z.object({
  version: z.literal(1),
  generatedAt: z.string(),
  templates: z.record(z.string(), TemplateAnnotationEntrySchema),
});
export type TemplateAnnotationsManifest = z.infer<
  typeof TemplateAnnotationsManifestSchema
>;

export const TemplateMetaOverrideSchema = z.object({
  worldId: z.string().optional(),
  title: z.string().optional(),
  supportedOutputTypes: z
    .array(z.enum(["selfie_pack", "video_5s", "video_10s", "video_30s"]))
    .optional(),
  defaultAspectRatio: TargetAspectRatioSchema.optional(),
});
export type TemplateMetaOverride = z.infer<typeof TemplateMetaOverrideSchema>;
