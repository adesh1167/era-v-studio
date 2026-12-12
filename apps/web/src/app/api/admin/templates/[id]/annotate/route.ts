import { NextRequest, NextResponse } from "next/server";
import {
  AdminTemplateAnnotateRequestSchema,
  TemplateAssetAnnotationSchema,
  type TemplateAssetAnnotation,
} from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import {
  getDynamicTemplateById,
  invalidateTemplateCatalogCaches,
  readR2Manifest,
  writeR2Manifest,
} from "@/lib/templateCatalog";
import { getWorkerConfig } from "@/lib/workerDispatch";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req, ["super_admin", "content_editor"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await context.params;
  const templateId = rawId.trim();
  if (!templateId) {
    return NextResponse.json(
      { error: "Template ID is required." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = AdminTemplateAnnotateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message || "Invalid annotation request.",
      },
      { status: 400 }
    );
  }

  const { role, sourceR2Key, force, defaultAspectRatio, reason } = parsed.data;

  const template = await getDynamicTemplateById(templateId, {
    includeNonLive: true,
    bypassCache: true,
  });
  if (!template) {
    return NextResponse.json({ error: "Template not found." }, { status: 404 });
  }

  const workerCfg = getWorkerConfig();
  if (!workerCfg) {
    return NextResponse.json(
      { error: "Media worker is not configured (WORKER_URL / WORKER_SHARED_SECRET)." },
      { status: 503 }
    );
  }

  try {
    const manifest = await readR2Manifest();
    const existingEntry = manifest.templates[templateId] ?? {};
    const existingRole = existingEntry[role];

    if (existingRole?.locked && !force) {
      return NextResponse.json(
        {
          error: `Annotation for ${templateId}/${role} is locked. Unlock it or enable Force overwrite.`,
        },
        { status: 409 }
      );
    }

    const resolvedSourceKey =
      sourceR2Key || `templates/${templateId}/${role}.webp`;

    const workerRes = await fetch(
      `${workerCfg.workerUrl}/admin/annotate-template`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Worker-Secret": workerCfg.workerSecret,
        },
        body: JSON.stringify({
          templateId,
          role,
          sourceR2Key: resolvedSourceKey,
          ...(defaultAspectRatio || template.defaultAspectRatio
            ? {
                defaultAspectRatio:
                  defaultAspectRatio ?? template.defaultAspectRatio,
              }
            : {}),
        }),
        signal: AbortSignal.timeout(60_000),
      }
    );

    const workerJson = (await workerRes.json().catch(() => ({}))) as {
      error?: string;
      annotation?: unknown;
      r2Url?: string;
    };

    if (!workerRes.ok) {
      return NextResponse.json(
        {
          error:
            workerJson.error ||
            `Worker annotation failed (${workerRes.status}).`,
        },
        { status: 502 }
      );
    }

    const annotationParsed = TemplateAssetAnnotationSchema.safeParse(
      workerJson.annotation
    );
    if (!annotationParsed.success) {
      return NextResponse.json(
        { error: "Worker returned an invalid annotation schema." },
        { status: 502 }
      );
    }

    const { locked: _omitLocked, ...annotationRest } = annotationParsed.data;
    void _omitLocked;
    const nextAnnotation: TemplateAssetAnnotation = annotationRest;

    const nextManifest = await writeR2Manifest({
      ...manifest,
      templates: {
        ...manifest.templates,
        [templateId]: {
          ...existingEntry,
          [role]: nextAnnotation,
        },
      },
    });

    await invalidateTemplateCatalogCaches();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "template.annotate",
      targetType: "template",
      targetId: templateId,
      reason: reason?.trim() || `Ran Gemini Vision annotation for ${role}`,
      before: existingRole
        ? { role, sha256: existingRole.sha256, mode: existingRole.mode }
        : null,
      after: {
        role,
        sha256: nextAnnotation.sha256,
        mode: nextAnnotation.mode,
        aspectRatio: nextAnnotation.aspectRatio,
        r2Url: nextAnnotation.r2Url ?? null,
      },
    });

    return NextResponse.json({
      annotation: nextAnnotation,
      r2ManifestGeneratedAt: nextManifest.generatedAt,
      complianceFlags: nextAnnotation.complianceFlags,
    });
  } catch (error) {
    console.error(`[admin/templates/${templateId}/annotate] Failed:`, error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to annotate template.",
      },
      { status: 500 }
    );
  }
}
