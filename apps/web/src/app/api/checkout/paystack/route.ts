import { NextRequest, NextResponse } from "next/server";
import { getCreditPackById } from "@retro-studio/shared";
import { ensureUserProfile, verifyBearerToken } from "@/lib/firebase/admin";
import { getAppBaseUrl } from "@/lib/payments/config";
import { createPendingTransaction } from "@/lib/payments/credits";

interface PaystackInitializeResponse {
  status: boolean;
  message?: string;
  data?: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

export async function POST(req: NextRequest) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return NextResponse.json({ error: "Your session expired. Please sign in again." }, { status: 401 });
  }

  if (!decoded) {
    return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
  }

  if (!decoded.email) {
    return NextResponse.json(
      { error: "An account email address is required for Paystack checkout." },
      { status: 400 }
    );
  }

  let body: { packId?: unknown };
  try {
    body = (await req.json()) as { packId?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const pack = getCreditPackById(String(body.packId ?? ""));
  if (!pack) {
    return NextResponse.json({ error: "Please pick a credit pack." }, { status: 400 });
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) {
    return NextResponse.json(
      { error: "Checkout is not available right now. Please try again later." },
      { status: 503 }
    );
  }

  try {
    await ensureUserProfile(decoded);

    const callbackUrl = `${getAppBaseUrl(req)}/pricing?checkout=success&provider=paystack&pack=${pack.id}`;

    const upstream = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: decoded.email,
        amount: pack.ngnKobo,
        currency: "NGN",
        callback_url: callbackUrl,
        metadata: {
          userId: decoded.uid,
          packId: pack.id,
          credits: pack.credits,
        },
      }),
    });

    const result = (await upstream.json()) as PaystackInitializeResponse;
    if (!upstream.ok || !result.status || !result.data?.authorization_url) {
      console.error("Paystack initialize failed:", result);
      return NextResponse.json(
        { error: result.message || "Unable to initialize Paystack transaction." },
        { status: 502 }
      );
    }

    await createPendingTransaction({
      userId: decoded.uid,
      provider: "paystack",
      transactionId: result.data.reference,
      checkoutId: result.data.reference,
      packId: pack.id,
      credits: pack.credits,
      amount: pack.ngnPrice,
      currency: "NGN",
      email: decoded.email,
    });

    return NextResponse.json({
      url: result.data.authorization_url,
      reference: result.data.reference,
    });
  } catch (error) {
    console.error("Paystack checkout error:", error);
    return NextResponse.json(
      { error: "We could not start checkout. Please try again." },
      { status: 502 }
    );
  }
}
