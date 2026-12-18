import { NextRequest, NextResponse } from "next/server";
import type { Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { toIsoString, verifyAdminRequest } from "@/lib/adminAuth";
import {
  normalizeTicketMessages,
  normalizeTicketStatus,
  type SupportTicket,
  type SupportTicketStatus,
} from "@/lib/contactIssues";
import {
  isMissingIndexError,
  parseDateRangeBounds,
  parsePageLimit,
  safeCountQuery,
  type CursorPaginationMeta,
} from "@/lib/serverPagination";

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;
const MAX_SCAN_DOCS = 250;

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

function matchesTicketFilters(
  ticket: SupportTicket,
  statusFilter: SupportTicketStatus | "",
  searchQuery: string,
  fromIso: string | null,
  toIso: string | null
): boolean {
  if (statusFilter && ticket.status !== statusFilter) return false;
  if (fromIso && ticket.createdAt < fromIso) return false;
  if (toIso && ticket.createdAt > toIso) return false;
  if (!searchQuery) return true;
  return (
    ticket.id.toLowerCase().includes(searchQuery) ||
    ticket.userEmail.toLowerCase().includes(searchQuery) ||
    ticket.userName.toLowerCase().includes(searchQuery) ||
    ticket.issueLabel.toLowerCase().includes(searchQuery) ||
    ticket.message.toLowerCase().includes(searchQuery)
  );
}

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  const sp = req.nextUrl.searchParams;
  const rawStatus = (sp.get("status") ?? "").trim();
  const statusFilter: SupportTicketStatus | "" =
    rawStatus === "open" ||
    rawStatus === "in_progress" ||
    rawStatus === "resolved"
      ? rawStatus
      : "";
  const pageSize = parsePageLimit(sp.get("limit"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const cursorId = (sp.get("cursor") ?? "").trim();
  const searchQuery = (sp.get("q") ?? "").trim().toLowerCase();
  const { fromIso, toIso } = parseDateRangeBounds(sp.get("from"), sp.get("to"));
  const includeCounts = sp.get("includeCounts") !== "0";

  try {
    const db = getAdminDb();
    const collection = db.collection("contact_messages");

    // Fast Firestore aggregation counts (0 document bytes transferred)
    const countsPromise = includeCounts
      ? Promise.all([
          safeCountQuery(collection),
          safeCountQuery(collection.where("status", "==", "open")),
          safeCountQuery(collection.where("status", "==", "in_progress")),
          safeCountQuery(collection.where("status", "==", "resolved")),
        ]).then(([total, open, in_progress, resolved]) => ({
          total: total ?? 0,
          open: open ?? 0,
          in_progress: in_progress ?? 0,
          resolved: resolved ?? 0,
        }))
      : Promise.resolve(undefined);

    let cursorDoc: QueryDocumentSnapshot | null = null;
    if (cursorId) {
      const snap = await collection.doc(cursorId).get();
      if (snap.exists) {
        cursorDoc = snap as QueryDocumentSnapshot;
      }
    }

    let tickets: SupportTicket[] = [];
    let hasMore = false;
    let nextCursor: string | null = null;
    let usedDirectQuery = false;

    if (!searchQuery) {
      let directQuery: Query = collection;
      if (statusFilter) {
        directQuery = directQuery.where("status", "==", statusFilter);
      }
      if (fromIso) directQuery = directQuery.where("createdAt", ">=", fromIso);
      if (toIso) directQuery = directQuery.where("createdAt", "<=", toIso);
      directQuery = directQuery.orderBy("createdAt", "desc");

      try {
        let paged = directQuery;
        if (cursorDoc) {
          paged = paged.startAfter(cursorDoc);
        }
        const snap = await paged.limit(pageSize + 1).get();
        hasMore = snap.docs.length > pageSize;
        const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
        tickets = pageDocs.map((doc) => serializeTicket(doc.id, doc.data()));
        nextCursor = hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null;
        usedDirectQuery = true;
      } catch (err) {
        if (!isMissingIndexError(err)) {
          throw err;
        }
      }
    }

    if (!usedDirectQuery) {
      let baseQuery: Query = collection;
      if (fromIso) baseQuery = baseQuery.where("createdAt", ">=", fromIso);
      if (toIso) baseQuery = baseQuery.where("createdAt", "<=", toIso);
      baseQuery = baseQuery.orderBy("createdAt", "desc");

      const matched: Array<{ doc: QueryDocumentSnapshot; ticket: SupportTicket }> = [];
      let scanCursor: QueryDocumentSnapshot | null = cursorDoc;
      let scanned = 0;
      let exhausted = false;
      const batchSize = Math.min(60, Math.max(pageSize * 3, 30));

      while (matched.length <= pageSize && scanned < MAX_SCAN_DOCS) {
        let q = baseQuery;
        if (scanCursor) {
          q = q.startAfter(scanCursor);
        }
        const snap = await q.limit(batchSize).get();
        if (snap.empty) {
          exhausted = true;
          break;
        }
        scanned += snap.docs.length;
        for (const doc of snap.docs) {
          const item = serializeTicket(doc.id, doc.data());
          if (
            matchesTicketFilters(
              item,
              statusFilter,
              searchQuery,
              fromIso,
              toIso
            )
          ) {
            matched.push({ doc, ticket: item });
            if (matched.length > pageSize) break;
          }
        }
        scanCursor = snap.docs[snap.docs.length - 1] ?? null;
        if (snap.docs.length < batchSize) {
          exhausted = true;
          break;
        }
      }

      hasMore = matched.length > pageSize || (!exhausted && scanned >= MAX_SCAN_DOCS);
      const pageItems = matched.slice(0, pageSize);
      tickets = pageItems.map((m) => m.ticket);
      nextCursor = hasMore
        ? pageItems[pageItems.length - 1]?.doc.id ?? scanCursor?.id ?? null
        : null;
    }

    const counts = await countsPromise;
    const totalCount =
      counts && !searchQuery && !fromIso && !toIso
        ? statusFilter
          ? counts[statusFilter]
          : counts.total
        : undefined;

    const pagination: CursorPaginationMeta = {
      pageSize,
      hasMore,
      nextCursor,
      ...(typeof totalCount === "number" ? { totalCount } : {}),
    };

    return NextResponse.json({
      tickets,
      ...(counts ? { counts } : {}),
      pagination,
    });
  } catch (error) {
    console.error("[admin/contact-messages] Failed to list tickets:", error);
    return NextResponse.json(
      { error: "Unable to load support tickets." },
      { status: 500 }
    );
  }
}
