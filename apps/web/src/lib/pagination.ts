/**
 * Slices an array for 1-based pagination, clamping the page into valid bounds.
 */
export function paginateItems<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: number
): {
  items: T[];
  page: number;
  totalPages: number;
  totalItems: number;
} {
  const totalItems = items.length;
  const safePageSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const start = (page - 1) * safePageSize;
  return {
    items: items.slice(start, start + safePageSize),
    page,
    totalPages,
    totalItems,
  };
}

/**
 * Checks whether an ISO timestamp falls within an inclusive YYYY-MM-DD date range.
 * Empty `fromDate` or `toDate` leaves that bound open.
 */
export function matchesDateRange(
  isoDate: string | null | undefined,
  fromDate: string,
  toDate: string
): boolean {
  if (!fromDate && !toDate) return true;
  if (!isoDate) return false;
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return false;

  if (fromDate) {
    const startMs = Date.parse(`${fromDate}T00:00:00`);
    if (!Number.isNaN(startMs) && ts < startMs) {
      return false;
    }
  }

  if (toDate) {
    const endMs = Date.parse(`${toDate}T23:59:59.999`);
    if (!Number.isNaN(endMs) && ts > endMs) {
      return false;
    }
  }

  return true;
}
