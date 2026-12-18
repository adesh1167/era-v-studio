import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  toIsoString,
  verifyAdminRequest,
  writeAdminAuditLog,
} from "@/lib/adminAuth";
import {
  buildTicketEmailMessageId,
  sendSupportReplyEmail,
} from "@/lib/contactEmail";
import {
  normalizeTicketMessages,
  normalizeTicketStatus,
  type SupportTicket,
  type SupportTicketMessage,
  type SupportTicketStatus,
} from "@/lib/contactIssues";

const VALID_STATUSES: ReadonlySet<SupportTicketStatus> = new Set([
  "open",
  "in_progress",
  "resolved",
]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ ticketId: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  const { ticketId } = await context.params;
  if (!ticketId || ticketId.length > 128) {
    return NextResponse.json({ error: "Invalid ticket ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const rawStatus = (body as { status?: unknown })?.status;
  const rawReply =
    (body as { replyMessage?: unknown })?.replyMessage ??
    (body as { adminReply?: unknown })?.adminReply;

  if (
    rawStatus !== undefined &&
    (typeof rawStatus !== "string" ||
      !VALID_STATUSES.has(rawStatus as SupportTicketStatus))
  ) {
    return NextResponse.json(
      { error: "Status must be open, in_progress, or resolved." },
      { status: 400 }
    );
  }

  let trimmedReply = "";
  if (rawReply !== undefined) {
    if (typeof rawReply !== "string") {
      return NextResponse.json(
        { error: "Reply must be a string." },
        { status: 400 }
      );
    }
    trimmedReply = rawReply.trim();
    if (trimmedReply.length > 4000) {
      return NextResponse.json(
        { error: "Reply must be 4000 characters or fewer." },
        { status: 400 }
      );
    }
  }

  try {
    const db = getAdminDb();
    const ref = db.collection("contact_messages").doc(ticketId);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Support ticket not found." },
        { status: 404 }
      );
    }

    const prevData = snap.data() ?? {};
    const prevStatus = normalizeTicketStatus(prevData.status);
    const nowIso = new Date().toISOString();
    const createdAt = toIsoString(prevData.createdAt, nowIso);
    const prevRepliedAt = toIsoString(prevData.repliedAt, "") || null;
    const existingMessages = normalizeTicketMessages(
      prevData,
      createdAt,
      prevRepliedAt
    );

    const existingThreadIds: string[] = Array.isArray(prevData.emailThreadIds)
      ? prevData.emailThreadIds.filter(
          (id): id is string => typeof id === "string" && id.length > 0
        )
      : [buildTicketEmailMessageId(ticketId, "root")];

    const updates: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (rawStatus !== undefined) {
      updates.status = rawStatus;
    }

    let newMessage: SupportTicketMessage | null = null;
    let nextEmailMessageId: string | null = null;

    if (trimmedReply.length > 0) {
      const msgId = `a_${Date.now().toString(36)}`;
      nextEmailMessageId = buildTicketEmailMessageId(ticketId, msgId);
      newMessage = {
        id: msgId,
        sender: "admin",
        senderName: auth.admin.displayName || "Era V Support",
        senderEmail: auth.admin.email,
        body: trimmedReply,
        createdAt: nowIso,
        emailMessageId: nextEmailMessageId,
      };
      updates.messages = [...existingMessages, newMessage];
      updates.emailThreadIds = [...existingThreadIds, nextEmailMessageId];
      updates.adminReply = trimmedReply;
      updates.repliedByEmail = auth.admin.email;
      updates.repliedAt = FieldValue.serverTimestamp();
    }

    await ref.update(updates);
    const updatedSnap = await ref.get();
    const data = updatedSnap.data() ?? {};
    const updatedCreatedAt = toIsoString(data.createdAt, createdAt);
    const updatedRepliedAt = toIsoString(data.repliedAt, "") || null;

    const ticket: SupportTicket = {
      id: updatedSnap.id,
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
      repliedAt: updatedRepliedAt,
      messages: normalizeTicketMessages(data, updatedCreatedAt, updatedRepliedAt),
      createdAt: updatedCreatedAt,
      updatedAt: toIsoString(data.updatedAt, nowIso),
    };

    // Email the customer with RFC 5322 In-Reply-To / References so it threads in their inbox
    let replyEmailSent = false;
    let replyEmailSkipped = false;
    let replyEmailError: string | null = null;

    if (newMessage && ticket.userEmail) {
      const statusLabel =
        ticket.status === "resolved"
          ? "Resolved"
          : ticket.status === "in_progress"
            ? "In Progress"
            : "Open";
      try {
        const emailResult = await sendSupportReplyEmail({
          ticketId: ticket.id,
          userName: ticket.userName || "Era V Member",
          userEmail: ticket.userEmail,
          issueLabel: ticket.issueLabel,
          statusLabel,
          adminReply: newMessage.body,
          messageId: nextEmailMessageId ?? undefined,
          inReplyTo: existingThreadIds[existingThreadIds.length - 1],
          references: existingThreadIds,
        });
        replyEmailSent = emailResult.sent;
        replyEmailSkipped = Boolean(emailResult.skipped);
      } catch (err) {
        console.error(
          "[admin/contact-messages] Reply saved, but failed to email customer:",
          err
        );
        replyEmailError =
          err instanceof Error ? err.message : "Email delivery failed.";
      }
    }

    const statusChanged = rawStatus !== undefined && ticket.status !== prevStatus;
    if (newMessage || statusChanged) {
      const shortRef = ticket.id.slice(0, 8).toUpperCase();
      const action = newMessage
        ? "support.ticket.reply"
        : "support.ticket.status";
      const reason = newMessage
        ? statusChanged
          ? `Replied to ticket #${shortRef} (${ticket.userEmail}) and updated status ${prevStatus} → ${ticket.status}`
          : `Replied to ticket #${shortRef} (${ticket.userEmail})`
        : `Updated ticket #${shortRef} (${ticket.userEmail}) status: ${prevStatus} → ${ticket.status}`;

      await writeAdminAuditLog({
        admin: auth.admin,
        action,
        targetType: "support_ticket",
        targetId: ticket.id,
        reason,
        before: {
          status: prevStatus,
          messageCount: existingMessages.length,
          userEmail: ticket.userEmail,
          issueLabel: ticket.issueLabel,
        },
        after: {
          status: ticket.status,
          messageCount: ticket.messages.length,
          userEmail: ticket.userEmail,
          issueLabel: ticket.issueLabel,
          ...(newMessage
            ? {
                replyPreview: newMessage.body.slice(0, 200),
                replyEmailSent,
                replyEmailError,
              }
            : {}),
        },
      });
    }

    return NextResponse.json({
      ok: true,
      ticket,
      replyEmailSent,
      replyEmailSkipped,
      replyEmailError,
    });
  } catch (error) {
    console.error("[admin/contact-messages] Failed to update ticket:", error);
    return NextResponse.json(
      { error: "Unable to update support ticket." },
      { status: 500 }
    );
  }
}
