import { NextRequest, NextResponse } from "next/server";
import { AdminShowcaseUpdateSchema } from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  SHOWCASE_COLLECTION,
  getDynamicShowcaseItemById,
  invalidateShowcaseCatalogCache,
  isBuiltInShowcaseId,
} from "@/lib/showcaseCatalog";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req, ["super_admin", "content_editor"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await context.params;
  const itemId = rawId.trim();
  if (!itemId) {
    return NextResponse.json(
      { error: "Showcase item ID is required." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const parsed = AdminShowcaseUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload." },
      { status: 400 }
    );
  }

  try {
    const existing = await getDynamicShowcaseItemById(itemId, {
      bypassCache: true,
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Showcase item not found." },
        { status: 404 }
      );
    }

    const { reason, ...patch } = parsed.data;
    const now = new Date().toISOString();

    const normalizedHandle =
      patch.creatorHandle !== undefined
        ? patch.creatorHandle.startsWith("@")
          ? patch.creatorHandle
          : `@${patch.creatorHandle}`
        : existing.creatorHandle;

    const nextDoc = {
      id: itemId,
      creatorHandle: normalizedHandle,
      title: patch.title ?? existing.title,
      formatBadge: patch.formatBadge ?? existing.formatBadge,
      durationOrCount: patch.durationOrCount ?? existing.durationOrCount,
      viewsLabel: patch.viewsLabel ?? existing.viewsLabel,
      imageSrc: patch.imageSrc !== undefined ? patch.imageSrc : existing.imageSrc,
      videoSrc: patch.videoSrc !== undefined ? patch.videoSrc : existing.videoSrc,
      alt: patch.alt ?? existing.alt,
      accentFrom: patch.accentFrom ?? existing.accentFrom,
      accentTo: patch.accentTo ?? existing.accentTo,
      slotTag: patch.slotTag ?? existing.slotTag,
      sortOrder: patch.sortOrder ?? existing.sortOrder,
      status: patch.status ?? existing.status,
      createdAt: existing.createdAt ?? now,
      updatedAt: now,
    };

    const db = getAdminDb();
    await db
      .collection(SHOWCASE_COLLECTION)
      .doc(itemId)
      .set(nextDoc, { merge: true });

    invalidateShowcaseCatalogCache();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "showcase.update",
      targetType: "showcase",
      targetId: itemId,
      reason,
      before: existing as unknown as Record<string, unknown>,
      after: nextDoc,
    });

    return NextResponse.json({
      item: { ...nextDoc, isBuiltIn: isBuiltInShowcaseId(itemId) },
    });
  } catch (error) {
    console.error(`[admin/showcase/${itemId}] PATCH failed:`, error);
    return NextResponse.json(
      { error: "Failed to update TikTok showcase item." },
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
  const itemId = rawId.trim();
  if (!itemId) {
    return NextResponse.json(
      { error: "Showcase item ID is required." },
      { status: 400 }
    );
  }

  try {
    const existing = await getDynamicShowcaseItemById(itemId, {
      bypassCache: true,
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Showcase item not found." },
        { status: 404 }
      );
    }

    const db = getAdminDb();
    const builtIn = isBuiltInShowcaseId(itemId);

    if (builtIn) {
      // Built-in showcase slots are archived so they do not reappear from defaults.
      const now = new Date().toISOString();
      await db
        .collection(SHOWCASE_COLLECTION)
        .doc(itemId)
        .set(
          {
            ...existing,
            status: "archived",
            updatedAt: now,
          },
          { merge: true }
        );
    } else {
      await db.collection(SHOWCASE_COLLECTION).doc(itemId).delete();
    }

    invalidateShowcaseCatalogCache();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: builtIn ? "showcase.archive" : "showcase.delete",
      targetType: "showcase",
      targetId: itemId,
      reason: builtIn
        ? "Archived built-in TikTok showcase slot"
        : "Deleted custom TikTok showcase item",
      before: existing as unknown as Record<string, unknown>,
      after: builtIn ? { status: "archived" } : null,
    });

    return NextResponse.json({
      id: itemId,
      archived: builtIn,
      deleted: !builtIn,
    });
  } catch (error) {
    console.error(`[admin/showcase/${itemId}] DELETE failed:`, error);
    return NextResponse.json(
      { error: "Failed to remove TikTok showcase item." },
      { status: 500 }
    );
  }
}
