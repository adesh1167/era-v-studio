import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCreditPackById } from "@retro-studio/shared";
import { grantUserCredits } from "@/lib/payments/credits";

interface PaystackWebhookPayload {
  event?: string;
  data?: {
    id?: number | string;
    reference?: string;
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
          credits?: unknown;
        };
  };
}

function parseMetadata(
  raw: NonNullable<PaystackWebhookPayload["data"]>["metadata"]
): Record<string, unknown> | null {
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
  const rawBody = await req.text();
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();

  if (!secretKey) {
    return NextResponse.json(
      { error: "Paystack secret key is not configured." },
      { status: 503 }
    );
  }

  const signature = req.headers.get("x-paystack-signature")?.trim();
  if (!signature) {
    return NextResponse.json(
      { error: "Missing Paystack signature header." },
      { status: 401 }
    );
  }

  const expectedSignature = createHmac("sha512", secretKey)
    .update(rawBody)
    .digest("hex");

  const sigBuf = Buffer.from(signature.toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expectedSignature.toLowerCase(), "utf8");

  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return NextResponse.json({ error: "Invalid Paystack signature." }, { status: 401 });
  }

  let payload: PaystackWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as PaystackWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (payload.event !== "charge.success") {
    return NextResponse.json({ received: true, ignored: true }, { status: 200 });
  }

  const data = payload.data;
  const metadata = parseMetadata(data?.metadata);
  const userId =
    typeof metadata?.userId === "string" ? metadata.userId.trim() : "";
  const pack = getCreditPackById(String(metadata?.packId ?? ""));
  const transactionId = String(data?.reference ?? data?.id ?? "").trim();
  const paidCurrency = String(data?.currency ?? "NGN").toUpperCase();

  if (!userId || !pack || !transactionId) {
    return NextResponse.json(
      { error: "Missing userId, packId, or transaction reference in Paystack event." },
      { status: 400 }
    );
  }

  if (
    paidCurrency !== "NGN" ||
    typeof data?.amount !== "number" ||
    data.amount < pack.ngnKobo
  ) {
    return NextResponse.json(
      { error: "Paystack charge amount or currency does not match selected pack." },
      { status: 400 }
    );
  }

  const result = await grantUserCredits({
    userId,
    credits: pack.credits,
    transactionId,
    provider: "paystack",
    amount: Number((data.amount / 100).toFixed(2)),
    currency: "NGN",
    packId: pack.id,
    email: data.customer?.email ?? null,
  });

  return NextResponse.json(
    {
      received: true,
      granted: result.granted,
      transactionId: result.transactionDocId,
    },
    { status: 200 }
  );
}
