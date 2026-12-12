import { NextRequest, NextResponse } from "next/server";
import {
  AdminTemplateUpdateSchema,
  type AdminTemplateDetailResponse,
} from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  buildAdminTemplateSummaries,
  invalidateTemplateCatalogCaches,
  readR2Manifest,
  writeR2Manifest,
} from "@/lib/templateCatalog";

async function findAdminTemplateDetail(
  templateId: string
): Promise<AdminTemplateDetailResponse | null> {
  const { templates, manifest } = await buildAdminTemplateSummaries({
    bypassCache: true,
  });
  const summary = templates.find((item) => item.id === templateId);
  if (!summary) {
    return null;
  }

  return {
    template: summary,
    annotations: summary.annotations ?? manifest.templates[templateId] ?? {},
    r2ManifestGeneratedAt: manifest.generatedAt,
  };
}

export async function GET(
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

  try {
    const detail = await findAdminTemplateDetail(templateId);
    if (!detail) {
      return NextResponse.json(
        { error: "Template not found." },
        { status: 404 }
      );
    }
    return NextResponse.json(detail);
  } catch (error) {
    console.error(`[admin/templates/${templateId}] GET failed:`, error);
    return NextResponse.json(
      { error: "Unable to load template details." },
      { status: 500 }
    );
  }
}

export async function PUT(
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

  const parsed = AdminTemplateUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid template update." },
      { status: 400 }
    );
  }

  try {
    const existingDetail = await findAdminTemplateDetail(templateId);
    if (!existingDetail) {
      return NextResponse.json(
        { error: "Template not found." },
        { status: 404 }
      );
    }

    const { annotations, reason, ...metadataFields } = parsed.data;
    const nowIso = new Date().toISOString();
    const db = getAdminDb();

    const cleanUpdates: Record<string, unknown> = {
      id: templateId,
      updatedAt: nowIso,
    };
    for (const [key, val] of Object.entries(metadataFields)) {
      if (val !== undefined) {
        cleanUpdates[key] = val;
      }
    }

    await db
      .collection("templates")
      .doc(templateId)
      .set(cleanUpdates, { merge: true });

    if (annotations !== undefined) {
      const currentManifest = await readR2Manifest();
      const nextManifest = {
        ...currentManifest,
        templates: {
          ...currentManifest.templates,
          [templateId]: annotations,
        },
      };
      await writeR2Manifest(nextManifest);
    }

    await invalidateTemplateCatalogCaches();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "template.update",
      targetType: "template",
      targetId: templateId,
      reason,
      before: {
        status: existingDetail.template.status,
        name: existingDetail.template.name,
        hasAnnotations: Boolean(existingDetail.annotations.base),
      },
      after: {
        ...cleanUpdates,
        updatedAnnotations: annotations !== undefined,
      },
    });

    const updatedDetail = await findAdminTemplateDetail(templateId);
    return NextResponse.json(updatedDetail);
  } catch (error) {
    console.error(`[admin/templates/${templateId}] PUT failed:`, error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to save template updates.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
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

  let reason = "Archived template via CMS";
  try {
    const body = (await req.json()) as { reason?: unknown };
    if (typeof body?.reason === "string" && body.reason.trim().length >= 3) {
      reason = body.reason.trim().slice(0, 300);
    }
  } catch {
    // Optional JSON body
  }

  try {
    const existingDetail = await findAdminTemplateDetail(templateId);
    if (!existingDetail) {
      return NextResponse.json(
        { error: "Template not found." },
        { status: 404 }
      );
    }

    const db = getAdminDb();
    await db
      .collection("templates")
      .doc(templateId)
      .set(
        {
          id: templateId,
          status: "archived",
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

    await invalidateTemplateCatalogCaches();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "template.archive",
      targetType: "template",
      targetId: templateId,
      reason,
      before: { status: existingDetail.template.status },
      after: { status: "archived" },
    });

    return NextResponse.json({ id: templateId, status: "archived" });
  } catch (error) {
    console.error(`[admin/templates/${templateId}] DELETE failed:`, error);
    return NextResponse.json(
      { error: "Unable to archive template." },
      { status: 500 }
    );
  }
}
