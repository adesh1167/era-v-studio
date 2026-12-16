import {
  RETRO_TEMPLATES,
  TEMPLATE_ANNOTATIONS,
  TemplateAnnotationsManifestSchema,
  getTemplateTargetAspectRatio,
  inferAspectRatioFromDimensions,
  mergeDynamicTemplates,
  type OutputType,
  type RetroTemplate,
  type TargetAspectRatio,
  type TemplateAnnotationsManifest,
  type TemplateAssetAnnotation,
} from "@retro-studio/shared";
import { workerConfig } from "../config";
import { getAdminDb } from "./firebase";
import { resizeBufferToMax1Mp } from "./imagePrep";
import { downloadR2ObjectToBuffer, isR2Configured } from "./r2";

interface CacheBox<T> {
  value: T;
  expiresAtMs: number;
}

let manifestCache: CacheBox<TemplateAnnotationsManifest> | null = null;
let overridesCache: CacheBox<
  Record<string, Partial<RetroTemplate> & { id: string }>
> | null = null;
const masterBufferCache = new Map<string, CacheBox<Buffer>>();

export function invalidateManifestCache(): void {
  manifestCache = null;
  overridesCache = null;
  masterBufferCache.clear();
}

async function fetchManifestFromR2(): Promise<TemplateAnnotationsManifest | null> {
  if (workerConfig.r2.publicUrl) {
    try {
      const response = await fetch(
        `${workerConfig.r2.publicUrl}/templates/manifest.json`,
        {
          method: "GET",
          signal: AbortSignal.timeout(4_000),
          cache: "no-store",
        }
      );
      if (response.ok) {
        const json: unknown = await response.json();
        const parsed = TemplateAnnotationsManifestSchema.safeParse(json);
        if (parsed.success) {
          return parsed.data;
        }
      }
    } catch {
      // Fall through to direct S3 GetObject fallback
    }
  }

  if (isR2Configured()) {
    try {
      const buf = await downloadR2ObjectToBuffer("templates/manifest.json");
      const json: unknown = JSON.parse(buf.toString("utf8"));
      const parsed = TemplateAnnotationsManifestSchema.safeParse(json);
      if (parsed.success) {
        return parsed.data;
      }
    } catch {
      // Fall back to bundled manifest
    }
  }

  return null;
}

export async function getLiveManifest(): Promise<TemplateAnnotationsManifest> {
  const nowMs = Date.now();
  if (manifestCache && nowMs < manifestCache.expiresAtMs) {
    return manifestCache.value;
  }

  const remote = await fetchManifestFromR2();
  const value = remote ?? TEMPLATE_ANNOTATIONS;
  manifestCache = {
    value,
    expiresAtMs: nowMs + workerConfig.r2ManifestCacheTtlMs,
  };
  return value;
}

async function getLiveTemplateOverrides(): Promise<
  Record<string, Partial<RetroTemplate> & { id: string }>
> {
  const nowMs = Date.now();
  if (overridesCache && nowMs < overridesCache.expiresAtMs) {
    return overridesCache.value;
  }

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

    overridesCache = {
      value: overrides,
      expiresAtMs: nowMs + workerConfig.r2ManifestCacheTtlMs,
    };
    return overrides;
  } catch (error) {
    console.warn(
      "[manifestCache] Unable to load Firestore template overrides; using fallback:",
      error instanceof Error ? error.message : String(error)
    );
    return overridesCache?.value ?? {};
  }
}

export interface LiveTemplateContext {
  template: RetroTemplate;
  baseAnnotation?: TemplateAssetAnnotation;
  baseMasterBuffer?: Buffer;
  destinationAnnotation?: TemplateAssetAnnotation;
  targetAspectRatio: TargetAspectRatio;
}

async function getCachedTemplateMasterBuffer(
  templateId: string,
  baseAnnotation?: TemplateAssetAnnotation
): Promise<Buffer | undefined> {
  if (workerConfig.aiMockMode || !baseAnnotation?.r2Url) {
    return undefined;
  }

  const cacheKey = `${templateId}:${baseAnnotation.sha256 || baseAnnotation.r2Url}`;
  const nowMs = Date.now();
  const hit = masterBufferCache.get(cacheKey);
  if (hit && nowMs < hit.expiresAtMs) {
    return hit.value;
  }

  let rawBuffer: Buffer | null = null;
  try {
    const response = await fetch(baseAnnotation.r2Url, {
      method: "GET",
      signal: AbortSignal.timeout(6_000),
    });
    if (response.ok) {
      rawBuffer = Buffer.from(await response.arrayBuffer());
    }
  } catch {
    // Fall back to direct R2 object read below
  }

  if (!rawBuffer && isR2Configured()) {
    try {
      rawBuffer = await downloadR2ObjectToBuffer(
        `templates/${templateId}/base.webp`
      );
    } catch {
      rawBuffer = null;
    }
  }

  if (!rawBuffer) {
    return undefined;
  }

  try {
    const normalized =
      rawBuffer.length > 750_000
        ? (await resizeBufferToMax1Mp(rawBuffer)).buffer
        : rawBuffer;

    if (masterBufferCache.size >= 24) {
      const oldestKey = masterBufferCache.keys().next().value;
      if (oldestKey) {
        masterBufferCache.delete(oldestKey);
      }
    }

    masterBufferCache.set(cacheKey, {
      value: normalized,
      expiresAtMs: nowMs + workerConfig.r2ManifestCacheTtlMs,
    });
    return normalized;
  } catch {
    return undefined;
  }
}

export async function getLiveTemplateContext(
  templateId: string,
  outputType: OutputType
): Promise<LiveTemplateContext> {
  const [manifest, overrides] = await Promise.all([
    getLiveManifest(),
    getLiveTemplateOverrides(),
  ]);

  const templates = mergeDynamicTemplates(
    RETRO_TEMPLATES,
    overrides,
    manifest,
    { includeNonLive: true }
  );

  const template =
    templates.find((item) => item.id === templateId) ?? templates[0];
  const entry = manifest.templates[template.id] ?? template.annotations;
  const baseAnnotation = entry?.base;
  const destinationAnnotation = entry?.destination;
  const baseMasterBuffer = await getCachedTemplateMasterBuffer(
    template.id,
    baseAnnotation
  );

  const inferredBaseAspect =
    baseAnnotation?.width && baseAnnotation?.height
      ? inferAspectRatioFromDimensions(
          baseAnnotation.width,
          baseAnnotation.height
        )
      : baseAnnotation?.aspectRatio && baseAnnotation.aspectRatio !== "auto"
        ? baseAnnotation.aspectRatio
        : undefined;

  const targetAspectRatio: TargetAspectRatio =
    inferredBaseAspect ??
    (template.defaultAspectRatio && template.defaultAspectRatio !== "auto"
      ? template.defaultAspectRatio
      : undefined) ??
    getTemplateTargetAspectRatio(template.id, outputType);

  return {
    template,
    baseAnnotation,
    baseMasterBuffer,
    destinationAnnotation,
    targetAspectRatio,
  };
}
