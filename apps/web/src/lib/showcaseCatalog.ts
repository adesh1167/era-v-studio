import {
  DEFAULT_SHOWCASE_ITEMS,
  type ShowcaseItemRecord,
  type ShowcaseItemStatus,
} from "@retro-studio/shared";
import { getAdminDb } from "@/lib/firebase/admin";

export const SHOWCASE_COLLECTION = "showcase_items";
const SHOWCASE_CACHE_TTL_MS = 60_000;

interface ShowcaseCacheEntry {
  items: ShowcaseItemRecord[];
  expiresAtMs: number;
}

let showcaseCache: ShowcaseCacheEntry | null = null;

export function invalidateShowcaseCatalogCache(): void {
  showcaseCache = null;
}

const BUILT_IN_SHOWCASE_MAP = new Map<string, ShowcaseItemRecord>(
  DEFAULT_SHOWCASE_ITEMS.map((item) => [item.id, item])
);

export function isBuiltInShowcaseId(id: string): boolean {
  return BUILT_IN_SHOWCASE_MAP.has(id);
}

function normalizeStatus(value: unknown, fallback: ShowcaseItemStatus): ShowcaseItemStatus {
  if (value === "draft" || value === "live" || value === "archived") {
    return value;
  }
  return fallback;
}

function normalizeNullableString(value: unknown, fallback: string | null): string | null {
  if (value === null || value === "") return null;
  if (typeof value === "string") return value;
  return fallback;
}

function mergeShowcaseDoc(
  id: string,
  raw: Record<string, unknown> | undefined,
  builtIn?: ShowcaseItemRecord
): ShowcaseItemRecord {
  const base = builtIn ?? {
    id,
    creatorHandle: "@creator",
    title: "Era V Studio Showcase",
    formatBadge: "10s Video",
    durationOrCount: "00:10 MP4",
    viewsLabel: "100K VIEWS",
    imageSrc: null,
    videoSrc: null,
    alt: "Era V Studio creator showcase clip",
    accentFrom: "#F59E0B",
    accentTo: "#F43F5E",
    slotTag: id.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 32),
    sortOrder: 100,
    status: "live" as const,
    isBuiltIn: false,
  };

  if (!raw) {
    return { ...base, isBuiltIn: Boolean(builtIn) };
  }

  return {
    id,
    creatorHandle:
      typeof raw.creatorHandle === "string" && raw.creatorHandle.trim()
        ? raw.creatorHandle.trim()
        : base.creatorHandle,
    title:
      typeof raw.title === "string" && raw.title.trim()
        ? raw.title.trim()
        : base.title,
    formatBadge:
      typeof raw.formatBadge === "string" && raw.formatBadge.trim()
        ? raw.formatBadge.trim()
        : base.formatBadge,
    durationOrCount:
      typeof raw.durationOrCount === "string" && raw.durationOrCount.trim()
        ? raw.durationOrCount.trim()
        : base.durationOrCount,
    viewsLabel:
      typeof raw.viewsLabel === "string" && raw.viewsLabel.trim()
        ? raw.viewsLabel.trim()
        : base.viewsLabel,
    imageSrc:
      "imageSrc" in raw
        ? normalizeNullableString(raw.imageSrc, base.imageSrc)
        : base.imageSrc,
    videoSrc:
      "videoSrc" in raw
        ? normalizeNullableString(raw.videoSrc, base.videoSrc)
        : base.videoSrc,
    alt:
      typeof raw.alt === "string" && raw.alt.trim() ? raw.alt.trim() : base.alt,
    accentFrom:
      typeof raw.accentFrom === "string" && raw.accentFrom.trim()
        ? raw.accentFrom.trim()
        : base.accentFrom,
    accentTo:
      typeof raw.accentTo === "string" && raw.accentTo.trim()
        ? raw.accentTo.trim()
        : base.accentTo,
    slotTag:
      typeof raw.slotTag === "string" && raw.slotTag.trim()
        ? raw.slotTag.trim()
        : base.slotTag,
    sortOrder:
      typeof raw.sortOrder === "number" && Number.isFinite(raw.sortOrder)
        ? raw.sortOrder
        : base.sortOrder,
    status: normalizeStatus(raw.status, base.status),
    isBuiltIn: Boolean(builtIn),
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : base.createdAt,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : base.updatedAt,
  };
}

async function readFirestoreShowcaseDocs(): Promise<
  Record<string, Record<string, unknown>>
> {
  try {
    const db = getAdminDb();
    const snap = await db.collection(SHOWCASE_COLLECTION).get();
    const map: Record<string, Record<string, unknown>> = {};
    for (const doc of snap.docs) {
      map[doc.id] = doc.data() as Record<string, unknown>;
    }
    return map;
  } catch (error) {
    console.warn(
      "[showcaseCatalog] Unable to read Firestore showcase_items:",
      error instanceof Error ? error.message : String(error)
    );
    return {};
  }
}

async function loadAllShowcaseItems(
  bypassCache = false
): Promise<ShowcaseItemRecord[]> {
  const nowMs = Date.now();
  if (!bypassCache && showcaseCache && nowMs < showcaseCache.expiresAtMs) {
    return showcaseCache.items;
  }

  const overrides = await readFirestoreShowcaseDocs();
  const seenIds = new Set<string>();
  const merged: ShowcaseItemRecord[] = [];

  for (const builtIn of DEFAULT_SHOWCASE_ITEMS) {
    seenIds.add(builtIn.id);
    merged.push(mergeShowcaseDoc(builtIn.id, overrides[builtIn.id], builtIn));
  }

  for (const [id, data] of Object.entries(overrides)) {
    if (seenIds.has(id)) continue;
    merged.push(mergeShowcaseDoc(id, data, undefined));
  }

  merged.sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.id.localeCompare(b.id);
  });

  showcaseCache = {
    items: merged,
    expiresAtMs: nowMs + SHOWCASE_CACHE_TTL_MS,
  };

  return merged;
}

export async function getDynamicShowcaseItems(options?: {
  includeNonLive?: boolean;
  bypassCache?: boolean;
}): Promise<ShowcaseItemRecord[]> {
  const all = await loadAllShowcaseItems(options?.bypassCache ?? false);
  if (options?.includeNonLive) {
    return all;
  }
  return all.filter((item) => item.status === "live");
}

export async function getDynamicShowcaseItemById(
  id: string,
  options?: { bypassCache?: boolean }
): Promise<ShowcaseItemRecord | null> {
  const all = await loadAllShowcaseItems(options?.bypassCache ?? false);
  return all.find((item) => item.id === id) ?? null;
}
