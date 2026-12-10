import { NextRequest, NextResponse } from "next/server";
import {
  AdminRoleSchema,
  type AdminCustomerDetail,
  type AdminRole,
} from "@retro-studio/shared";
import { toIsoString, verifyAdminRequest } from "@/lib/adminAuth";
import {
  serializeAdminAuditLog,
  serializeAdminJob,
  serializeAdminTransaction,
} from "@/lib/adminSerializers";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  const auth = await verifyAdminRequest(req, ["super_admin", "support"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { uid: rawUid } = await context.params;
  const uid = rawUid.trim();
  if (!uid) {
    return NextResponse.json({ error: "User ID is required." }, { status: 400 });
  }

  const db = getAdminDb();
  const adminAuth = getAdminAuth();
  const nowMs = Date.now();

  try {
    const [userSnap, authUser, jobsSnap, txSnap, auditSnap] = await Promise.all([
      db.collection("users").doc(uid).get(),
      adminAuth.getUser(uid).catch(() => null),
      db.collection("jobs").where("userId", "==", uid).limit(50).get(),
      db.collection("transactions").where("userId", "==", uid).limit(50).get(),
      db.collection("admin_audit_logs").where("targetId", "==", uid).limit(20).get(),
    ]);

    if (!userSnap.exists && !authUser) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }

    const userData = userSnap.data() ?? {};
    const claimParsed = AdminRoleSchema.safeParse(
      authUser?.customClaims?.adminRole
    );
    const adminRole: AdminRole | null = claimParsed.success
      ? claimParsed.data
      : null;

    const jobs = jobsSnap.docs
      .map((doc) => serializeAdminJob(doc.id, doc.data(), nowMs))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const transactions = txSnap.docs
      .map((doc) => serializeAdminTransaction(doc.id, doc.data(), nowMs))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const auditLogs = auditSnap.docs
      .map((doc) => serializeAdminAuditLog(doc.id, doc.data()))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const payload: AdminCustomerDetail = {
      user: {
        uid,
        email: String(userData.email ?? authUser?.email ?? ""),
        displayName:
          typeof userData.displayName === "string"
            ? userData.displayName
            : authUser?.displayName ?? null,
        photoURL:
          typeof userData.photoURL === "string"
            ? userData.photoURL
            : authUser?.photoURL ?? null,
        credits: typeof userData.credits === "number" ? userData.credits : 0,
        createdAt:
          toIsoString(userData.createdAt) ||
          authUser?.metadata.creationTime ||
          "",
        updatedAt:
          toIsoString(userData.updatedAt) ||
          authUser?.metadata.lastSignInTime ||
          "",
        emailVerified: Boolean(authUser?.emailVerified),
        disabled: Boolean(authUser?.disabled),
        lastSignInTime: authUser?.metadata.lastSignInTime ?? null,
        adminRole,
      },
      jobs,
      transactions,
      auditLogs,
    };

    return NextResponse.json(payload);
  } catch (error) {
    console.error(`[admin/users/${uid}] Failed to load customer detail:`, error);
    return NextResponse.json(
      { error: "Unable to load customer profile." },
      { status: 500 }
    );
  }
}
