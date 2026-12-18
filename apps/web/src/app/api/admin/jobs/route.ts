import { NextRequest, NextResponse } from "next/server";
import type { Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import type { AdminJobView } from "@retro-studio/shared";
import { verifyAdminRequest } from "@/lib/adminAuth";
import {
  IN_PROGRESS_STATUSES,
  serializeAdminJob,
} from "@/lib/adminSerializers";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  isMissingIndexError,
  parseDateRangeBounds,
  parsePageLimit,
  safeCountQuery,
  type CursorPaginationMeta,
} from "@/lib/serverPagination";

type JobFilter =
  | "all"
  | "stuck"
  | "failed_unrefunded"
  | "in_progress"
  | "failed"
  | "completed";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_SCAN_DOCS = 300;
const IN_PROGRESS_LIST = Array.from(IN_PROGRESS_STATUSES);

function matchesJobFilter(job: AdminJobView, filter: JobFilter): boolean {
  switch (filter) {
    case "stuck":
      return job.isStuck;
    case "failed_unrefunded":
      return job.status === "failed" && !job.refunded;
    case "in_progress":
      return IN_PROGRESS_STATUSES.has(job.status);
    case "failed":
      return job.status === "failed";
    case "completed":
      return job.status === "completed";
    case "all":
    default:
      return true;
  }
}

