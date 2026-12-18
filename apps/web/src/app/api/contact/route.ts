import { NextRequest, NextResponse } from "next/server";
import {
  FieldValue,
  type QueryDocumentSnapshot,
  type Timestamp,
} from "firebase-admin/firestore";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";
import {
  isMissingIndexError,
  parsePageLimit,
  safeCountQuery,
  type CursorPaginationMeta,
} from "@/lib/serverPagination";
import {
  buildTicketEmailMessageId,
  sendContactEmail,
} from "@/lib/contactEmail";
import {
  findContactIssue,
  normalizeTicketMessages,
  normalizeTicketStatus,
  type SupportTicket,
  type SupportTicketMessage,
} from "@/lib/contactIssues";

const MIN_MESSAGE_LENGTH = 10;
const MAX_MESSAGE_LENGTH = 4000;
const MAX_SUBMISSIONS_PER_HOUR = 5;
const ONE_HOUR_MS = 60 * 60 * 1000;

function toEpochMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === "string") return Date.parse(value) || 0;
  if (value instanceof Date) return value.getTime();
  if (typeof (value as Timestamp).toDate === "function") {
    return (value as Timestamp).toDate().getTime();
  }
  return 0;
}

function toIsoString(value: unknown, fallback = ""): string {
  if (!value) return fallback;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as Timestamp).toDate === "function") {
    return (value as Timestamp).toDate().toISOString();
  }
  return fallback;
}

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
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const pageSize = parsePageLimit(
    req.nextUrl.searchParams.get("limit"),
    6,
    30
  );
  const cursorId = (req.nextUrl.searchParams.get("cursor") ?? "").trim();

  try {
    const adminDb = getAdminDb();
    const collection = adminDb.collection("contact_messages");
    const userQuery = collection.where("userId", "==", decoded.uid);
    const totalCountPromise = safeCountQuery(userQuery);

    let cursorDoc: QueryDocumentSnapshot | null = null;
    if (cursorId) {
      const snap = await collection.doc(cursorId).get();
      if (snap.exists && snap.data()?.userId === decoded.uid) {
        cursorDoc = snap as QueryDocumentSnapshot;
      }
    }

    try {
      let pagedQuery = userQuery.orderBy("createdAt", "desc");
      if (cursorDoc) {
        pagedQuery = pagedQuery.startAfter(cursorDoc);
      }
      const [snapshot, totalCount] = await Promise.all([
        pagedQuery.limit(pageSize + 1).get(),
        totalCountPromise,
      ]);

      const hasMore = snapshot.docs.length > pageSize;
      const pageDocs = hasMore ? snapshot.docs.slice(0, pageSize) : snapshot.docs;
      const tickets = pageDocs.map((doc) => serializeTicket(doc.id, doc.data()));

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null,
        ...(typeof totalCount === "number" ? { totalCount } : {}),
      };

      return NextResponse.json({ tickets, pagination });
    } catch (queryErr) {
      if (!isMissingIndexError(queryErr)) {
        throw queryErr;
      }

      // Fallback when composite index (userId, createdAt) is still building
      const [snapshot, totalCount] = await Promise.all([
        userQuery.limit(100).get(),
        totalCountPromise,
      ]);
      const sorted = snapshot.docs
        .map((doc) => serializeTicket(doc.id, doc.data()))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      const startIdx = cursorId
        ? Math.max(0, sorted.findIndex((item) => item.id === cursorId) + 1)
        : 0;
      const slice = sorted.slice(startIdx, startIdx + pageSize + 1);
      const hasMore = slice.length > pageSize;
      const tickets = hasMore ? slice.slice(0, pageSize) : slice;

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor: hasMore ? tickets[tickets.length - 1]?.id ?? null : null,
        totalCount: totalCount ?? sorted.length,
      };

      return NextResponse.json({ tickets, pagination });
    }
  } catch (error) {
    console.error("[contact] Failed to list user support tickets:", error);
    return NextResponse.json(
      { error: "Unable to load your support tickets right now." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return NextResponse.json(
      { error: "Invalid or expired session token. Please sign in again." },
      { status: 401 }
    );
  }

  if (!decoded) {
    return NextResponse.json(
      { error: "Please sign in to send a support message." },
      { status: 401 }
    );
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

  const issueId =
    typeof (body as { issueId?: unknown })?.issueId === "string"
      ? (body as { issueId: string }).issueId.trim()
      : "";
  const message =
    typeof (body as { message?: unknown })?.message === "string"
      ? (body as { message: string }).message.trim()
      : "";

  const issue = findContactIssue(issueId);
  if (!issue) {
    return NextResponse.json(
      { error: "Please select a valid issue category." },
      { status: 400 }
    );
  }

  if (message.length < MIN_MESSAGE_LENGTH) {
    return NextResponse.json(
      {
        error: `Please provide a few more details (at least ${MIN_MESSAGE_LENGTH} characters).`,
      },
      { status: 400 }
    );
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json(
      {
        error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
      },
      { status: 400 }
    );
  }

  try {
    const adminDb = getAdminDb();

    // Load user account email & name directly from Firestore / verified token
    const userSnap = await adminDb.collection("users").doc(decoded.uid).get();
    const userData = userSnap.exists ? userSnap.data() : undefined;

    const userEmail = String(userData?.email || decoded.email || "").trim();
    if (!userEmail) {
      return NextResponse.json(
        { error: "Your account does not have a verified email address on file." },
        { status: 400 }
      );
    }

    const fallbackName = userEmail.split("@")[0] || "Era V Member";
    const userName =
      String(userData?.displayName || decoded.name || "").trim() || fallbackName;

    // Lightweight per-user rate limit (no composite index required)
    const recentSnap = await adminDb
      .collection("contact_messages")
      .where("userId", "==", decoded.uid)
      .limit(20)
      .get();

    const cutoffMs = Date.now() - ONE_HOUR_MS;
    const recentCount = recentSnap.docs.reduce((count, doc) => {
      const createdMs = toEpochMs(doc.data().createdAt);
      return createdMs >= cutoffMs ? count + 1 : count;
    }, 0);

    if (recentCount >= MAX_SUBMISSIONS_PER_HOUR) {
      return NextResponse.json(
        {
          error:
            "You have sent several support messages recently. Please wait an hour before sending another.",
        },
        { status: 429 }
      );
    }

    const ticketRef = adminDb.collection("contact_messages").doc();
    const ticketId = ticketRef.id;
    const nowIso = new Date().toISOString();
    const rootEmailMessageId = buildTicketEmailMessageId(ticketId, "root");

    const initialMessage: SupportTicketMessage = {
      id: "initial",
      sender: "user",
      senderName: userName,
      senderEmail: userEmail,
      body: message,
      createdAt: nowIso,
      emailMessageId: rootEmailMessageId,
    };

    await ticketRef.set({
      id: ticketId,
      userId: decoded.uid,
      userName,
      userEmail,
      issueId: issue.id,
      issueLabel: issue.label,
      message,
      status: "open",
      emailSent: false,
      emailTransport: null,
      adminReply: null,
      repliedByEmail: null,
      repliedAt: null,
      messages: [initialMessage],
      emailThreadIds: [rootEmailMessageId],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const emailResult = await sendContactEmail({
      ticketId,
      userId: decoded.uid,
      userName,
      userEmail,
      issueLabel: issue.label,
      message,
      messageId: rootEmailMessageId,
    });

    await ticketRef.update({
      emailSent: emailResult.sent,
      emailTransport: emailResult.transport,
      emailSkipped: Boolean(emailResult.skipped),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const ticket: SupportTicket = {
      id: ticketId,
      userId: decoded.uid,
      userName,
      userEmail,
      issueId: issue.id,
      issueLabel: issue.label,
      message,
      status: "open",
      emailSent: emailResult.sent,
      emailTransport: emailResult.transport,
      adminReply: null,
      repliedByEmail: null,
      repliedAt: null,
      messages: [initialMessage],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    return NextResponse.json({
      ok: true,
      ticketId,
      emailSent: emailResult.sent,
      skipped: Boolean(emailResult.skipped),
      ticket,
    });
  } catch (error) {
    console.error("[contact] Failed to process support submission:", error);
    return NextResponse.json(
      {
        error:
          "We could not deliver your message right now. Please try again in a moment.",
      },
      { status: 502 }
    );
  }
}
