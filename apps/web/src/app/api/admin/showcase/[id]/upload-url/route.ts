import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  AdminShowcaseUploadSlotSchema,
  AdminShowcaseUploadUrlSchema,
  type AdminShowcaseUploadSlot,
} from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import { createR2PresignedPutUrl, uploadBufferToR2 } from "@/lib/r2";
import {
  SHOWCASE_COLLECTION,
  getDynamicShowcaseItemById,
  invalidateShowcaseCatalogCache,
} from "@/lib/showcaseCatalog";

const MAX_POSTER_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const ALLOWED_POSTER_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ALLOWED_VIDEO_MIMES = new Set(["video/mp4", "video/webm"]);

function getExtensionForContentType(contentType: string): string {
  switch (contentType) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    default:
      return "jpg";
  }
}

function isValidMediaMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 12) return false;
  if (mimeType === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (mimeType === "image/webp") {
    return (
      buf.toString("ascii", 0, 4) === "RIFF" &&
      buf.toString("ascii", 8, 12) === "WEBP"
    );
  }
  if (mimeType === "video/mp4") {
    return buf.toString("ascii", 4, 8) === "ftyp";
  }
  if (mimeType === "video/webm") {
    return (
      buf[0] === 0x1a &&
      buf[1] === 0x45 &&
      buf[2] === 0xdf &&
      buf[3] === 0xa3
    );
  }
  return false;
}

function validateSlotRules(
  slot: AdminShowcaseUploadSlot,
  contentType: string,
  fileSize: number
): string | null {
  if (slot === "video") {
    if (!ALLOWED_VIDEO_MIMES.has(contentType)) {
      return "Showcase video must be MP4 (video/mp4) or WebM (video/webm).";
    }
    if (fileSize <= 0 || fileSize > MAX_VIDEO_BYTES) {
      return "Showcase video must be between 1 byte and 50 MB.";
    }
    return null;
  }

  if (!ALLOWED_POSTER_MIMES.has(contentType)) {
    return "Poster image must be JPEG, PNG, or WebP.";
  }
  if (fileSize <= 0 || fileSize > MAX_POSTER_BYTES) {
    return "Poster image must be between 1 byte and 15 MB.";
  }
  return null;
}

function buildTargetR2Key(
  itemId: string,
  slot: AdminShowcaseUploadSlot,
  contentType: string
): string {
  const ext = getExtensionForContentType(contentType);
  return `showcase/${itemId}/${slot}.${ext}`;
}

export async function POST(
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

  const existingItem = await getDynamicShowcaseItemById(itemId, {
    bypassCache: true,
  });
  if (!existingItem) {
    return NextResponse.json(
      { error: "Showcase item not found." },
      { status: 404 }
    );
  }

  const reqContentType = req.headers.get("content-type") ?? "";

  try {
    if (reqContentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const slotRaw = String(formData.get("slot") ?? "").trim();
      const fileEntry = formData.get("file");

      const slotParsed = AdminShowcaseUploadSlotSchema.safeParse(slotRaw);
      if (!slotParsed.success) {
        return NextResponse.json(
          { error: "Invalid showcase upload slot (expected 'video' or 'poster')." },
          { status: 400 }
        );
      }
      if (!(fileEntry instanceof File)) {
        return NextResponse.json(
          { error: "Uploaded file is required." },
          { status: 400 }
        );
      }

      const slot = slotParsed.data;
      const ruleError = validateSlotRules(slot, fileEntry.type, fileEntry.size);
      if (ruleError) {
        return NextResponse.json({ error: ruleError }, { status: 400 });
      }

      const buffer = Buffer.from(await fileEntry.arrayBuffer());
      if (!isValidMediaMagicBytes(buffer, fileEntry.type)) {
        return NextResponse.json(
          { error: "Uploaded file bytes do not match its declared MIME type." },
          { status: 400 }
        );
      }

      const key = buildTargetR2Key(itemId, slot, fileEntry.type);
      const uploaded = await uploadBufferToR2({
        key,
        body: buffer,
        contentType: fileEntry.type,
        cacheControl: "public, max-age=31536000, immutable",
      });

      const hash8 = crypto
        .createHash("sha256")
        .update(buffer)
        .digest("hex")
        .slice(0, 8);
      const cacheBustedUrl = `${uploaded.publicUrl}?v=${hash8}`;

      const field = slot === "video" ? "videoSrc" : "imageSrc";
      const now = new Date().toISOString();
      const db = getAdminDb();

      await db
        .collection(SHOWCASE_COLLECTION)
        .doc(itemId)
        .set(
          {
            id: itemId,
            creatorHandle: existingItem.creatorHandle,
            title: existingItem.title,
            formatBadge: existingItem.formatBadge,
            durationOrCount: existingItem.durationOrCount,
            viewsLabel: existingItem.viewsLabel,
            imageSrc:
              field === "imageSrc" ? cacheBustedUrl : existingItem.imageSrc,
            videoSrc:
              field === "videoSrc" ? cacheBustedUrl : existingItem.videoSrc,
            alt: existingItem.alt,
            accentFrom: existingItem.accentFrom,
            accentTo: existingItem.accentTo,
            slotTag: existingItem.slotTag,
            sortOrder: existingItem.sortOrder,
            status: existingItem.status,
            createdAt: existingItem.createdAt ?? now,
            updatedAt: now,
          },
          { merge: true }
        );

      invalidateShowcaseCatalogCache();

      await writeAdminAuditLog({
        admin: auth.admin,
        action: "showcase.upload_media",
        targetType: "showcase",
        targetId: itemId,
        reason: `Uploaded TikTok showcase ${slot} to R2`,
        before: {
          [field]: field === "videoSrc" ? existingItem.videoSrc : existingItem.imageSrc,
        },
        after: { slot, key, url: cacheBustedUrl },
      });

      return NextResponse.json({
        slot,
        key: uploaded.key,
        publicUrl: cacheBustedUrl,
      });
    }

    // JSON presigned PUT URL mode
    const body = (await req.json()) as unknown;
    const parsed = AdminShowcaseUploadUrlSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid upload request." },
        { status: 400 }
      );
    }

    const { slot, contentType, fileSize } = parsed.data;
    const ruleError = validateSlotRules(slot, contentType, fileSize);
    if (ruleError) {
      return NextResponse.json({ error: ruleError }, { status: 400 });
    }

    const key = buildTargetR2Key(itemId, slot, contentType);
    const presigned = await createR2PresignedPutUrl({
      key,
      contentType,
      expiresInSeconds: 300,
    });

    return NextResponse.json({
      slot,
      ...presigned,
    });
  } catch (error) {
    console.error(`[admin/showcase/${itemId}/upload-url] Failed:`, error);
    const errName = error instanceof Error ? error.name : "";
    const errMsg = error instanceof Error ? error.message.trim() : "";
    const isTimeout =
      errName === "TimeoutError" ||
      /timeout|timed out|ECONNRESET|ETIMEDOUT/i.test(errMsg);

    if (isTimeout) {
      return NextResponse.json(
        {
          error:
            "Connection to Cloudflare R2 S3 endpoint (*.r2.cloudflarestorage.com) timed out. Your current network/ISP may be blocking R2 S3 — try Cloudflare WARP / VPN locally, or upload from the deployed app.",
        },
        { status: 504 }
      );
    }

    return NextResponse.json(
      {
        error: errMsg || "Failed to upload TikTok showcase media to R2.",
      },
      { status: 500 }
    );
  }
}
