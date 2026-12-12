import {
  RETRO_TEMPLATES,
  TEMPLATE_ANNOTATIONS,
  TemplateAnnotationsManifestSchema,
  mergeDynamicTemplates,
  type AdminTemplateSummary,
  type RetroTemplate,
  type TemplateAnnotationsManifest,
} from "@retro-studio/shared";
import { getAdminDb } from "@/lib/firebase/admin";
import { uploadBufferToR2 } from "@/lib/r2";
import { getR2ObjectBuffer } from "@/lib/r2-downloads";
import { getWorkerConfig } from "@/lib/workerDispatch";

const CATALOG_CACHE_TTL_MS = 60_000;
const MANIFEST_R2_KEY = "templates/manifest.json";

interface CatalogCacheEntry {
  manifest: TemplateAnnotationsManifest;
  overrides: Record<string, Partial<RetroTemplate> & { id: string }>;
  expiresAtMs: number;
}

let catalogCache: CatalogCacheEntry | null = null;

function isR2NotFoundOrUnconfigured(error: unknown): boolean {
  if (
    error instanceof Error &&
    error.message.includes("Cloudflare R2 is not configured")
  ) {
    return true;
  }
  const err = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    err?.$metadata?.httpStatusCode === 404 ||
    err?.name === "NotFound" ||
    err?.name === "NoSuchKey" ||
    err?.Code === "NotFound" ||
    err?.Code === "NoSuchKey"
  );
}

export async function readR2Manifest(): Promise<TemplateAnnotationsManifest> {
  try {
    const buffer = await getR2ObjectBuffer(MANIFEST_R2_KEY);
    const json: unknown = JSON.parse(buffer.toString("utf8"));
    const parsed = TemplateAnnotationsManifestSchema.safeParse(json);
    if (parsed.success) {
      return parsed.data;
    }
    console.warn(
      "[templateCatalog] R2 templates/manifest.json failed schema validation; using bundled manifest."
    );
  } catch (error) {
    if (!isR2NotFoundOrUnconfigured(error)) {
      console.warn(
        "[templateCatalog] Failed to read R2 templates/manifest.json; using bundled manifest:",
        error instanceof Error ? error.message : String(error)
      );
    }
  }
  return TEMPLATE_ANNOTATIONS;
}

export async function writeR2Manifest(
  manifest: TemplateAnnotationsManifest
): Promise<TemplateAnnotationsManifest> {
  const nextManifest = TemplateAnnotationsManifestSchema.parse({
    ...manifest,
    version: 1,
    generatedAt: new Date().toISOString(),
  });

  await uploadBufferToR2({
    key: MANIFEST_R2_KEY,
    body: Buffer.from(`${JSON.stringify(nextManifest, null, 2)}\n`, "utf8"),
    contentType: "application/json",
    cacheControl: "public, max-age=60",
  });

  return nextManifest;
}

export async function readFirestoreTemplateOverrides(): Promise<
  Record<string, Partial<RetroTemplate> & { id: string }>
> {
  try {
    const db = getAdminDb();
    const snap = await db.collection("templates").get();
    const overrides: Record<string, Partial<RetroTemplate> & { id: string }> =
      {};
    for (const doc of snap.docs) {
      overrides[doc.id] = {
        ...(doc.data() as Partial<RetroTemplate>),
        id: doc.id,
      };
    }
    return overrides;
  } catch (error) {
    console.warn(
      "[templateCatalog] Unable to read Firestore templates overrides:",
      error instanceof Error ? error.message : String(error)
    );
    return {};
  }
}

async function loadCatalogState(bypassCache = false): Promise<CatalogCacheEntry> {
  const nowMs = Date.now();
  if (!bypassCache && catalogCache && nowMs < catalogCache.expiresAtMs) {
    return catalogCache;
  }

  const [manifest, overrides] = await Promise.all([
    readR2Manifest(),
    readFirestoreTemplateOverrides(),
  ]);

  catalogCache = {
    manifest,
    overrides,
    expiresAtMs: nowMs + CATALOG_CACHE_TTL_MS,
  };
  return catalogCache;
}

export async function invalidateTemplateCatalogCaches(): Promise<void> {
  catalogCache = null;

  const workerCfg = getWorkerConfig();
  if (!workerCfg) {
    return;
  }

  try {
    await fetch(`${workerCfg.workerUrl}/admin/cache/invalidate`, {
      method: "POST",
      headers: {
        "X-Worker-Secret": workerCfg.workerSecret,
      },
      signal: AbortSignal.timeout(3_000),
    });
  } catch {
    // Non-blocking: Worker TTL expires naturally within R2_MANIFEST_CACHE_TTL_MS
  }
}

export async function getDynamicTemplates(opts?: {
  includeNonLive?: boolean;
  bypassCache?: boolean;
}): Promise<RetroTemplate[]> {
  const state = await loadCatalogState(Boolean(opts?.bypassCache));
  return mergeDynamicTemplates(RETRO_TEMPLATES, state.overrides, state.manifest, {
    includeNonLive: opts?.includeNonLive,
  });
}

export async function getDynamicTemplateById(
  templateId: string,
  opts?: { includeNonLive?: boolean; bypassCache?: boolean }
): Promise<RetroTemplate | undefined> {
  const templates = await getDynamicTemplates(opts);
  return templates.find((tpl) => tpl.id === templateId);
}

export async function buildAdminTemplateSummaries(opts?: {
  bypassCache?: boolean;
}): Promise<{
  templates: AdminTemplateSummary[];
  manifest: TemplateAnnotationsManifest;
}> {
  const state = await loadCatalogState(Boolean(opts?.bypassCache));
  const builtInIds = new Set(RETRO_TEMPLATES.map((t) => t.id));
  const merged = mergeDynamicTemplates(
    RETRO_TEMPLATES,
    state.overrides,
    state.manifest,
    { includeNonLive: true }
  );

  const templates: AdminTemplateSummary[] = merged.map((tpl) => {
    const entry = tpl.annotations ?? state.manifest.templates[tpl.id];
    const base = entry?.base;
    const dest = entry?.destination;
    const hasComplianceFlag = (flags?: {
      hasVisibleLogoOrText: boolean;
      hasWatermark: boolean;
      hasVisibleWeapon: boolean;
    }) =>
      Boolean(
        flags?.hasVisibleLogoOrText ||
          flags?.hasWatermark ||
          flags?.hasVisibleWeapon
      );

    return {
      ...tpl,
      hasOverride: Boolean(state.overrides[tpl.id]),
      isBuiltIn: builtInIds.has(tpl.id),
      hasBaseAnnotation: Boolean(base),
      hasDestinationAnnotation: Boolean(dest),
      isBaseLocked: Boolean(base?.locked),
      hasComplianceWarning:
        hasComplianceFlag(base?.complianceFlags) ||
        hasComplianceFlag(dest?.complianceFlags),
    };
  });

  return {
    templates,
    manifest: state.manifest,
  };
}
