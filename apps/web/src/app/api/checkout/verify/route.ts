import { NextRequest, NextResponse } from "next/server";
import { createPolar } from "@polar-sh/sdk/2026-10";
import { getCreditPackById, type PaymentProvider } from "@retro-studio/shared";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";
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

export async function POST(req: NextRequest) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return NextResponse.json({ error: "Invalid or expired session token." }, { status: 401 });
  }

  if (!decoded) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: { provider?: unknown; reference?: unknown; checkoutId?: unknown };
  try {
    body = (await req.json()) as {
      provider?: unknown;
      reference?: unknown;
      checkoutId?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const provider =
    body.provider === "paystack" || body.provider === "polar"
      ? (body.provider as PaymentProvider)
      : null;

  const lookupId =
    typeof body.reference === "string" && body.reference.trim()
      ? body.reference.trim()
      : typeof body.checkoutId === "string" && body.checkoutId.trim()
        ? body.checkoutId.trim()
        : "";

  if (!provider || !lookupId) {
    return NextResponse.json(
      { error: "Provider and transaction reference/checkoutId are required." },
      { status: 400 }
    );
  }

  const docId = `${provider}_${lookupId.replace(/\//g, "_")}`;
  const adminDb = getAdminDb();
  const existingSnap = await adminDb.collection("transactions").doc(docId).get();

  if (existingSnap.exists) {
    const existing = existingSnap.data()!;
    if (existing.userId !== decoded.uid) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
    if (existing.status === "completed") {
      return NextResponse.json({
        status: "completed",
        granted: false,
        credits: Number(existing.credits ?? 0),
        transactionDocId: docId,
      });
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
      return NextResponse.json({
        status: "expired",
        granted: false,
        message: "This pending transaction has expired after 72 hours.",
      });
    }
  }

  if (provider === "paystack") {
    const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!secretKey) {
      return NextResponse.json(
        { error: "Paystack secret key is not configured." },
        { status: 503 }
      );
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
      return NextResponse.json(
        {
          status: "pending",
          granted: false,
          message:
            result.message || "Unable to verify Paystack transaction yet.",
        },
        { status: 200 }
      );
    }

    const data = result.data;
    const gatewayStatus = String(data.status ?? "").toLowerCase();
    const metadata = parseMetadata(data.metadata);
    const metaUserId =
      typeof metadata?.userId === "string" ? metadata.userId.trim() : "";

    if (metaUserId && metaUserId !== decoded.uid) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const pack = getCreditPackById(String(metadata?.packId ?? ""));
    if (!pack) {
      return NextResponse.json(
        { error: "Unknown credit pack on Paystack transaction." },
        { status: 400 }
      );
    }

    if (gatewayStatus === "success") {
      const paidCurrency = String(data.currency ?? "NGN").toUpperCase();
      if (
        paidCurrency !== "NGN" ||
        typeof data.amount !== "number" ||
        data.amount < pack.ngnKobo
      ) {
        return NextResponse.json(
          { error: "Paystack charge amount or currency does not match pack." },
          { status: 400 }
        );
      }

      const granted = await grantUserCredits({
        userId: decoded.uid,
        credits: pack.credits,
        transactionId: String(data.reference ?? lookupId),
        checkoutId: lookupId,
        provider: "paystack",
        amount: Number((data.amount / 100).toFixed(2)),
        currency: "NGN",
        packId: pack.id,
        email: data.customer?.email ?? decoded.email ?? null,
      });

      return NextResponse.json({
        status: "completed",
        granted: granted.granted,
        credits: pack.credits,
        transactionDocId: granted.transactionDocId,
      });
    }

    if (gatewayStatus === "failed" || gatewayStatus === "reversed") {
      await markTransactionStatus({
        provider: "paystack",
        transactionId: lookupId,
        status: "failed",
        reason: `Paystack reported status: ${gatewayStatus}`,
      });
      return NextResponse.json({
        status: "failed",
        granted: false,
        gatewayStatus,
        message: `Payment ${gatewayStatus} on Paystack.`,
      });
    }

    return NextResponse.json({
      status: "pending",
      granted: false,
      gatewayStatus,
      message: `Transaction is still ${gatewayStatus || "pending"} on Paystack.`,
    });
  }

  // Polar verification
  const accessToken = process.env.POLAR_ACCESS_TOKEN?.trim();
  if (!accessToken) {
    return NextResponse.json(
      { error: "Polar.sh access token is not configured." },
      { status: 503 }
    );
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
      (externalCustomerId && externalCustomerId !== decoded.uid) ||
      (!externalCustomerId && metaUserId && metaUserId !== decoded.uid)
    ) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const metaPackId =
      typeof checkout.metadata?.packId === "string"
        ? checkout.metadata.packId.trim()
        : "";
    const pack =
      getCreditPackById(metaPackId) ??
      getPackByPolarProductId(checkout.product_id);

    if (!pack) {
      return NextResponse.json(
        { error: "Unknown credit pack on Polar checkout." },
        { status: 400 }
      );
    }

    if (checkout.status === "succeeded") {
      const amountUsd =
        typeof checkout.total_amount === "number" && checkout.total_amount >= 0
          ? Number((checkout.total_amount / 100).toFixed(2))
          : pack.usdPrice;

      const granted = await grantUserCredits({
        userId: decoded.uid,
        credits: pack.credits,
        transactionId: checkout.id,
        checkoutId: checkout.id,
        provider: "polar",
        amount: amountUsd,
        currency: "USD",
        packId: pack.id,
        email: checkout.customer_email ?? decoded.email ?? null,
      });

      return NextResponse.json({
        status: "completed",
        granted: granted.granted,
        credits: pack.credits,
        transactionDocId: granted.transactionDocId,
      });
    }

    if (checkout.status === "failed" || checkout.status === "expired") {
      await markTransactionStatus({
        provider: "polar",
        transactionId: checkout.id,
        status: checkout.status === "expired" ? "expired" : "failed",
        reason: `Polar checkout status: ${checkout.status}`,
      });
      return NextResponse.json({
        status: checkout.status === "expired" ? "expired" : "failed",
        granted: false,
        gatewayStatus: checkout.status,
        message: `Polar checkout ${checkout.status}.`,
      });
    }

    return NextResponse.json({
      status: "pending",
      granted: false,
      gatewayStatus: checkout.status,
      message: `Checkout is still ${checkout.status} on Polar.`,
    });
  } catch (error) {
    console.error("Polar checkout verification failed:", error);
    return NextResponse.json(
      {
        status: "pending",
        granted: false,
        message: "Unable to verify Polar checkout status right now.",
      },
      { status: 200 }
    );
  }
}
