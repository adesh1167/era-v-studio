import { NextRequest, NextResponse } from "next/server";
import type { Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import type { AdminAuditLog } from "@retro-studio/shared";
import { verifyAdminRequest } from "@/lib/adminAuth";
import { serializeAdminAuditLog } from "@/lib/adminSerializers";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  isMissingIndexError,
  parseDateRangeBounds,
  parsePageLimit,
  safeCountQuery,
  type CursorPaginationMeta,
} from "@/lib/serverPagination";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_SCAN_DOCS = 300;

function matchesFilters(
  entry: AdminAuditLog,
  actionFilter: string,
  actorFilter: string,
  searchFilter: string,
  fromIso: string | null,
  toIso: string | null
): boolean {
  if (fromIso && entry.createdAt < fromIso) return false;
  if (toIso && entry.createdAt > toIso) return false;
  if (actionFilter && !entry.action.toLowerCase().includes(actionFilter)) {
    return false;
  }
  if (
    actorFilter &&
    !entry.actorEmail.toLowerCase().includes(actorFilter) &&
    !entry.actorUid.toLowerCase().includes(actorFilter)
  ) {
    return false;
  }
  if (searchFilter) {
    const afterEmail =
      entry.after && typeof entry.after.email === "string"
        ? entry.after.email
        : entry.after && typeof entry.after.userEmail === "string"
          ? entry.after.userEmail
          : "";
    const targetText = `${entry.targetType}:${entry.targetId} ${afterEmail}`.toLowerCase();
    const matches =
      targetText.includes(searchFilter) ||
      entry.reason.toLowerCase().includes(searchFilter) ||
      entry.action.toLowerCase().includes(searchFilter) ||
      entry.actorEmail.toLowerCase().includes(searchFilter);
    if (!matches) return false;
  }
  return true;
}

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  const sp = req.nextUrl.searchParams;
  const pageSize = parsePageLimit(sp.get("limit"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const cursorId = (sp.get("cursor") ?? "").trim();
  const actionFilter = (sp.get("action") ?? "").trim().toLowerCase();
  const actorFilter = (sp.get("actor") ?? "").trim().toLowerCase();
  const searchFilter = (sp.get("q") ?? "").trim().toLowerCase();
  const { fromIso, toIso } = parseDateRangeBounds(sp.get("from"), sp.get("to"));
  const scopedToSelf = auth.admin.role !== "super_admin";
  const hasSubstringFilters = Boolean(actionFilter || actorFilter || searchFilter);

  try {
    const db = getAdminDb();
    const collection = db.collection("admin_audit_logs");

    let cursorDoc: QueryDocumentSnapshot | null = null;
    if (cursorId) {
      const snap = await collection.doc(cursorId).get();
      if (snap.exists) {
        cursorDoc = snap as QueryDocumentSnapshot;
      }
    }

    const buildBaseQuery = (includeOrderBy: boolean): Query => {
      let q: Query = collection;
      if (scopedToSelf) {
        q = q.where("actorUid", "==", auth.admin.uid);
      }
      if (includeOrderBy) {
        if (fromIso) q = q.where("createdAt", ">=", fromIso);
        if (toIso) q = q.where("createdAt", "<=", toIso);
        q = q.orderBy("createdAt", "desc");
      }
      return q;
    };

    try {
      const baseQuery = buildBaseQuery(true);
      const totalCountPromise = hasSubstringFilters
        ? Promise.resolve(undefined)
        : safeCountQuery(baseQuery);

      if (!hasSubstringFilters) {
        let pageQuery = baseQuery;
        if (cursorDoc) {
          pageQuery = pageQuery.startAfter(cursorDoc);
        }
        const [snap, totalCount] = await Promise.all([
          pageQuery.limit(pageSize + 1).get(),
          totalCountPromise,
        ]);

        const hasMore = snap.docs.length > pageSize;
        const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
        const logs = pageDocs.map((doc) =>
          serializeAdminAuditLog(doc.id, doc.data())
        );

        const pagination: CursorPaginationMeta = {
          pageSize,
          hasMore,
          nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null,
          ...(typeof totalCount === "number" ? { totalCount } : {}),
        };

        return NextResponse.json({ logs, scopedToSelf, pagination });
      }

      // Substring filters active: scan ordered batches from cursor until we fill pageSize + 1
      const matched: Array<{ doc: QueryDocumentSnapshot; log: AdminAuditLog }> = [];
      let scanCursor: QueryDocumentSnapshot | null = cursorDoc;
      let scanned = 0;
      let exhausted = false;
      const batchSize = Math.min(80, Math.max(pageSize * 3, 40));

      while (matched.length <= pageSize && scanned < MAX_SCAN_DOCS) {
        let q = baseQuery;
        if (scanCursor) {
          q = q.startAfter(scanCursor);
        }
        const snap = await q.limit(batchSize).get();
        if (snap.empty) {
          exhausted = true;
          break;
        }
        scanned += snap.docs.length;
        for (const doc of snap.docs) {
          const entry = serializeAdminAuditLog(doc.id, doc.data());
          if (
            matchesFilters(
              entry,
              actionFilter,
              actorFilter,
              searchFilter,
              fromIso,
              toIso
            )
          ) {
            matched.push({ doc, log: entry });
            if (matched.length > pageSize) break;
          }
        }
        scanCursor = snap.docs[snap.docs.length - 1] ?? null;
        if (snap.docs.length < batchSize) {
          exhausted = true;
          break;
        }
      }

      const hasMore = matched.length > pageSize || (!exhausted && scanned >= MAX_SCAN_DOCS);
      const pageItems = matched.slice(0, pageSize);
      const nextCursor = hasMore
        ? pageItems[pageItems.length - 1]?.doc.id ?? scanCursor?.id ?? null
        : null;

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor,
      };

      return NextResponse.json({
        logs: pageItems.map((m) => m.log),
        scopedToSelf,
        pagination,
      });
    } catch (queryError) {
      if (!scopedToSelf || !isMissingIndexError(queryError)) {
        throw queryError;
      }

      // Fallback when composite index (actorUid, createdAt) is not yet deployed
      const fallbackSnap = await collection
        .where("actorUid", "==", auth.admin.uid)
        .limit(200)
        .get();
      const sorted = fallbackSnap.docs
        .map((doc) => serializeAdminAuditLog(doc.id, doc.data()))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .filter((entry) =>
          matchesFilters(
            entry,
            actionFilter,
            actorFilter,
            searchFilter,
            fromIso,
            toIso
          )
        );

      const startIdx = cursorId
        ? Math.max(0, sorted.findIndex((item) => item.id === cursorId) + 1)
        : 0;
      const slice = sorted.slice(startIdx, startIdx + pageSize + 1);
      const hasMore = slice.length > pageSize;
      const logs = hasMore ? slice.slice(0, pageSize) : slice;

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor: hasMore ? logs[logs.length - 1]?.id ?? null : null,
        totalCount: sorted.length,
      };

      return NextResponse.json({ logs, scopedToSelf, pagination });
    }
  } catch (error) {
    console.error("[admin/audit-logs] Failed to load audit logs:", error);
    return NextResponse.json(
      { error: "Unable to load audit logs." },
      { status: 500 }
    );
  }
}
