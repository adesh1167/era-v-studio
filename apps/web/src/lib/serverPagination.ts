import type { Query } from "firebase-admin/firestore";

export interface CursorPaginationMeta {
  pageSize: number;
  hasMore: boolean;
  nextCursor: string | null;
  totalCount?: number;
}

/**
 * Parses and clamps a `limit` query parameter into [1, maxLimit].
 */
export function parsePageLimit(
  raw: string | null,
  defaultLimit: number,
  maxLimit: number
): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return defaultLimit;
  }
  return Math.min(maxLimit, Math.max(1, parsed));
}

/**
 * Converts YYYY-MM-DD `from` / `to` query params into ISO-8601 UTC bounds.
 */
export function parseDateRangeBounds(
  fromDate: string | null,
  toDate: string | null
): { fromIso: string | null; toIso: string | null } {
  const cleanFrom = (fromDate ?? "").trim();
  const cleanTo = (toDate ?? "").trim();

  let fromIso: string | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleanFrom)) {
    const ms = Date.parse(`${cleanFrom}T00:00:00.000Z`);
    if (!Number.isNaN(ms)) {
      fromIso = new Date(ms).toISOString();
    }
  }

  let toIso: string | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleanTo)) {
    const ms = Date.parse(`${cleanTo}T23:59:59.999Z`);
    if (!Number.isNaN(ms)) {
      toIso = new Date(ms).toISOString();
    }
  }

  return { fromIso, toIso };
}

/**
 * Detects Firestore FAILED_PRECONDITION / missing composite index errors so
 * API routes can gracefully fall back before `firestore.indexes.json` is deployed.
 */
export function isMissingIndexError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  const message = String((error as { message?: unknown }).message ?? "");
  return (
    code === 9 ||
    code === "failed-precondition" ||
    message.includes("FAILED_PRECONDITION") ||
    message.toLowerCase().includes("requires an index")
  );
}

/**
 * Runs a lightweight Firestore aggregation `.count()` query (0 document bytes
 * transferred), returning `undefined` if an index is not yet available.
 */
export async function safeCountQuery(query: Query): Promise<number | undefined> {
  try {
    const agg = await query.count().get();
    return agg.data().count;
  } catch (error) {
    if (!isMissingIndexError(error)) {
      console.warn("[serverPagination] count() failed:", error);
    }
    return undefined;
  }
}