function matchesSearchAndDate(
  job: AdminJobView,
  searchQuery: string,
  fromIso: string | null,
  toIso: string | null
): boolean {
  const ts = job.createdAt || job.updatedAt;
  if (fromIso && ts < fromIso) return false;
  if (toIso && ts > toIso) return false;
  if (!searchQuery) return true;
  return (
    job.id.toLowerCase().includes(searchQuery) ||
    (job.userEmail ?? "").toLowerCase().includes(searchQuery) ||
    job.userId.toLowerCase().includes(searchQuery) ||
    job.templateId.toLowerCase().includes(searchQuery) ||
    job.outputType.toLowerCase().includes(searchQuery)
  );
}

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin", "support"]);
  if (!auth.ok) {
    return auth.response;
  }

  const sp = req.nextUrl.searchParams;
  const filterParam = (sp.get("filter") ?? "stuck") as JobFilter;
  const pageSize = parsePageLimit(sp.get("limit"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const cursorId = (sp.get("cursor") ?? "").trim();
  const searchQuery = (sp.get("q") ?? "").trim().toLowerCase();
  const { fromIso, toIso } = parseDateRangeBounds(sp.get("from"), sp.get("to"));
  const includeCounts = sp.get("includeCounts") !== "0";

  try {
    const db = getAdminDb();
    const collection = db.collection("jobs");
    const nowMs = Date.now();

    // Lightweight aggregation counts (0 document bytes transferred for status counts)
    const countsPromise = includeCounts
      ? (async () => {
          const [
            allCount,
            completedCount,
            failedCount,
            inProgressSnap,
            unrefundedCount,
          ] = await Promise.all([
            safeCountQuery(collection),
            safeCountQuery(collection.where("status", "==", "completed")),
            safeCountQuery(collection.where("status", "==", "failed")),
            // Fetch only active in-progress jobs (small bounded set) to compute exact stuck count
            collection.where("status", "in", IN_PROGRESS_LIST).limit(200).get(),
            safeCountQuery(
              collection
                .where("status", "==", "failed")
                .where("refunded", "==", false)
            ),
          ]);

          let stuckCount = 0;
          for (const doc of inProgressSnap.docs) {
            if (serializeAdminJob(doc.id, doc.data(), nowMs).isStuck) {
              stuckCount += 1;
            }
          }

          return {
            all: allCount ?? 0,
            stuck: stuckCount,
            failed_unrefunded: unrefundedCount ?? 0,
            in_progress: inProgressSnap.size,
            failed: failedCount ?? 0,
            completed: completedCount ?? 0,
          };
        })()
      : Promise.resolve(undefined);

    let cursorDoc: QueryDocumentSnapshot | null = null;
    if (cursorId) {
      const snap = await collection.doc(cursorId).get();
      if (snap.exists) {
        cursorDoc = snap as QueryDocumentSnapshot;
      }
    }

    const canDirectQuery =
      !searchQuery &&
      (filterParam === "all" ||
        filterParam === "completed" ||
        filterParam === "failed");

    let jobs: AdminJobView[] = [];
    let hasMore = false;
    let nextCursor: string | null = null;
    let totalCount: number | undefined;
    let usedDirectQuery = false;

    if (canDirectQuery) {
      let directQuery: Query = collection;
      if (filterParam === "completed" || filterParam === "failed") {
        directQuery = directQuery.where("status", "==", filterParam);
      }
      if (fromIso) directQuery = directQuery.where("createdAt", ">=", fromIso);
      if (toIso) directQuery = directQuery.where("createdAt", "<=", toIso);
      directQuery = directQuery.orderBy("createdAt", "desc");

      try {
        let paged = directQuery;
        if (cursorDoc) {
          paged = paged.startAfter(cursorDoc);
        }
        const [snap, exactTotal] = await Promise.all([
          paged.limit(pageSize + 1).get(),
          fromIso || toIso ? safeCountQuery(directQuery) : Promise.resolve(undefined),
        ]);
        hasMore = snap.docs.length > pageSize;
        const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
        jobs = pageDocs.map((doc) => serializeAdminJob(doc.id, doc.data(), nowMs));
        nextCursor = hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null;
        totalCount = exactTotal;
        usedDirectQuery = true;
      } catch (err) {
        if (!isMissingIndexError(err)) {
          throw err;
        }
      }
    }

    // Ordered batch scan for compound filters (`stuck`, `failed_unrefunded`, `in_progress`),
    // search queries, or composite-index fallback.
    if (!usedDirectQuery) {
      let baseQuery: Query = collection;
      if (fromIso) baseQuery = baseQuery.where("createdAt", ">=", fromIso);
      if (toIso) baseQuery = baseQuery.where("createdAt", "<=", toIso);
      baseQuery = baseQuery.orderBy("createdAt", "desc");

      const matched: Array<{ doc: QueryDocumentSnapshot; job: AdminJobView }> = [];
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
          const item = serializeAdminJob(doc.id, doc.data(), nowMs);
          if (
            matchesJobFilter(item, filterParam) &&
            matchesSearchAndDate(item, searchQuery, fromIso, toIso)
          ) {
            matched.push({ doc, job: item });
            if (matched.length > pageSize) break;
          }
        }
        scanCursor = snap.docs[snap.docs.length - 1] ?? null;
        if (snap.docs.length < batchSize) {
          exhausted = true;
          break;
        }
      }

      hasMore = matched.length > pageSize || (!exhausted && scanned >= MAX_SCAN_DOCS);
      const pageItems = matched.slice(0, pageSize);
      jobs = pageItems.map((m) => m.job);
      nextCursor = hasMore
        ? pageItems[pageItems.length - 1]?.doc.id ?? scanCursor?.id ?? null
        : null;
    }

    const counts = await countsPromise;
    if (
      totalCount === undefined &&
      counts &&
      !searchQuery &&
      !fromIso &&
      !toIso
    ) {
      totalCount = counts[filterParam];
    }

    const pagination: CursorPaginationMeta = {
      pageSize,
      hasMore,
      nextCursor,
      ...(typeof totalCount === "number" ? { totalCount } : {}),
    };

    return NextResponse.json({
      jobs,
      ...(counts ? { counts } : {}),
      filter: filterParam,
      pagination,
    });
  } catch (error) {
    console.error("[admin/jobs] Failed to list jobs:", error);
    return NextResponse.json(
      { error: "Unable to load jobs queue." },
      { status: 500 }
    );
  }
}
