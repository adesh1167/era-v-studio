"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

export interface PaginationControlsProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
  className?: string;
}

function buildPageRange(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

/**
 * Reusable pagination bar. Automatically hides when totalItems <= pageSize.
 */
export function PaginationControls({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = "items",
  className = "",
}: PaginationControlsProps) {
  const safePageSize = Math.max(1, pageSize);
  const totalPages = Math.ceil(totalItems / safePageSize);

  // Never show pagination controls if all items fit on a single page
  if (totalItems <= safePageSize || totalPages <= 1) {
    return null;
  }

  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = (safePage - 1) * safePageSize + 1;
  const endItem = Math.min(totalItems, safePage * safePageSize);
  const pageList = buildPageRange(safePage, totalPages);

  return (
    <nav
      aria-label="Pagination"
      className={`flex flex-wrap items-center justify-between gap-3 pt-4 ${className}`}
    >
      <p className="font-mono text-[11px] text-muted">
        Showing{" "}
        <span className="font-semibold text-foreground">
          {startItem}–{endItem}
        </span>{" "}
        of <span className="font-semibold text-foreground">{totalItems}</span>{" "}
        {itemLabel}
      </p>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-foreground/15 bg-surface px-2.5 text-xs font-semibold text-muted-soft transition hover:border-foreground/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Prev</span>
        </button>

        {pageList.map((entry, idx) =>
          entry === "ellipsis" ? (
            <span
              key={`ellipsis-${idx}`}
              aria-hidden="true"
              className="px-1.5 font-mono text-xs text-muted"
            >
              …
            </span>
          ) : (
            <button
              key={entry}
              type="button"
              onClick={() => onPageChange(entry)}
              aria-current={entry === safePage ? "page" : undefined}
              className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 font-mono text-xs font-semibold transition ${
                entry === safePage
                  ? "border-primary-soft/50 bg-primary/15 text-primary-light"
                  : "border-foreground/10 bg-surface text-muted-soft hover:border-foreground/25 hover:text-foreground"
              }`}
            >
              {entry}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          aria-label="Next page"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-foreground/15 bg-surface px-2.5 text-xs font-semibold text-muted-soft transition hover:border-foreground/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

export interface ServerPaginationControlsProps {
  page: number;
  pageSize: number;
  itemCount: number;
  hasMore: boolean;
  totalCount?: number;
  loading?: boolean;
  onPrev: () => void;
  onNext: () => void;
  itemLabel?: string;
  className?: string;
}

/**
 * Reusable server-side cursor pagination bar.
 * Automatically hides when on page 1 with no further pages.
 */
export function ServerPaginationControls({
  page,
  pageSize,
  itemCount,
  hasMore,
  totalCount,
  loading = false,
  onPrev,
  onNext,
  itemLabel = "items",
  className = "",
}: ServerPaginationControlsProps) {
  const safePage = Math.max(1, page);
  const safePageSize = Math.max(1, pageSize);

  if (safePage === 1 && !hasMore) {
    return null;
  }

  const startItem = itemCount === 0 ? 0 : (safePage - 1) * safePageSize + 1;
  const endItem =
    itemCount === 0 ? 0 : (safePage - 1) * safePageSize + itemCount;
  const totalPages =
    typeof totalCount === "number" && totalCount > 0
      ? Math.max(1, Math.ceil(totalCount / safePageSize))
      : null;

  return (
    <nav
      aria-label="Pagination"
      className={`flex flex-wrap items-center justify-between gap-3 pt-4 ${className}`}
    >
      <p className="font-mono text-[11px] text-muted">
        {itemCount > 0 ? (
          <>
            Showing{" "}
            <span className="font-semibold text-foreground">
              {startItem}–{endItem}
            </span>
            {typeof totalCount === "number" ? (
              <>
                {" "}
                of{" "}
                <span className="font-semibold text-foreground">
                  {totalCount}
                </span>
              </>
            ) : null}{" "}
            {itemLabel}
          </>
        ) : (
          <>Page {safePage}</>
        )}
      </p>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onPrev}
          disabled={safePage <= 1 || loading}
          aria-label="Previous page"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-foreground/15 bg-surface px-2.5 text-xs font-semibold text-muted-soft transition hover:border-foreground/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Prev</span>
        </button>

        <span className="inline-flex h-8 items-center rounded-lg border border-primary-soft/40 bg-primary/10 px-2.5 font-mono text-xs font-semibold text-primary-light">
          Page {safePage}
          {totalPages ? ` / ${totalPages}` : ""}
        </span>

        <button
          type="button"
          onClick={onNext}
          disabled={!hasMore || loading}
          aria-label="Next page"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-foreground/15 bg-surface px-2.5 text-xs font-semibold text-muted-soft transition hover:border-foreground/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
