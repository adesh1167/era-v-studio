import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type {
  CreditPack,
  CurrencyCode,
  PaymentProvider,
  TransactionStatus,
} from "@retro-studio/shared";
import { getAdminDb } from "@/lib/firebase/admin";

export const PENDING_TRANSACTION_TTL_HOURS = 72;
export const PENDING_TRANSACTION_TTL_MS =
  PENDING_TRANSACTION_TTL_HOURS * 60 * 60 * 1000;

export interface CreatePendingTransactionInput {
  userId: string;
  provider: PaymentProvider;
  transactionId: string;
  checkoutId?: string | null;
  packId: CreditPack["id"];
  credits: number;
  amount: number;
  currency: CurrencyCode;
  email?: string | null;
}

export interface GrantUserCreditsInput {
  userId: string;
  credits: number;
  transactionId: string;
  checkoutId?: string | null;
  provider: PaymentProvider;
  amount: number;
  currency: CurrencyCode;
  packId?: CreditPack["id"];
  email?: string | null;
}

export interface GrantUserCreditsResult {
  granted: boolean;
  transactionDocId: string;
  credits: number;
}

function buildTransactionDocId(provider: PaymentProvider, rawTxId: string): string {
  const safeTxId = rawTxId.trim().replace(/\//g, "_");
  return `${provider}_${safeTxId}`;
}

/**
 * Records an initiated checkout as a `pending` transaction with a 72-hour verification window.
 */
export async function createPendingTransaction(
  input: CreatePendingTransactionInput
): Promise<string> {
  const userId = input.userId.trim();
  const rawTxId = input.transactionId.trim();
  if (!userId || !rawTxId) {
    throw new Error("createPendingTransaction requires userId and transactionId.");
  }

  const transactionDocId = buildTransactionDocId(input.provider, rawTxId);
  const adminDb = getAdminDb();
  const txRef = adminDb.collection("transactions").doc(transactionDocId);
  const expiresAt = Timestamp.fromMillis(Date.now() + PENDING_TRANSACTION_TTL_MS);

  await adminDb.runTransaction(async (tx) => {
    const existing = await tx.get(txRef);
    if (existing.exists) {
      return;
    }

    tx.set(txRef, {
      id: transactionDocId,
      userId,
      provider: input.provider,
      transactionId: rawTxId,
      checkoutId: input.checkoutId?.trim() || rawTxId,
      packId: input.packId,
      credits: input.credits,
      amount: input.amount,
      currency: input.currency,
      email: input.email ?? "",
      status: "pending" satisfies TransactionStatus,
      statusReason: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      completedAt: null,
      expiresAt,
    });
  });

  return transactionDocId;
}

/**
 * Marks an existing `pending` transaction as `failed` or `expired`.
 * Never overwrites a `completed` transaction.
 */
export async function markTransactionStatus(params: {
  provider: PaymentProvider;
  transactionId: string;
  status: Extract<TransactionStatus, "failed" | "expired">;
  reason?: string | null;
}): Promise<void> {
  const transactionDocId = buildTransactionDocId(
    params.provider,
    params.transactionId
  );
  const adminDb = getAdminDb();
  const txRef = adminDb.collection("transactions").doc(transactionDocId);

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(txRef);
    if (!snap.exists) {
      return;
    }
    const currentStatus = snap.data()?.status;
    if (currentStatus === "completed") {
      return;
    }
    tx.update(txRef, {
      status: params.status,
      statusReason: params.reason ?? null,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/**
 * Atomically records (or promotes a `pending` record to `completed`) a payment transaction
 * and increments the user's credit balance.
 * Safe to invoke repeatedly with the same provider + transactionId (idempotent).
 */
export async function grantUserCredits(
  input: GrantUserCreditsInput
): Promise<GrantUserCreditsResult> {
  const userId = input.userId.trim();
  const rawTxId = input.transactionId.trim();

  if (!userId) {
    throw new Error("grantUserCredits requires a non-empty userId.");
  }
  if (!rawTxId) {
    throw new Error("grantUserCredits requires a non-empty transactionId.");
  }
  if (!Number.isInteger(input.credits) || input.credits <= 0) {
    throw new Error("grantUserCredits requires a positive integer credit amount.");
  }

  const primaryDocId = buildTransactionDocId(input.provider, rawTxId);
  const checkoutDocId =
    input.checkoutId && input.checkoutId.trim() !== rawTxId
      ? buildTransactionDocId(input.provider, input.checkoutId)
      : null;

  const adminDb = getAdminDb();

  return adminDb.runTransaction(async (tx) => {
    const primaryRef = adminDb.collection("transactions").doc(primaryDocId);
    const checkoutRef = checkoutDocId
      ? adminDb.collection("transactions").doc(checkoutDocId)
      : null;
    const userRef = adminDb.collection("users").doc(userId);

    const [primarySnap, checkoutSnap, userSnap] = await Promise.all([
      tx.get(primaryRef),
      checkoutRef ? tx.get(checkoutRef) : Promise.resolve(null),
      tx.get(userRef),
    ]);

    if (primarySnap.exists && primarySnap.data()?.status === "completed") {
      return {
        granted: false,
        transactionDocId: primaryDocId,
        credits: 0,
      };
    }

    if (
      checkoutSnap &&
      checkoutSnap.exists &&
      checkoutSnap.data()?.status === "completed"
    ) {
      return {
        granted: false,
        transactionDocId: checkoutDocId!,
        credits: 0,
      };
    }

    if (userSnap.exists) {
      tx.update(userRef, {
        credits: FieldValue.increment(input.credits),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      const initialCredits = Math.max(
        0,
        Number.parseInt(process.env.INITIAL_FREE_CREDITS ?? "0", 10) || 0
      );
      tx.set(userRef, {
        uid: userId,
        email: input.email ?? "",
        displayName: null,
        photoURL: null,
        credits: initialCredits + input.credits,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // If a pending doc was created under checkoutId (e.g. Polar checkout.id), promote it in place
    // so there is a single completed record and no lingering pending row.
    const targetRef =
      !primarySnap.exists && checkoutSnap && checkoutSnap.exists
        ? checkoutRef!
        : primaryRef;
    const targetDocId = targetRef.id;
    const targetSnap = targetRef === primaryRef ? primarySnap : checkoutSnap!;

    if (targetSnap.exists) {
      tx.update(targetRef, {
        transactionId: rawTxId,
        checkoutId: input.checkoutId?.trim() || targetSnap.data()?.checkoutId || rawTxId,
        packId: input.packId ?? targetSnap.data()?.packId ?? null,
        credits: input.credits,
        amount: input.amount,
        currency: input.currency,
        status: "completed" satisfies TransactionStatus,
        statusReason: null,
        completedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      tx.set(targetRef, {
        id: targetDocId,
        userId,
        provider: input.provider,
        transactionId: rawTxId,
        checkoutId: input.checkoutId?.trim() || rawTxId,
        packId: input.packId ?? null,
        credits: input.credits,
        amount: input.amount,
        currency: input.currency,
        email: input.email ?? "",
        status: "completed" satisfies TransactionStatus,
        statusReason: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        completedAt: FieldValue.serverTimestamp(),
      });
    }

    return {
      granted: true,
      transactionDocId: targetDocId,
      credits: input.credits,
    };
  });
}
