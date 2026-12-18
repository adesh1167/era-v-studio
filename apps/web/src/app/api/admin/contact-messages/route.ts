import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { toIsoString, verifyAdminRequest } from "@/lib/adminAuth";
import {
  normalizeTicketMessages,
  normalizeTicketStatus,
  type SupportTicket,
} from "@/lib/contactIssues";

function serializeTicket(
  id: string,
  data: Record<string, unknown>
): SupportTicket {
  const nowIso = new Date().toISOString();
  const createdAt = toIsoString(data.createdAt, nowIso);
  const repliedAt = toIsoString(data.repliedAt, "") || null;
  return {
    id,
    userId: String(data.userId ?? ""),
    userName: String(data.userName ?? ""),
    userEmail: String(data.userEmail ?? ""),
    issueId: String(data.issueId ?? "other"),
    issueLabel: String(data.issueLabel ?? "Support Request"),
    message: String(data.message ?? ""),
    status: normalizeTicketStatus(data.status),
    emailSent: Boolean(data.emailSent),
    emailTransport:
      typeof data.emailTransport === "string" ? data.emailTransport : null,
    adminReply:
      typeof data.adminReply === "string" && data.adminReply.trim()
        ? data.adminReply
        : null,
    repliedByEmail:
      typeof data.repliedByEmail === "string" ? data.repliedByEmail : null,
    repliedAt,
    messages: normalizeTicketMessages(data, createdAt, repliedAt),
    createdAt,
    updatedAt: toIsoString(data.updatedAt, nowIso),
  };
}

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const statusFilter = req.nextUrl.searchParams.get("status")?.trim() || "";
    const db = getAdminDb();
    const snapshot = await db.collection("contact_messages").limit(100).get();

    const allTickets = snapshot.docs
      .map((doc) => serializeTicket(doc.id, doc.data()))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const counts = {
      total: allTickets.length,
      open: allTickets.filter((t) => t.status === "open").length,
      in_progress: allTickets.filter((t) => t.status === "in_progress").length,
      resolved: allTickets.filter((t) => t.status === "resolved").length,
    };

    const tickets =
      statusFilter === "open" ||
      statusFilter === "in_progress" ||
      statusFilter === "resolved"
        ? allTickets.filter((t) => t.status === statusFilter)
        : allTickets;

    return NextResponse.json({ tickets, counts });
  } catch (error) {
    console.error("[admin/contact-messages] Failed to list tickets:", error);
    return NextResponse.json(
      { error: "Unable to load support tickets." },
      { status: 500 }
    );
  }
}
