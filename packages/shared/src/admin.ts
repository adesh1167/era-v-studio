import { z } from "zod";
import {
  CharacterPlacementActionSchema,
  TargetAspectRatioSchema,
  TemplateAnnotationEntrySchema,
  TemplatePlacementSupportSchema,
  type TemplateAnnotationEntry,
} from "./annotations";
import type {
  CreditTransaction,
  GenerationJob,
  RetroTemplate,
} from "./types";

export const AdminRoleSchema = z.enum([
  "super_admin",
  "support",
  "content_editor",
]);
export type AdminRole = z.infer<typeof AdminRoleSchema>;

export const AdminCreditReasonSchema = z.enum([
  "failed_job_comp",
  "payment_sync",
  "promo_bonus",
  "dispute_refund",
  "manual_correction",
]);
export type AdminCreditReason = z.infer<typeof AdminCreditReasonSchema>;

export const AdminCreditAdjustmentSchema = z.object({
  delta: z
    .number()
    .int()
    .refine((v) => v !== 0, "Delta cannot be zero"),
  reason: AdminCreditReasonSchema,
  note: z.string().trim().min(3).max(300),
});
export type AdminCreditAdjustmentPayload = z.infer<
  typeof AdminCreditAdjustmentSchema
>;

export const AdminTeamMutationSchema = z
  .object({
    action: z.enum(["appoint", "update", "revoke"]),
    email: z.string().trim().email().optional(),
    uid: z.string().trim().min(1).max(128).optional(),
    role: AdminRoleSchema.optional(),
    reason: z.string().trim().min(3).max(300),
  })
  .refine((data) => Boolean(data.email || data.uid), {
    message: "Either email or uid is required.",
  })
  .refine((data) => data.action === "revoke" || Boolean(data.role), {
    message: "Role is required when appointing or updating an admin.",
  });
export type AdminTeamMutationPayload = z.infer<typeof AdminTeamMutationSchema>;

export const SystemRuntimeSettingsUpdateSchema = z.object({
  pauseJobDispatch: z.boolean(),
  maintenanceBanner: z.string().trim().max(240).nullable(),
  reason: z.string().trim().min(3).max(300),
});
export type SystemRuntimeSettingsUpdatePayload = z.infer<
  typeof SystemRuntimeSettingsUpdateSchema
>;

export interface AdminPermissions {
  canViewOverview: boolean;
  canManageSupport: boolean;
  canAdjustCredits: boolean;
  maxSupportCreditDelta: number | null;
  canManageTemplates: boolean;
  canManageTeam: boolean;
  canManageSettings: boolean;
  canViewAllAuditLogs: boolean;
}

export interface AdminMeResponse {
  uid: string;
  email: string;
  displayName: string | null;
  role: AdminRole;
  isBootstrap: boolean;
  permissions: AdminPermissions;
}

