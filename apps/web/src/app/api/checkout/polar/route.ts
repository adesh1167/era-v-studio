import { NextRequest, NextResponse } from "next/server";
import { createPolar } from "@polar-sh/sdk/2026-10";
import { getCreditPackById } from "@retro-studio/shared";
import { ensureUserProfile, verifyBearerToken } from "@/lib/firebase/admin";
import {
  getAppBaseUrl,
  getPolarEnvironment,
  getPolarProductIdForPack,
} from "@/lib/payments/config";
import { createPendingTransaction } from "@/lib/payments/credits";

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

  const accessToken = process.env.POLAR_ACCESS_TOKEN?.trim();
  const productId = getPolarProductIdForPack(pack.id);
  if (!accessToken || !productId) {
    return NextResponse.json(
      { error: "This pack is not available right now. Please try again later." },
      { status: 503 }
    );
  }

  try {
    await ensureUserProfile(decoded);

    const polar = createPolar({
      accessToken,
      environment: getPolarEnvironment(),
    });

    const successUrl = `${getAppBaseUrl(req)}/pricing?checkout=success&provider=polar&pack=${pack.id}&checkout_id={CHECKOUT_ID}`;

    const checkout = await polar.checkouts.create({
      products: [productId],
      external_customer_id: decoded.uid,
      customer_email: decoded.email ?? null,
      metadata: {
        userId: decoded.uid,
        packId: pack.id,
        credits: pack.credits,
      },
      success_url: successUrl,
    });

    await createPendingTransaction({
      userId: decoded.uid,
      provider: "polar",
      transactionId: checkout.id,
      checkoutId: checkout.id,
      packId: pack.id,
      credits: pack.credits,
      amount: pack.usdPrice,
      currency: "USD",
      email: decoded.email ?? null,
    });

    return NextResponse.json({
      url: checkout.url,
      checkoutId: checkout.id,
    });
  } catch (error) {
    console.error("Polar checkout creation failed:", error);
    return NextResponse.json(
      { error: "We could not start checkout. Please try again." },
      { status: 502 }
    );
  }
}
