import { NextRequest, NextResponse } from "next/server";
import type { QueryDocumentSnapshot } from "firebase-admin/firestore";
import type { AdminUserSummary } from "@retro-studio/shared";
import { verifyAdminRequest } from "@/lib/adminAuth";
import { serializeAdminUserSummary } from "@/lib/adminSerializers";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import {
  parsePageLimit,
  safeCountQuery,
  type CursorPaginationMeta,
} from "@/lib/serverPagination";

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin", "support"]);
  if (!auth.ok) {
    return auth.response;
  }

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const pageSize = parsePageLimit(
    req.nextUrl.searchParams.get("limit"),
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE
  );
  const cursorId = (req.nextUrl.searchParams.get("cursor") ?? "").trim();
  const db = getAdminDb();
  const adminAuth = getAdminAuth();

  try {
    if (!q) {
      const usersCol = db.collection("users");
      let cursorDoc: QueryDocumentSnapshot | null = null;
      if (cursorId) {
        const snap = await usersCol.doc(cursorId).get();
        if (snap.exists) {
          cursorDoc = snap as QueryDocumentSnapshot;
        }
      }

      let pagedQuery = usersCol.orderBy("updatedAt", "desc");
      if (cursorDoc) {
        pagedQuery = pagedQuery.startAfter(cursorDoc);
      }

      const [snap, totalCount] = await Promise.all([
        pagedQuery.limit(pageSize + 1).get(),
        safeCountQuery(usersCol),
      ]);

      const hasMore = snap.docs.length > pageSize;
      const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
      const users = pageDocs.map((doc) =>
        serializeAdminUserSummary(doc.id, doc.data())
      );

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null,
        ...(typeof totalCount === "number" ? { totalCount } : {}),
      };

      return NextResponse.json({ users, query: "", pagination });
    }

    const foundByUid = new Map<string, AdminUserSummary>();

    const addUserDoc = async (uid: string, matchContext: string) => {
      if (!uid || foundByUid.has(uid)) {
        return;
      }
      const doc = await db.collection("users").doc(uid).get();
      if (doc.exists) {
        foundByUid.set(
          uid,
          serializeAdminUserSummary(uid, doc.data() ?? {}, matchContext)
        );
        return;
      }
      try {
        const authUser = await adminAuth.getUser(uid);
        foundByUid.set(uid, {
          uid: authUser.uid,
          email: authUser.email ?? "",
          displayName: authUser.displayName ?? null,
          photoURL: authUser.photoURL ?? null,
          credits: 0,
          createdAt: authUser.metadata.creationTime ?? "",
          updatedAt: authUser.metadata.lastSignInTime ?? "",
          matchContext,
        });
      } catch {
        // Ignore missing Auth record
      }
    };

    const qLower = q.toLowerCase();
    const safeTxLookupIds = [`polar_${q.replace(/\//g, "_")}`, `paystack_${q.replace(/\//g, "_")}`, q.replace(/\//g, "_")];

    const [
      directUserSnap,
      authByEmail,
      emailQuerySnap,
      directJobSnap,
      txDocSnaps,
      txIdQuerySnap,
      checkoutIdQuerySnap,
    ] = await Promise.all([
      db.collection("users").doc(q).get().catch(() => null),
      q.includes("@")
        ? adminAuth.getUserByEmail(q).catch(() => null)
        : Promise.resolve(null),
      q.includes("@")
        ? db.collection("users").where("email", "==", qLower).limit(10).get()
        : Promise.resolve(null),
      db.collection("jobs").doc(q).get().catch(() => null),
      Promise.all(
        safeTxLookupIds.map((docId) =>
          db.collection("transactions").doc(docId).get().catch(() => null)
        )
      ),
      db
        .collection("transactions")
        .where("transactionId", "==", q)
        .limit(5)
        .get(),
      db
        .collection("transactions")
        .where("checkoutId", "==", q)
        .limit(5)
        .get(),
    ]);

    if (directUserSnap?.exists) {
      foundByUid.set(
        directUserSnap.id,
        serializeAdminUserSummary(
          directUserSnap.id,
          directUserSnap.data() ?? {},
          "Matched UID"
        )
      );
    }

    if (authByEmail) {
      await addUserDoc(authByEmail.uid, "Matched Email");
    }

    if (emailQuerySnap) {
      for (const doc of emailQuerySnap.docs) {
        if (!foundByUid.has(doc.id)) {
          foundByUid.set(
            doc.id,
            serializeAdminUserSummary(doc.id, doc.data(), "Matched Email")
          );
        }
      }
    }

    if (directJobSnap?.exists) {
      const jobUid = String(directJobSnap.data()?.userId ?? "");
      if (jobUid) {
        await addUserDoc(jobUid, `Matched Job #${directJobSnap.id}`);
      }
    }

    const matchedTxDocs = [
      ...txDocSnaps.filter((s): s is NonNullable<typeof s> => Boolean(s?.exists)),
      ...txIdQuerySnap.docs,
      ...checkoutIdQuerySnap.docs,
    ];

    for (const txDoc of matchedTxDocs) {
      const txUid = String(txDoc.data()?.userId ?? "");
      if (txUid) {
        await addUserDoc(txUid, `Matched Payment Ref (${txDoc.id})`);
      }
    }

    const users = Array.from(foundByUid.values());
    const pagination: CursorPaginationMeta = {
      pageSize,
      hasMore: false,
      nextCursor: null,
      totalCount: users.length,
    };

    return NextResponse.json({
      users,
      query: q,
      pagination,
    });
  } catch (error) {
    console.error("[admin/users] Search failed:", error);
    return NextResponse.json(
      { error: "Unable to search customer records." },
      { status: 500 }
    );
  }
}