export interface SystemRuntimeSettings {
  pauseJobDispatch: boolean;
  maintenanceBanner: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface AdminTeamMember {
  uid: string;
  email: string;
  displayName: string | null;
  role: AdminRole;
  isBootstrap?: boolean;
  appointedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type AdminAuditTargetType =
  | "user"
  | "job"
  | "transaction"
  | "team"
  | "settings"
  | "template"
  | "showcase"
  | "support_ticket";

export const TemplatePublishStatusSchema = z.enum([
  "draft",
  "live",
  "archived",
]);

export const TemplateIdSlugSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Template ID must be lowercase kebab-case (e.g. sunset-rooftop-selfie)."
  );

const GameWorldIdSchema = z.enum([
  "west-coast-heist",
  "frontier-outlaws",
  "midnight-drift",
  "post-apocalyptic-wasteland",
]);

const TemplateCategorySchema = z.enum([
  "squad",
  "transition",
  "portrait",
  "mansion",
  "getaway",
  "desert",
]);

const TemplateFormatTagSchema = z.enum([
  "Selfie Flagship",
  "Video Transition",
  "HD Portrait",
  "Selfie & Video",
]);

const OutputTypeSchema = z.enum([
  "selfie_pack",
  "video_5s",
  "video_10s",
  "video_30s",
]);

const HexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color like #F59E0B.");

export const AdminTemplateCreateSchema = z.object({
  id: TemplateIdSlugSchema,
  worldId: GameWorldIdSchema.default("west-coast-heist"),
  name: z.string().trim().min(2).max(100),
  tagline: z.string().trim().min(2).max(160),
  description: z.string().trim().min(5).max(500),
  category: TemplateCategorySchema.default("squad"),
  badge: z.string().trim().min(1).max(40).default("New Scene"),
  eraTag: z.string().trim().min(1).max(40).default("CHAPTER V"),
  formatTag: TemplateFormatTagSchema.default("Selfie & Video"),
  recommendedOutput: OutputTypeSchema.default("selfie_pack"),
  assetSlotId: z.string().trim().min(2).max(64).optional(),
  gradientFrom: HexColorSchema.default("#F59E0B"),
  gradientTo: HexColorSchema.default("#F43F5E"),
  accentHex: HexColorSchema.default("#F59E0B"),
  imagePrompt: z.string().trim().min(10).max(2000),
  videoMotionPrompt: z.string().trim().min(10).max(2000),
  negativePrompt: z
    .string()
    .trim()
    .max(1000)
    .default("blurry, distorted face, extra limbs, watermark, text, logo"),
  defaultAspectRatio: TargetAspectRatioSchema.optional(),
  supportsCouplesMode: z.boolean().optional(),
  placementSupport: TemplatePlacementSupportSchema.optional(),
  defaultPlacementAction: CharacterPlacementActionSchema.optional(),
  status: TemplatePublishStatusSchema.default("draft"),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  reason: z.string().trim().min(3).max(300).default("Create template in CMS"),
});
export type AdminTemplateCreatePayload = z.infer<
  typeof AdminTemplateCreateSchema
>;

export const AdminTemplateUpdateSchema = z.object({
  worldId: GameWorldIdSchema.optional(),
  name: z.string().trim().min(2).max(100).optional(),
  tagline: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().min(5).max(500).optional(),
  category: TemplateCategorySchema.optional(),
  badge: z.string().trim().min(1).max(40).optional(),
  eraTag: z.string().trim().min(1).max(40).optional(),
  formatTag: TemplateFormatTagSchema.optional(),
  recommendedOutput: OutputTypeSchema.optional(),
  assetSlotId: z.string().trim().min(2).max(64).optional(),
  gradientFrom: HexColorSchema.optional(),
  gradientTo: HexColorSchema.optional(),
  accentHex: HexColorSchema.optional(),
  imagePrompt: z.string().trim().min(10).max(2000).optional(),
  videoMotionPrompt: z.string().trim().min(10).max(2000).optional(),
  negativePrompt: z.string().trim().max(1000).optional(),
  defaultAspectRatio: TargetAspectRatioSchema.optional(),
  supportsCouplesMode: z.boolean().optional(),
  placementSupport: TemplatePlacementSupportSchema.optional(),
  defaultPlacementAction: CharacterPlacementActionSchema.optional(),
  status: TemplatePublishStatusSchema.optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  previewImageUrl: z.string().trim().max(2048).nullable().optional(),
  previewVideoUrl: z.string().trim().max(2048).nullable().optional(),
  annotations: TemplateAnnotationEntrySchema.optional(),
  reason: z.string().trim().min(3).max(300),
});
export type AdminTemplateUpdatePayload = z.infer<
  typeof AdminTemplateUpdateSchema
>;

export const AdminTemplateUploadSlotSchema = z.enum([
  "preview",
  "preview_video",
  "base",
  "destination",
]);
export type AdminTemplateUploadSlot = z.infer<
  typeof AdminTemplateUploadSlotSchema
>;

export const AdminTemplateUploadUrlSchema = z.object({
  slot: AdminTemplateUploadSlotSchema,
  contentType: z.string().trim().min(3).max(100),
  fileSize: z.number().int().positive(),
});
export type AdminTemplateUploadUrlPayload = z.infer<
  typeof AdminTemplateUploadUrlSchema
>;

export const AdminTemplateAnnotateRequestSchema = z.object({
  role: z.enum(["base", "destination"]),
  sourceR2Key: z.string().trim().min(3).max(500).optional(),
  force: z.boolean().optional(),
  defaultAspectRatio: TargetAspectRatioSchema.optional(),
  reason: z.string().trim().min(3).max(300).optional(),
});
export type AdminTemplateAnnotateRequestPayload = z.infer<
  typeof AdminTemplateAnnotateRequestSchema
>;

export interface AdminTemplateSummary extends RetroTemplate {
  hasOverride: boolean;
  isBuiltIn: boolean;
  hasBaseAnnotation: boolean;
  hasDestinationAnnotation: boolean;
  isBaseLocked: boolean;
  hasComplianceWarning: boolean;
}

export interface AdminTemplateDetailResponse {
  template: AdminTemplateSummary;
  annotations: TemplateAnnotationEntry;
  r2ManifestGeneratedAt: string;
}

export interface AdminAuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetType: AdminAuditTargetType;
  targetId: string;
  reason: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminUserSummary {
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
  credits: number;
  createdAt: string;
  updatedAt: string;
  matchContext?: string;
}

export interface AdminJobView extends GenerationJob {
  rawSelfieAvailable: boolean;
  rawSelfie2Available?: boolean;
  isStuck: boolean;
}

export interface AdminCustomerDetail {
  user: AdminUserSummary & {
    emailVerified: boolean;
    disabled: boolean;
    lastSignInTime: string | null;
    adminRole: AdminRole | null;
  };
  jobs: AdminJobView[];
  transactions: CreditTransaction[];
  auditLogs: AdminAuditLog[];
}

export interface AdminWorkerHealth {
  ok: boolean;
  status?: string;
  mockMode?: boolean;
  sharedVersion?: string;
  latencyMs: number;
  error?: string;
}

export interface AdminOverviewData {
  jobs24h: {
    total: number;
    queued: number;
    inProgress: number;
    completed: number;
    failed: number;
    refunded: number;
    failureRatePct: number;
  };
  stuckJobsCount: number;
  failedUnrefundedCount: number;
  revenue24h: {
    usd: number;
    ngn: number;
    count: number;
  };
  revenue7d: {
    usd: number;
    ngn: number;
    count: number;
  };
  pendingTransactionsCount: number;
  stalePendingTransactionsCount: number;
  workerHealth: AdminWorkerHealth;
  systemSettings: SystemRuntimeSettings;
}

export function getAdminPermissions(
  role: AdminRole,
  supportCreditCap = 100
): AdminPermissions {
  switch (role) {
    case "super_admin":
      return {
        canViewOverview: true,
        canManageSupport: true,
        canAdjustCredits: true,
        maxSupportCreditDelta: null,
        canManageTemplates: true,
        canManageTeam: true,
        canManageSettings: true,
        canViewAllAuditLogs: true,
      };
    case "support":
      return {
        canViewOverview: true,
        canManageSupport: true,
        canAdjustCredits: true,
        maxSupportCreditDelta: supportCreditCap,
        canManageTemplates: false,
        canManageTeam: false,
        canManageSettings: false,
        canViewAllAuditLogs: false,
      };
    case "content_editor":
      return {
        canViewOverview: true,
        canManageSupport: false,
        canAdjustCredits: false,
        maxSupportCreditDelta: 0,
        canManageTemplates: true,
        canManageTeam: false,
        canManageSettings: false,
        canViewAllAuditLogs: false,
      };
  }
}
