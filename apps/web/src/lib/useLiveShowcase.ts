"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_SHOWCASE_ITEMS,
  type ShowcaseItemRecord,
} from "@retro-studio/shared";

export function useLiveShowcase(): {
  items: ShowcaseItemRecord[];
} {
  const [items, setItems] = useState<ShowcaseItemRecord[]>(
    () => DEFAULT_SHOWCASE_ITEMS
  );

  useEffect(() => {
    let cancelled = false;
    async function fetchLive() {
      try {
        const res = await fetch("/api/showcase");
        if (!res.ok) return;
        const data = (await res.json()) as { items?: ShowcaseItemRecord[] };
        if (!cancelled && Array.isArray(data.items)) {
          setItems(data.items);
        }
      } catch {
        // Keep bundled fallback showcase items on network errors
      }
    }
    void fetchLive();
    return () => {
      cancelled = true;
    };
  }, []);

  return { items };
}
