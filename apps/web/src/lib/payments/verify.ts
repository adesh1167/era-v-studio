import { createPolar } from "@polar-sh/sdk/2026-10";
import { getCreditPackById, type PaymentProvider } from "@retro-studio/shared";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  getPackByPolarProductId,
  getPolarEnvironment,
} from "@/lib/payments/config";
import {
  PENDING_TRANSACTION_TTL_MS,
  grantUserCredits,
  markTransactionStatus,
} from "@/lib/payments/credits";

interface PaystackVerifyResponse {
  status: boolean;
  message?: string;
  data?: {
    id?: number | string;
    reference?: string;
    status?: string;
    amount?: number;
    currency?: string;
    customer?: {
      email?: string;
    };
    metadata?:
      | string
      | {
          userId?: unknown;
          packId?: unknown;
        };
  };
}

function parseMetadata(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  if (typeof raw === "object") {
    return raw as Record<string, unknown>;
  }
  return null;
}

export interface VerifyProviderTransactionResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

export async function verifyProviderTransaction(params: {
  provider: PaymentProvider;
  lookupId: string;
  expectedUserId?: string;
  fallbackEmail?: string | null;
  allowAnyOwner?: boolean;
}): Promise<VerifyProviderTransactionResult> {
  const { provider, lookupId, expectedUserId, fallbackEmail, allowAnyOwner } =
    params;

  const docId = `${provider}_${lookupId.replace(/\//g, "_")}`;
  const adminDb = getAdminDb();
  const existingSnap = await adminDb.collection("transactions").doc(docId).get();

  let targetUserId = expectedUserId?.trim() || "";
  let resolvedEmail = fallbackEmail ?? null;

  if (existingSnap.exists) {
    const existing = existingSnap.data()!;
    const existingUserId =
      typeof existing.userId === "string" ? existing.userId.trim() : "";

    if (!allowAnyOwner && targetUserId && existingUserId !== targetUserId) {
      return { httpStatus: 403, body: { error: "Forbidden." } };
    }

    if (!targetUserId && existingUserId) {
      targetUserId = existingUserId;
    }
    if (!resolvedEmail && typeof existing.email === "string" && existing.email) {
      resolvedEmail = existing.email;
    }

    if (existing.status === "completed") {
      return {
        httpStatus: 200,
        body: {
          status: "completed",
          granted: false,
          credits: Number(existing.credits ?? 0),
          transactionDocId: docId,
        },
      };
    }

    const createdAtMs =
      typeof existing.createdAt?.toMillis === "function"
        ? existing.createdAt.toMillis()
        : Date.now();
    const expiresAtMs =
      typeof existing.expiresAt?.toMillis === "function"
        ? existing.expiresAt.toMillis()
        : createdAtMs + PENDING_TRANSACTION_TTL_MS;

    if (Date.now() > expiresAtMs) {
      await markTransactionStatus({
        provider,
        transactionId: lookupId,
        status: "expired",
        reason: "Verification window (72 hours) expired.",
      });
      return {
        httpStatus: 200,
        body: {
          status: "expired",
          granted: false,
          message: "This pending transaction has expired after 72 hours.",
        },
      };
    }
  }

  if (provider === "paystack") {
    const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!secretKey) {
      return {
        httpStatus: 503,
        body: { error: "Paystack secret key is not configured." },
      };
    }

    const upstream = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(lookupId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${secretKey}`,
        },
      }
    );

    const result = (await upstream.json()) as PaystackVerifyResponse;
    if (!upstream.ok || !result.status || !result.data) {
      return {
        httpStatus: 200,
        body: {
          status: "pending",
          granted: false,
          message:
            result.message || "Unable to verify Paystack transaction yet.",
        },
      };
    }

    const data = result.data;
    const gatewayStatus = String(data.status ?? "").toLowerCase();
    const metadata = parseMetadata(data.metadata);
    const metaUserId =
      typeof metadata?.userId === "string" ? metadata.userId.trim() : "";

    if (!allowAnyOwner && targetUserId && metaUserId && metaUserId !== targetUserId) {
      return { httpStatus: 403, body: { error: "Forbidden." } };
    }

    const grantUserId = targetUserId || metaUserId;
    if (!grantUserId) {
      return {
        httpStatus: 400,
        body: { error: "Unable to resolve target user for Paystack transaction." },
      };
    }

    const pack = getCreditPackById(String(metadata?.packId ?? ""));
    if (!pack) {
      return {
        httpStatus: 400,
        body: { error: "Unknown credit pack on Paystack transaction." },
      };
    }

    if (gatewayStatus === "success") {
      const paidCurrency = String(data.currency ?? "NGN").toUpperCase();
      if (
        paidCurrency !== "NGN" ||
        typeof data.amount !== "number" ||
        data.amount < pack.ngnKobo
      ) {
        return {
          httpStatus: 400,
          body: {
            error: "Paystack charge amount or currency does not match pack.",
          },
        };
      }

      const granted = await grantUserCredits({
        userId: grantUserId,
        credits: pack.credits,
        transactionId: String(data.reference ?? lookupId),
        checkoutId: lookupId,
        provider: "paystack",
        amount: Number((data.amount / 100).toFixed(2)),
        currency: "NGN",
        packId: pack.id,
        email: data.customer?.email ?? resolvedEmail ?? null,
      });

      return {
        httpStatus: 200,
        body: {
          status: "completed",
          granted: granted.granted,
          credits: pack.credits,
          transactionDocId: granted.transactionDocId,
        },
      };
    }

    if (gatewayStatus === "failed" || gatewayStatus === "reversed") {
      await markTransactionStatus({
        provider: "paystack",
        transactionId: lookupId,
        status: "failed",
        reason: `Paystack reported status: ${gatewayStatus}`,
      });
      return {
        httpStatus: 200,
        body: {
          status: "failed",
          granted: false,
          gatewayStatus,
          message: `Payment ${gatewayStatus} on Paystack.`,
        },
      };
    }

    return {
      httpStatus: 200,
      body: {
        status: "pending",
        granted: false,
        gatewayStatus,
        message: `Transaction is still ${gatewayStatus || "pending"} on Paystack.`,
      },
    };
  }

  // Polar verification
  const accessToken = process.env.POLAR_ACCESS_TOKEN?.trim();
  if (!accessToken) {
    return {
      httpStatus: 503,
      body: { error: "Polar.sh access token is not configured." },
    };
  }

  try {
    const polar = createPolar({
      accessToken,
      environment: getPolarEnvironment(),
    });

    const checkout = await polar.checkouts.get(lookupId);
    const metaUserId =
      typeof checkout.metadata?.userId === "string"
        ? checkout.metadata.userId.trim()
        : "";
    const externalCustomerId = checkout.external_customer_id?.trim() ?? "";

    if (
      !allowAnyOwner &&
      targetUserId &&
      ((externalCustomerId && externalCustomerId !== targetUserId) ||
        (!externalCustomerId && metaUserId && metaUserId !== targetUserId))
    ) {
      return { httpStatus: 403, body: { error: "Forbidden." } };
    }

    const grantUserId = targetUserId || externalCustomerId || metaUserId;
    if (!grantUserId) {
      return {
        httpStatus: 400,
        body: { error: "Unable to resolve target user for Polar checkout." },
      };
    }

    const metaPackId =
      typeof checkout.metadata?.packId === "string"
        ? checkout.metadata.packId.trim()
        : "";
    const pack =
      getCreditPackById(metaPackId) ??
      getPackByPolarProductId(checkout.product_id);

    if (!pack) {
      return {
        httpStatus: 400,
        body: { error: "Unknown credit pack on Polar checkout." },
      };
    }

    if (checkout.status === "succeeded") {
      const amountUsd =
        typeof checkout.total_amount === "number" && checkout.total_amount >= 0
          ? Number((checkout.total_amount / 100).toFixed(2))
          : pack.usdPrice;

      const granted = await grantUserCredits({
        userId: grantUserId,
        credits: pack.credits,
        transactionId: checkout.id,
        checkoutId: checkout.id,
        provider: "polar",
        amount: amountUsd,
        currency: "USD",
        packId: pack.id,
        email: checkout.customer_email ?? resolvedEmail ?? null,
      });

      return {
        httpStatus: 200,
        body: {
          status: "completed",
          granted: granted.granted,
          credits: pack.credits,
          transactionDocId: granted.transactionDocId,
        },
      };
    }

    if (checkout.status === "failed" || checkout.status === "expired") {
      await markTransactionStatus({
        provider: "polar",
        transactionId: checkout.id,
        status: checkout.status === "expired" ? "expired" : "failed",
        reason: `Polar checkout status: ${checkout.status}`,
      });
      return {
        httpStatus: 200,
        body: {
          status: checkout.status === "expired" ? "expired" : "failed",
          granted: false,
          gatewayStatus: checkout.status,
          message: `Polar checkout ${checkout.status}.`,
        },
      };
    }

    return {
      httpStatus: 200,
      body: {
        status: "pending",
        granted: false,
        gatewayStatus: checkout.status,
        message: `Checkout is still ${checkout.status} on Polar.`,
      },
    };
  } catch (error) {
    console.error("Polar checkout verification failed:", error);
    return {
      httpStatus: 200,
      body: {
        status: "pending",
        granted: false,
        message: "Unable to verify Polar checkout status right now.",
      },
    };
  }
}
