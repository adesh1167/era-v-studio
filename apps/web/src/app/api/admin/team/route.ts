import { NextRequest, NextResponse } from "next/server";
import type { UserRecord } from "firebase-admin/auth";
import {
  AdminRoleSchema,
  AdminTeamMutationSchema,
  type AdminRole,
  type AdminTeamMember,
} from "@retro-studio/shared";
import {
  getBootstrapUids,
  toIsoString,
  verifyAdminRequest,
  writeAdminAuditLog,
} from "@/lib/adminAuth";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const db = getAdminDb();
    const adminAuth = getAdminAuth();
    const snap = await db.collection("admin_users").get();

    const membersByUid = new Map<string, AdminTeamMember>();
    const bootstrapUids = getBootstrapUids();

    for (const doc of snap.docs) {
      const data = doc.data() ?? {};
      const roleParsed = AdminRoleSchema.safeParse(data.role);
      const role: AdminRole = roleParsed.success ? roleParsed.data : "support";

      membersByUid.set(doc.id, {
        uid: doc.id,
        email: String(data.email ?? ""),
        displayName:
          typeof data.displayName === "string" ? data.displayName : null,
        role,
        isBootstrap: bootstrapUids.has(doc.id),
        appointedBy: String(data.appointedBy ?? "system"),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      });
    }

    const missingBootstrapUids = Array.from(bootstrapUids).filter(
      (uid) => !membersByUid.has(uid)
    );
    if (missingBootstrapUids.length > 0) {
      await Promise.all(
        missingBootstrapUids.map(async (uid) => {
          const authUser = await adminAuth.getUser(uid).catch(() => null);
          membersByUid.set(uid, {
            uid,
            email: authUser?.email ?? "",
            displayName: authUser?.displayName ?? null,
            role: "super_admin",
            isBootstrap: true,
            appointedBy: "env_bootstrap",
            createdAt: authUser?.metadata.creationTime ?? "",
            updatedAt: authUser?.metadata.lastSignInTime ?? "",
          });
        })
      );
    }

    const members = Array.from(membersByUid.values()).sort((a, b) => {
      const order: Record<AdminRole, number> = {
        super_admin: 0,
        support: 1,
        content_editor: 2,
      };
      if (order[a.role] !== order[b.role]) {
        return order[a.role] - order[b.role];
      }
      return a.email.localeCompare(b.email);
    });

    return NextResponse.json({ members });
  } catch (error) {
    console.error("[admin/team] Failed to list team:", error);
    return NextResponse.json(
      { error: "Unable to load admin team." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin"]);
  if (!auth.ok) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = AdminTeamMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid team update." },
      { status: 400 }
    );
  }

  const { action, email, uid, role, reason } = parsed.data;
  const adminAuth = getAdminAuth();
  const db = getAdminDb();

  let targetUser: UserRecord | null = null;
  try {
    targetUser = uid
      ? await adminAuth.getUser(uid)
      : await adminAuth.getUserByEmail(email!);
  } catch {
    targetUser = null;
  }

  if (!targetUser) {
    return NextResponse.json(
      { error: "No Firebase Auth user found for that email/UID." },
      { status: 404 }
    );
  }

  const bootstrapUids = getBootstrapUids();
  const existingClaims = (targetUser.customClaims ?? {}) as Record<
    string,
    unknown
  >;
  const prevRoleParsed = AdminRoleSchema.safeParse(existingClaims.adminRole);
  const previousRole: AdminRole | null = prevRoleParsed.success
    ? prevRoleParsed.data
    : bootstrapUids.has(targetUser.uid)
      ? "super_admin"
      : null;

  if (action === "revoke" && bootstrapUids.has(targetUser.uid)) {
    return NextResponse.json(
      {
        error:
          "This account is configured in ADMIN_BOOTSTRAP_UIDS and cannot be revoked from the UI.",
      },
      { status: 409 }
    );
  }

  const nextRole: AdminRole | null = action === "revoke" ? null : role!;

  if (previousRole === "super_admin" && nextRole !== "super_admin") {
    const superSnap = await db
      .collection("admin_users")
      .where("role", "==", "super_admin")
      .get();
    const superUids = new Set<string>([
      ...superSnap.docs.map((d) => d.id),
      ...bootstrapUids,
    ]);
    superUids.delete(targetUser.uid);

    if (superUids.size === 0) {
      return NextResponse.json(
        { error: "Cannot demote or revoke the last remaining super_admin." },
        { status: 409 }
      );
    }
  }

  try {
    const nextClaims = { ...existingClaims };
    if (nextRole) {
      nextClaims.adminRole = nextRole;
    } else {
      delete nextClaims.adminRole;
    }

    await adminAuth.setCustomUserClaims(
      targetUser.uid,
      Object.keys(nextClaims).length > 0 ? nextClaims : null
    );

    const roleDowngraded =
      nextRole === null ||
      (previousRole === "super_admin" && nextRole !== "super_admin") ||
      (previousRole !== null && previousRole !== nextRole);
    if (roleDowngraded) {
      await adminAuth.revokeRefreshTokens(targetUser.uid);
    }

    const nowIso = new Date().toISOString();
    const adminDocRef = db.collection("admin_users").doc(targetUser.uid);

    if (nextRole === null) {
      await adminDocRef.delete();
    } else {
      const existingDoc = await adminDocRef.get();
      const existingData = existingDoc.data();
      await adminDocRef.set(
        {
          uid: targetUser.uid,
          email: targetUser.email ?? email ?? "",
          displayName: targetUser.displayName ?? null,
          role: nextRole,
          appointedBy: existingData?.appointedBy ?? auth.admin.email,
          createdAt: existingData?.createdAt ?? nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    const targetEmail = (targetUser.email ?? email ?? "").trim();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: `team.${action}`,
      targetType: "team",
      targetId: targetEmail || targetUser.uid,
      reason,
      before: {
        uid: targetUser.uid,
        role: previousRole,
        email: targetEmail,
      },
      after: {
        uid: targetUser.uid,
        role: nextRole,
        email: targetEmail,
      },
    });

    return NextResponse.json({
      uid: targetUser.uid,
      email: targetUser.email ?? "",
      previousRole,
      role: nextRole,
    });
  } catch (error) {
    console.error("[admin/team] Failed to mutate role:", error);
    return NextResponse.json(
      { error: "Unable to update admin role." },
      { status: 500 }
    );
  }
}
