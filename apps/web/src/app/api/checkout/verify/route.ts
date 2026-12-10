import { NextRequest, NextResponse } from "next/server";
import type { PaymentProvider } from "@retro-studio/shared";
import { verifyBearerToken } from "@/lib/firebase/admin";
import { verifyProviderTransaction } from "@/lib/payments/verify";

export async function POST(req: NextRequest) {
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

  let body: { provider?: unknown; reference?: unknown; checkoutId?: unknown };
  try {
    body = (await req.json()) as {
      provider?: unknown;
      reference?: unknown;
      checkoutId?: unknown;
    };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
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

  const result = await verifyProviderTransaction({
    provider,
    lookupId,
    expectedUserId: decoded.uid,
    fallbackEmail: decoded.email ?? null,
    allowAnyOwner: false,
  });

  return NextResponse.json(result.body, { status: result.httpStatus });
}
