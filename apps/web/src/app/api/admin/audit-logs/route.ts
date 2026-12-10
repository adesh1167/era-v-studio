import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/adminAuth";
import { serializeAdminAuditLog } from "@/lib/adminSerializers";
import { getAdminDb } from "@/lib/firebase/admin";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  const actionFilter = (req.nextUrl.searchParams.get("action") ?? "")
    .trim()
    .toLowerCase();
  const actorFilter = (req.nextUrl.searchParams.get("actor") ?? "")
    .trim()
    .toLowerCase();

  try {
    const db = getAdminDb();

    const docs =
      auth.admin.role === "super_admin"
        ? (
            await db
              .collection("admin_audit_logs")
              .orderBy("createdAt", "desc")
              .limit(150)
              .get()
          ).docs
        : (
            await db
              .collection("admin_audit_logs")
              .where("actorUid", "==", auth.admin.uid)
              .limit(100)
              .get()
          ).docs;

    let logs = docs
      .map((doc) => serializeAdminAuditLog(doc.id, doc.data()))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    if (actionFilter) {
      logs = logs.filter((entry) =>
        entry.action.toLowerCase().includes(actionFilter)
      );
    }

    if (actorFilter) {
      logs = logs.filter(
        (entry) =>
          entry.actorEmail.toLowerCase().includes(actorFilter) ||
          entry.actorUid.toLowerCase().includes(actorFilter)
      );
    }

    return NextResponse.json({
      logs,
      scopedToSelf: auth.admin.role !== "super_admin",
    });
  } catch (error) {
    console.error("[admin/audit-logs] Failed to load audit logs:", error);
    return NextResponse.json(
      { error: "Unable to load audit logs." },
      { status: 500 }
    );
  }
}
