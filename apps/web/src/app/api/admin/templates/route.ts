import { NextRequest, NextResponse } from "next/server";
import { AdminTemplateCreateSchema } from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  buildAdminTemplateSummaries,
  getDynamicTemplateById,
  invalidateTemplateCatalogCaches,
} from "@/lib/templateCatalog";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin", "content_editor"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { templates, manifest } = await buildAdminTemplateSummaries({
      bypassCache: true,
    });
    return NextResponse.json({
      templates,
      r2ManifestGeneratedAt: manifest.generatedAt,
    });
  } catch (error) {
    console.error("[admin/templates] Failed to list templates:", error);
    return NextResponse.json(
      { error: "Unable to load template catalog." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin", "content_editor"]);
  if (!auth.ok) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = AdminTemplateCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid template payload." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  try {
    const existing = await getDynamicTemplateById(data.id, {
      includeNonLive: true,
      bypassCache: true,
    });
    if (existing) {
      return NextResponse.json(
        { error: `Template "${data.id}" already exists.` },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const docData = {
      id: data.id,
      worldId: data.worldId,
      name: data.name,
      tagline: data.tagline,
      description: data.description,
      category: data.category,
      badge: data.badge,
      eraTag: data.eraTag,
      formatTag: data.formatTag,
      recommendedOutput: data.recommendedOutput,
      assetSlotId: data.assetSlotId ?? data.id,
      gradientFrom: data.gradientFrom,
      gradientTo: data.gradientTo,
      accentHex: data.accentHex,
      imagePrompt: data.imagePrompt,
      videoMotionPrompt: data.videoMotionPrompt,
      negativePrompt: data.negativePrompt,
      ...(data.defaultAspectRatio
        ? { defaultAspectRatio: data.defaultAspectRatio }
        : {}),
      ...(typeof data.supportsCouplesMode === "boolean"
        ? { supportsCouplesMode: data.supportsCouplesMode }
        : {}),
      ...(data.placementSupport
        ? { placementSupport: data.placementSupport }
        : {}),
      ...(data.defaultPlacementAction
        ? { defaultPlacementAction: data.defaultPlacementAction }
        : {}),
      status: data.status,
      sortOrder: data.sortOrder ?? 100,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const db = getAdminDb();
    await db.collection("templates").doc(data.id).set(docData);
    await invalidateTemplateCatalogCaches();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "template.create",
      targetType: "template",
      targetId: data.id,
      reason: data.reason,
      before: null,
      after: {
        id: data.id,
        name: data.name,
        worldId: data.worldId,
        status: data.status,
      },
    });

    return NextResponse.json({ template: docData }, { status: 201 });
  } catch (error) {
    console.error("[admin/templates] Failed to create template:", error);
    return NextResponse.json(
      { error: "Unable to create template." },
      { status: 500 }
    );
  }
}
