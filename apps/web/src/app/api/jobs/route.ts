import { NextRequest, NextResponse } from "next/server";
import type { Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import type { GenerationJob } from "@retro-studio/shared";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";
import { isJobInProgress, parseGenerationJob } from "@/lib/jobs";
import {
  isMissingIndexError,
  parsePageLimit,
  safeCountQuery,
  type CursorPaginationMeta,
} from "@/lib/serverPagination";

type GalleryFilter = "all" | "selfie_packs" | "videos" | "active";

const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 48;
const MAX_SCAN_DOCS = 250;
const ACTIVE_STATUSES = [
  "queued",
  "generating_image",
  "generating_video",
  "post_processing",
];

function matchesGalleryFilter(job: GenerationJob, filter: GalleryFilter): boolean {
  if (filter === "selfie_packs") return job.outputType === "selfie_pack";
  if (filter === "videos") return job.outputType !== "selfie_pack";
  if (filter === "active") return isJobInProgress(job.status);
  return true;
}

export async function GET(req: NextRequest) {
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

  const sp = req.nextUrl.searchParams;
  const rawFilter = (sp.get("filter") ?? "all").trim();
  const filter: GalleryFilter =
    rawFilter === "selfie_packs" ||
    rawFilter === "videos" ||
    rawFilter === "active"
      ? rawFilter
      : "all";
  const pageSize = parsePageLimit(sp.get("limit"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const cursorId = (sp.get("cursor") ?? "").trim();

  try {
    const db = getAdminDb();
    const collection = db.collection("jobs");
    const userBase = collection.where("userId", "==", decoded.uid);
    const totalCountPromise =
      filter === "all"
        ? safeCountQuery(userBase)
        : filter === "active"
          ? safeCountQuery(userBase.where("status", "in", ACTIVE_STATUSES))
          : Promise.resolve(undefined);

    let cursorDoc: QueryDocumentSnapshot | null = null;
    if (cursorId) {
      const snap = await collection.doc(cursorId).get();
      if (snap.exists && snap.data()?.userId === decoded.uid) {
        cursorDoc = snap as QueryDocumentSnapshot;
      }
    }

    try {
      const orderedBase: Query = userBase.orderBy("createdAt", "desc");

      if (filter === "all") {
        let pagedQuery = orderedBase;
        if (cursorDoc) {
          pagedQuery = pagedQuery.startAfter(cursorDoc);
        }
        const [snap, totalCount] = await Promise.all([
          pagedQuery.limit(pageSize + 1).get(),
          totalCountPromise,
        ]);

        const hasMore = snap.docs.length > pageSize;
        const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
        const jobs = pageDocs.map((doc) =>
          parseGenerationJob(doc.id, doc.data() as Record<string, unknown>)
        );

        const pagination: CursorPaginationMeta = {
          pageSize,
          hasMore,
          nextCursor: hasMore ? pageDocs[pageDocs.length - 1]?.id ?? null : null,
          ...(typeof totalCount === "number" ? { totalCount } : {}),
        };

        return NextResponse.json({ jobs, pagination });
      }

      // Filtered view: scan ordered user jobs in small batches from cursor
      const matched: Array<{ doc: QueryDocumentSnapshot; job: GenerationJob }> = [];
      let scanCursor: QueryDocumentSnapshot | null = cursorDoc;
      let scanned = 0;
      let exhausted = false;
      const batchSize = Math.min(60, Math.max(pageSize * 3, 30));

      while (matched.length <= pageSize && scanned < MAX_SCAN_DOCS) {
        let q = orderedBase;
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
          const item = parseGenerationJob(
            doc.id,
            doc.data() as Record<string, unknown>
          );
          if (matchesGalleryFilter(item, filter)) {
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

      const totalCount = await totalCountPromise;
      const hasMore = matched.length > pageSize || (!exhausted && scanned >= MAX_SCAN_DOCS);
      const pageItems = matched.slice(0, pageSize);

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor: hasMore
          ? pageItems[pageItems.length - 1]?.doc.id ?? scanCursor?.id ?? null
          : null,
        ...(typeof totalCount === "number" ? { totalCount } : {}),
      };

      return NextResponse.json({
        jobs: pageItems.map((m) => m.job),
        pagination,
      });
    } catch (queryErr) {
      if (!isMissingIndexError(queryErr)) {
        throw queryErr;
      }

      // Fallback when composite index (userId, createdAt) is still building
      const snap = await userBase.limit(200).get();
      const filtered = snap.docs
        .map((doc) =>
          parseGenerationJob(doc.id, doc.data() as Record<string, unknown>)
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .filter((job) => matchesGalleryFilter(job, filter));

      const startIdx = cursorId
        ? Math.max(0, filtered.findIndex((item) => item.id === cursorId) + 1)
        : 0;
      const slice = filtered.slice(startIdx, startIdx + pageSize + 1);
      const hasMore = slice.length > pageSize;
      const jobs = hasMore ? slice.slice(0, pageSize) : slice;

      const pagination: CursorPaginationMeta = {
        pageSize,
        hasMore,
        nextCursor: hasMore ? jobs[jobs.length - 1]?.id ?? null : null,
        totalCount: filtered.length,
      };

      return NextResponse.json({ jobs, pagination });
    }
  } catch (error) {
    console.error("[jobs] Failed to list user jobs:", error);
    return NextResponse.json(
      { error: "Unable to load your creations right now." },
      { status: 500 }
    );
  }
}
