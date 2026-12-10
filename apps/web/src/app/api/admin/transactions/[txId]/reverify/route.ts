import { NextRequest, NextResponse } from "next/server";
import type { PaymentProvider } from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import { verifyProviderTransaction } from "@/lib/payments/verify";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ txId: string }> }
) {
  const auth = await verifyAdminRequest(req, ["super_admin", "support"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { txId: rawTxId } = await context.params;
  const txId = rawTxId.trim();
  if (!txId) {
    return NextResponse.json(
      { error: "Transaction ID is required." },
      { status: 400 }
    );
  }

  let reason = "Manual support transaction re-verification";
  try {
    const body = (await req.json()) as { reason?: unknown };
    if (typeof body?.reason === "string" && body.reason.trim()) {
      reason = body.reason.trim().slice(0, 300);
    }
  } catch {
    // Optional JSON body
  }

  const db = getAdminDb();

  try {
    const snap = await db.collection("transactions").doc(txId).get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Transaction record not found." },
        { status: 404 }
      );
    }

    const data = snap.data() ?? {};
    const previousStatus = String(data.status ?? "pending");
    if (previousStatus === "completed") {
      return NextResponse.json({
        status: "completed",
        granted: false,
        alreadyCompleted: true,
        transactionDocId: txId,
      });
    }

    const provider: PaymentProvider =
      data.provider === "paystack" ? "paystack" : "polar";
    const lookupId =
      (typeof data.checkoutId === "string" && data.checkoutId.trim()) ||
      (typeof data.transactionId === "string" && data.transactionId.trim()) ||
      txId;

    const result = await verifyProviderTransaction({
      provider,
      lookupId,
      expectedUserId:
        typeof data.userId === "string" ? data.userId : undefined,
      fallbackEmail: typeof data.email === "string" ? data.email : null,
      allowAnyOwner: true,
    });

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "transaction.reverify",
      targetType: "transaction",
      targetId: txId,
      reason,
      before: { status: previousStatus },
      after: {
        httpStatus: result.httpStatus,
        ...result.body,
      },
    });

    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (error) {
    console.error(`[admin/transactions/${txId}/reverify] Failed:`, error);
    return NextResponse.json(
      { error: "Unable to re-verify transaction." },
      { status: 500 }
    );
  }
}
