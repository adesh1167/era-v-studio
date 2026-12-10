import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  AdminRoleSchema,
  getAdminPermissions,
  type AdminAuditLog,
  type AdminAuditTargetType,
  type AdminPermissions,
  type AdminRole,
} from "@retro-studio/shared";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";

export interface AuthenticatedAdmin {
  uid: string;
  email: string;
  displayName: string | null;
  role: AdminRole;
  isBootstrap: boolean;
  permissions: AdminPermissions;
}

export type VerifyAdminResult =
  | { ok: true; admin: AuthenticatedAdmin }
  | { ok: false; response: NextResponse };

export function getBootstrapUids(): Set<string> {
  const raw = process.env.ADMIN_BOOTSTRAP_UIDS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function getSupportCreditGrantCap(): number {
  const parsed = Number.parseInt(
    process.env.SUPPORT_CREDIT_GRANT_CAP ?? "100",
    10
  );
  if (!Number.isFinite(parsed)) {
    return 100;
  }
  return Math.min(10_000, Math.max(1, parsed));
}

export function toIsoString(value: unknown, fallback = ""): string {
  if (!value) return fallback;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

export async function verifyAdminRequest(
  req: NextRequest,
  allowedRoles?: AdminRole[]
): Promise<VerifyAdminResult> {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid or expired session token." },
        { status: 401 }
      ),
    };
  }

  if (!decoded) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      ),
    };
  }

  if (decoded.email_verified !== true) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Verified email is required for admin access." },
        { status: 403 }
      ),
    };
  }

  try {
    const claimParsed = AdminRoleSchema.safeParse(decoded.adminRole);
    const bootstrapUids = getBootstrapUids();
    const isBootstrap = !claimParsed.success && bootstrapUids.has(decoded.uid);
    const role: AdminRole | null = claimParsed.success
      ? claimParsed.data
      : isBootstrap
        ? "super_admin"
        : null;

    if (!role) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Admin privileges required." },
          { status: 403 }
        ),
      };
    }

    if (allowedRoles && !allowedRoles.includes(role)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Insufficient role permissions for this action." },
          { status: 403 }
        ),
      };
    }

    const permissions = getAdminPermissions(role, getSupportCreditGrantCap());

    return {
      ok: true,
      admin: {
        uid: decoded.uid,
        email: decoded.email ?? "",
        displayName: typeof decoded.name === "string" ? decoded.name : null,
        role,
        isBootstrap,
        permissions,
      },
    };
  } catch (error) {
    console.error("[adminAuth] Unexpected error in verifyAdminRequest:", error);
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            process.env.NODE_ENV !== "production" && error instanceof Error
              ? `Admin auth internal error: ${error.message}`
              : "Unable to verify admin permissions.",
        },
        { status: 500 }
      ),
    };
  }
}

export async function writeAdminAuditLog(params: {
  admin: Pick<AuthenticatedAdmin, "uid" | "email" | "role">;
  action: string;
  targetType: AdminAuditTargetType;
  targetId: string;
  reason: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}): Promise<AdminAuditLog> {
  const db = getAdminDb();
  const ref = db.collection("admin_audit_logs").doc();
  const createdAt = new Date().toISOString();

  const entry: AdminAuditLog = {
    id: ref.id,
    actorUid: params.admin.uid,
    actorEmail: params.admin.email,
    actorRole: params.admin.role,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    reason: params.reason.trim().slice(0, 300),
    before: params.before ?? null,
    after: params.after ?? null,
    createdAt,
  };

  await ref.set({
    ...entry,
    createdAtTs: FieldValue.serverTimestamp(),
  });

  return entry;
}
