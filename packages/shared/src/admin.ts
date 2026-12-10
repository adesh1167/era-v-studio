import { z } from "zod";
import type { CreditTransaction, GenerationJob } from "./types";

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
  | "settings";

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
