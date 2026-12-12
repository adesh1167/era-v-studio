"use client";

import { useEffect, useState } from "react";
import {
  getTemplatesWithAnnotations,
  type RetroTemplate,
} from "@retro-studio/shared";

export function useLiveTemplates(): {
  templates: RetroTemplate[];
  getById: (id: string) => RetroTemplate | undefined;
} {
  const [templates, setTemplates] = useState<RetroTemplate[]>(() =>
    getTemplatesWithAnnotations()
  );

  useEffect(() => {
    let cancelled = false;
    async function fetchLive() {
      try {
        const res = await fetch("/api/templates");
        if (!res.ok) return;
        const data = (await res.json()) as { templates?: RetroTemplate[] };
        if (!cancelled && Array.isArray(data.templates) && data.templates.length > 0) {
          setTemplates(data.templates);
        }
      } catch {
        // Keep bundled fallback templates on network errors
      }
    }
    void fetchLive();
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    templates,
    getById: (id: string) => templates.find((tpl) => tpl.id === id),
  };
}
