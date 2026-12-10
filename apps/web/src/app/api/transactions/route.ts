import { NextRequest, NextResponse } from "next/server";
import type { Timestamp } from "firebase-admin/firestore";
import type { CreditTransaction, TransactionStatus } from "@retro-studio/shared";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";
import {
  PENDING_TRANSACTION_TTL_MS,
  markTransactionStatus,
} from "@/lib/payments/credits";

function toIsoString(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as Timestamp).toDate === "function") {
    return (value as Timestamp).toDate().toISOString();
  }
  return null;
}

export async function GET(req: NextRequest) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return NextResponse.json({ error: "Invalid or expired session token." }, { status: 401 });
  }

  if (!decoded) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const adminDb = getAdminDb();
    const snapshot = await adminDb
      .collection("transactions")
      .where("userId", "==", decoded.uid)
      .limit(50)
      .get();

    const nowMs = Date.now();
    const expireUpdates: Array<Promise<void>> = [];

    const transactions: CreditTransaction[] = snapshot.docs.map((doc) => {
      const data = doc.data();
      const createdAtIso = toIsoString(data.createdAt) ?? new Date(nowMs).toISOString();
      const createdAtMs = Date.parse(createdAtIso) || nowMs;
      const expiresAtIso =
        toIsoString(data.expiresAt) ??
        new Date(createdAtMs + PENDING_TRANSACTION_TTL_MS).toISOString();
      const expiresAtMs = Date.parse(expiresAtIso) || createdAtMs + PENDING_TRANSACTION_TTL_MS;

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
        userId: String(data.userId ?? decoded.uid),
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
    });

    if (expireUpdates.length > 0) {
      await Promise.allSettled(expireUpdates);
    }

    transactions.sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );

    return NextResponse.json({ transactions });
  } catch (error) {
    console.error("Failed to list user transactions:", error);
    return NextResponse.json(
      { error: "Unable to load transactions right now." },
      { status: 500 }
    );
  }
}
