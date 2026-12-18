import { NextRequest, NextResponse } from "next/server";
import { AdminShowcaseCreateSchema } from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  SHOWCASE_COLLECTION,
  getDynamicShowcaseItemById,
  getDynamicShowcaseItems,
  invalidateShowcaseCatalogCache,
} from "@/lib/showcaseCatalog";

function slugifyHandle(handle: string): string {
  const cleaned = handle
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 6);
  return cleaned ? `tiktok-${cleaned}-${suffix}` : `tiktok-clip-${suffix}`;
}

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req, ["super_admin", "content_editor"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const items = await getDynamicShowcaseItems({
      includeNonLive: true,
      bypassCache: true,
    });
    return NextResponse.json({ items });
  } catch (error) {
    console.error("[admin/showcase] GET failed:", error);
    return NextResponse.json(
      { error: "Unable to load TikTok showcase items." },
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
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const parsed = AdminShowcaseCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid showcase payload." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const id = data.id || slugifyHandle(data.creatorHandle);

  try {
    const existing = await getDynamicShowcaseItemById(id, { bypassCache: true });
    if (existing) {
      return NextResponse.json(
        { error: `Showcase item "${id}" already exists.` },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();
    const record = {
      id,
      creatorHandle: data.creatorHandle.startsWith("@")
        ? data.creatorHandle
        : `@${data.creatorHandle}`,
      title: data.title,
      formatBadge: data.formatBadge,
      durationOrCount: data.durationOrCount,
      viewsLabel: data.viewsLabel,
      imageSrc: data.imageSrc ?? null,
      videoSrc: data.videoSrc ?? null,
      alt: data.alt || `${data.creatorHandle} — ${data.title}`,
      accentFrom: data.accentFrom,
      accentTo: data.accentTo,
      slotTag:
        data.slotTag ||
        id.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 32),
      sortOrder: data.sortOrder,
      status: data.status,
      createdAt: now,
      updatedAt: now,
    };

    const db = getAdminDb();
    await db.collection(SHOWCASE_COLLECTION).doc(id).set(record);
    invalidateShowcaseCatalogCache();

    await writeAdminAuditLog({
      admin: auth.admin,
      action: "showcase.create",
      targetType: "showcase",
      targetId: id,
      reason: data.reason,
      before: null,
      after: record,
    });

    return NextResponse.json({ item: { ...record, isBuiltIn: false } }, { status: 201 });
  } catch (error) {
    console.error("[admin/showcase] POST failed:", error);
    return NextResponse.json(
      { error: "Failed to create TikTok showcase item." },
      { status: 500 }
    );
  }
}
