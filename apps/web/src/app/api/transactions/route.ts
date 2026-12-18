import { NextRequest, NextResponse } from "next/server";
import type {
  QueryDocumentSnapshot,
  Timestamp,
} from "firebase-admin/firestore";
import type { CreditTransaction, TransactionStatus } from "@retro-studio/shared";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";
import {
  PENDING_TRANSACTION_TTL_MS,
  markTransactionStatus,
} from "@/lib/payments/credits";
import {
  isMissingIndexError,
  parsePageLimit,
  safeCountQuery,
  type CursorPaginationMeta,
} from "@/lib/serverPagination";

const DEFAULT_PAGE_SIZE = 8;
const MAX_PAGE_SIZE = 50;

function toIsoString(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as Timestamp).toDate === "function") {
    return (value as Timestamp).toDate().toISOString();
  }
  return null;
}

function serializeTransactionDoc(
  doc: QueryDocumentSnapshot,
  uid: string,
  nowMs: number,
  expireUpdates: Array<Promise<void>>
): CreditTransaction {
  const data = doc.data();
  const createdAtIso =
    toIsoString(data.createdAt) ?? new Date(nowMs).toISOString();
  const createdAtMs = Date.parse(createdAtIso) || nowMs;
  const expiresAtIso =
    toIsoString(data.expiresAt) ??
    new Date(createdAtMs + PENDING_TRANSACTION_TTL_MS).toISOString();
  const expiresAtMs =
    Date.parse(expiresAtIso) || createdAtMs + PENDING_TRANSACTION_TTL_MS;

  let status = (data.status as TransactionStatus) || "pending";
  let statusReason =
    typeof data.statusReason === "string" ? data.statusReason : null;

  if (status === "pending" && nowMs > expiresAtMs) {
    status = "expired";
    statusReason = "Verification window (72 hours) expired.";
    expireUpdates.push(
      markTransactionStatus({
        provider: data.provider,
        transactionId: String(data.transactionId ?? doc.id),
        status: "expired",
        reason: statusReason,
      })
    );
  }

  return {
    id: doc.id,
    userId: String(data.userId ?? uid),
    provider: data.provider,
    transactionId: String(data.transactionId ?? doc.id),
    checkoutId: typeof data.checkoutId === "string" ? data.checkoutId : null,
    packId: typeof data.packId === "string" ? data.packId : undefined,
    credits: Number(data.credits ?? 0),
    amount: Number(data.amount ?? 0),
    currency: data.currency === "NGN" ? "NGN" : "USD",
    status,
    statusReason,
    createdAt: createdAtIso,
    updatedAt: toIsoString(data.updatedAt) ?? undefined,
    completedAt: toIsoString(data.completedAt),
    expiresAt: expiresAtIso,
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
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE
  );
  const cursorId = (req.nextUrl.searchParams.get("cursor") ?? "").trim();

  try {
    const adminDb = getAdminDb();
    const collection = adminDb.collection("transactions");
    const userQuery = collection.where("userId", "==", decoded.uid);
    const totalCountPromise = safeCountQuery(userQuery);
    const nowMs = Date.now();
    const expireUpdates: Array<Promise<void>> = [];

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
      const transactions = pageDocs.map((doc) =>
        serializeTransactionDoc(doc, decoded.uid, nowMs, expireUpdates)
      );

      if (expireUpdates.length > 0) {
        await Promise.allSettled(expireUpdates);
      }

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null,
        ...(typeof totalCount === "number" ? { totalCount } : {}),
      };

      return NextResponse.json({ transactions, pagination });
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
        .map((doc) =>
          serializeTransactionDoc(doc, decoded.uid, nowMs, expireUpdates)
        )
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      if (expireUpdates.length > 0) {
        await Promise.allSettled(expireUpdates);
      }

      const startIdx = cursorId
        ? Math.max(0, sorted.findIndex((item) => item.id === cursorId) + 1)
        : 0;
      const slice = sorted.slice(startIdx, startIdx + pageSize + 1);
      const hasMore = slice.length > pageSize;
      const transactions = hasMore ? slice.slice(0, pageSize) : slice;

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor: hasMore
          ? transactions[transactions.length - 1]?.id ?? null
          : null,
        totalCount: totalCount ?? sorted.length,
      };

      return NextResponse.json({ transactions, pagination });
    }
  } catch (error) {
    console.error("Failed to list user transactions:", error);
    return NextResponse.json(
      { error: "Unable to load transactions right now." },
      { status: 500 }
    );
  }
}
