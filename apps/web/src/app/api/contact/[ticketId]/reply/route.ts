import { NextRequest, NextResponse } from "next/server";
import { FieldValue, type Timestamp } from "firebase-admin/firestore";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";
import {
  buildTicketEmailMessageId,
  sendContactEmail,
} from "@/lib/contactEmail";
import {
  normalizeTicketMessages,
  normalizeTicketStatus,
  type SupportTicket,
  type SupportTicketMessage,
} from "@/lib/contactIssues";

const MAX_REPLY_LENGTH = 4000;

function toIsoString(value: unknown, fallback = ""): string {
  if (!value) return fallback;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as Timestamp).toDate === "function") {
    return (value as Timestamp).toDate().toISOString();
  }
  return fallback;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ ticketId: string }> }
) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return NextResponse.json(
      { error: "Invalid or expired session token." },
      { status: 401 }
    );
  }

  if (!decoded) {
    return NextResponse.json(
      { error: "Please sign in to reply to this ticket." },
      { status: 401 }
    );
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

  const replyBody =
    typeof (body as { message?: unknown })?.message === "string"
      ? (body as { message: string }).message.trim()
      : "";

  if (replyBody.length < 2) {
    return NextResponse.json(
      { error: "Please enter a reply message." },
      { status: 400 }
    );
  }

  if (replyBody.length > MAX_REPLY_LENGTH) {
    return NextResponse.json(
      { error: `Reply must be ${MAX_REPLY_LENGTH} characters or fewer.` },
      { status: 400 }
    );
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

    const data = snap.data() ?? {};
    if (String(data.userId ?? "") !== decoded.uid) {
      return NextResponse.json(
        { error: "You can only reply to your own support tickets." },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const createdAt = toIsoString(data.createdAt, nowIso);
    const repliedAt = toIsoString(data.repliedAt, "") || null;
    const existingMessages = normalizeTicketMessages(data, createdAt, repliedAt);

    const existingThreadIds: string[] = Array.isArray(data.emailThreadIds)
      ? data.emailThreadIds.filter(
          (id): id is string => typeof id === "string" && id.length > 0
        )
      : [buildTicketEmailMessageId(ticketId, "root")];

    const msgId = `u_${Date.now().toString(36)}`;
    const emailMessageId = buildTicketEmailMessageId(ticketId, msgId);

    const userName = String(data.userName ?? decoded.name ?? "Era V Member");
    const userEmail = String(data.userEmail ?? decoded.email ?? "");
    const issueLabel = String(data.issueLabel ?? "Support Request");

    const newMessage: SupportTicketMessage = {
      id: msgId,
      sender: "user",
      senderName: userName,
      senderEmail: userEmail || null,
      body: replyBody,
      createdAt: nowIso,
      emailMessageId,
    };

    const nextMessages = [...existingMessages, newMessage];
    const nextThreadIds = [...existingThreadIds, emailMessageId];
    const prevStatus = normalizeTicketStatus(data.status);
    // Reopen resolved tickets automatically when the customer follows up
    const nextStatus = prevStatus === "resolved" ? "open" : prevStatus;

    await ref.update({
      messages: nextMessages,
      emailThreadIds: nextThreadIds,
      status: nextStatus,
      updatedAt: FieldValue.serverTimestamp(),
    });

    let emailSent = false;
    try {
      const emailResult = await sendContactEmail({
        ticketId,
        userId: decoded.uid,
        userName,
        userEmail,
        issueLabel,
        message: replyBody,
        isFollowUp: true,
        messageId: emailMessageId,
        inReplyTo: existingThreadIds[existingThreadIds.length - 1],
        references: existingThreadIds,
      });
      emailSent = emailResult.sent;
    } catch (err) {
      console.error(
        "[contact/reply] Follow-up saved, but failed to email support inbox:",
        err
      );
    }

    const ticket: SupportTicket = {
      id: ticketId,
      userId: decoded.uid,
      userName,
      userEmail,
      issueId: String(data.issueId ?? "other"),
      issueLabel,
      message: String(data.message ?? ""),
      status: nextStatus,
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
      messages: nextMessages,
      createdAt,
      updatedAt: nowIso,
    };

    return NextResponse.json({ ok: true, ticket, emailSent });
  } catch (error) {
    console.error("[contact/reply] Failed to post user reply:", error);
    return NextResponse.json(
      { error: "Unable to send your reply right now." },
      { status: 500 }
    );
  }
}
