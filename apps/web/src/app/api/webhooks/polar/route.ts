import { NextRequest, NextResponse } from "next/server";
import { Webhooks } from "@polar-sh/nextjs";
import { getCreditPackById } from "@retro-studio/shared";
import { getPackByPolarProductId } from "@/lib/payments/config";
import { grantUserCredits } from "@/lib/payments/credits";

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.POLAR_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "Polar webhook secret is not configured." },
      { status: 503 }
    );
  }

  const handler = Webhooks({
    webhookSecret,
    onOrderPaid: async (payload) => {
      const order = payload.data;
      const metaUserId =
        typeof order.metadata?.userId === "string"
          ? order.metadata.userId.trim()
          : "";
      const externalCustomerId = order.customer?.external_id?.trim() ?? "";
      const userId = externalCustomerId || metaUserId;

      const metaPackId =
        typeof order.metadata?.packId === "string"
          ? order.metadata.packId.trim()
          : "";
      const pack =
        getCreditPackById(metaPackId) ?? getPackByPolarProductId(order.product_id);

      if (!userId || !pack || !order.id) {
        console.error("Polar order.paid missing fulfillment fields", {
          orderId: order.id,
          userId,
          metaPackId,
          productId: order.product_id,
        });
        throw new Error("Missing userId, pack, or order id on Polar order.paid webhook.");
      }

      const amountUsd =
        typeof order.total_amount === "number" && order.total_amount >= 0
          ? Number((order.total_amount / 100).toFixed(2))
          : pack.usdPrice;

      await grantUserCredits({
        userId,
        credits: pack.credits,
        transactionId: order.id,
        checkoutId: order.checkout_id ?? null,
        provider: "polar",
        amount: amountUsd,
        currency: "USD",
        packId: pack.id,
        email: order.customer?.email ?? null,
      });
    },
  });

  return handler(req);
}
