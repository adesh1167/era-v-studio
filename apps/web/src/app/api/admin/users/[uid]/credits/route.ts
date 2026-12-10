import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AdminCreditAdjustmentSchema } from "@retro-studio/shared";
import {
  getSupportCreditGrantCap,
  verifyAdminRequest,
  writeAdminAuditLog,
} from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";

class CustomerNotFoundError extends Error {}
class NegativeBalanceError extends Error {
  constructor(public readonly currentCredits: number) {
    super("Adjustment would result in a negative credit balance.");
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  const auth = await verifyAdminRequest(req, ["super_admin", "support"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { uid: rawUid } = await context.params;
  const uid = rawUid.trim();
  if (!uid) {
    return NextResponse.json({ error: "User ID is required." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = AdminCreditAdjustmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid credit adjustment." },
      { status: 400 }
    );
  }

  const { delta, reason, note } = parsed.data;
  const supportCap = getSupportCreditGrantCap();
  if (auth.admin.role === "support" && Math.abs(delta) > supportCap) {
    return NextResponse.json(
      {
        error: `Support role is capped at +/-${supportCap} credits per adjustment.`,
      },
      { status: 403 }
    );
  }

  const db = getAdminDb();
  const userRef = db.collection("users").doc(uid);

  try {
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists) {
        throw new CustomerNotFoundError();
      }
      const data = snap.data() ?? {};
      const beforeCredits =
        typeof data.credits === "number" ? data.credits : 0;
      const afterCredits = beforeCredits + delta;

      if (afterCredits < 0) {
        throw new NegativeBalanceError(beforeCredits);
      }

      tx.update(userRef, {
        credits: FieldValue.increment(delta),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { beforeCredits, afterCredits };
    });

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "credits.adjust",
      targetType: "user",
      targetId: uid,
      reason: `${reason}: ${note}`,
      before: { credits: result.beforeCredits },
      after: { credits: result.afterCredits, delta, reason },
    });

    return NextResponse.json({
      uid,
      beforeCredits: result.beforeCredits,
      afterCredits: result.afterCredits,
      delta,
    });
  } catch (error) {
    if (error instanceof CustomerNotFoundError) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }
    if (error instanceof NegativeBalanceError) {
      return NextResponse.json(
        {
          error: `Cannot reduce credits below 0 (current balance: ${error.currentCredits}).`,
        },
        { status: 400 }
      );
    }
    console.error(`[admin/users/${uid}/credits] Adjustment failed:`, error);
    return NextResponse.json(
      { error: "Unable to adjust customer credits." },
      { status: 500 }
    );
  }
}
