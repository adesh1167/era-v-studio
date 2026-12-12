import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  AdminTemplateUploadSlotSchema,
  AdminTemplateUploadUrlSchema,
  type AdminTemplateUploadSlot,
} from "@retro-studio/shared";
import { verifyAdminRequest, writeAdminAuditLog } from "@/lib/adminAuth";
import { getAdminDb } from "@/lib/firebase/admin";
import { createR2PresignedPutUrl, uploadBufferToR2 } from "@/lib/r2";
import {
  getDynamicTemplateById,
  invalidateTemplateCatalogCaches,
} from "@/lib/templateCatalog";

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function getExtensionForContentType(contentType: string): string {
  switch (contentType) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "video/mp4":
      return "mp4";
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
  return false;
}

function validateMediaSlotRules(
  slot: AdminTemplateUploadSlot,
  contentType: string,
  fileSize: number
): string | null {
  if (slot === "preview_video") {
    if (contentType !== "video/mp4") {
      return "Preview video must be video/mp4.";
    }
    if (fileSize <= 0 || fileSize > MAX_VIDEO_BYTES) {
      return "Preview video must be between 1 byte and 30 MB.";
    }
    return null;
  }

  if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
    return "Image upload must be JPEG, PNG, or WebP.";
  }
  if (fileSize <= 0 || fileSize > MAX_IMAGE_BYTES) {
    return "Template image must be between 1 byte and 15 MB.";
  }
  return null;
}

function buildTargetR2Key(
  templateId: string,
  slot: AdminTemplateUploadSlot,
  contentType: string
): string {
  const ext = getExtensionForContentType(contentType);
  if (slot === "preview") {
    return `templates/${templateId}/preview.${ext}`;
  }
  if (slot === "preview_video") {
    return `templates/${templateId}/preview.mp4`;
  }
  return `templates/${templateId}/staging-${slot}-${Date.now()}.${ext}`;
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
  const templateId = rawId.trim();
  if (!templateId) {
    return NextResponse.json(
      { error: "Template ID is required." },
      { status: 400 }
    );
  }

  const existingTemplate = await getDynamicTemplateById(templateId, {
    includeNonLive: true,
    bypassCache: true,
  });
  if (!existingTemplate) {
    return NextResponse.json({ error: "Template not found." }, { status: 404 });
  }

  const reqContentType = req.headers.get("content-type") ?? "";

  try {
    if (reqContentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const slotRaw = String(formData.get("slot") ?? "").trim();
      const fileEntry = formData.get("file");

      const slotParsed = AdminTemplateUploadSlotSchema.safeParse(slotRaw);
      if (!slotParsed.success) {
        return NextResponse.json(
          { error: "Invalid template upload slot." },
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
      const ruleError = validateMediaSlotRules(
        slot,
        fileEntry.type,
        fileEntry.size
      );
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

      const key = buildTargetR2Key(templateId, slot, fileEntry.type);
      const uploaded = await uploadBufferToR2({
        key,
        body: buffer,
        contentType: fileEntry.type,
        cacheControl:
          slot === "preview" || slot === "preview_video"
            ? "public, max-age=31536000, immutable"
            : "private, max-age=86400",
      });

      const hash8 = crypto
        .createHash("sha256")
        .update(buffer)
        .digest("hex")
        .slice(0, 8);
      const cacheBustedUrl = `${uploaded.publicUrl}?v=${hash8}`;

      if (slot === "preview" || slot === "preview_video") {
        const db = getAdminDb();
        const field =
          slot === "preview" ? "previewImageUrl" : "previewVideoUrl";
        await db
          .collection("templates")
          .doc(templateId)
          .set(
            {
              id: templateId,
              [field]: cacheBustedUrl,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );

        await invalidateTemplateCatalogCaches();
        await writeAdminAuditLog({
          admin: auth.admin,
          action: "template.upload_media",
          targetType: "template",
          targetId: templateId,
          reason: `Uploaded ${slot} media to R2`,
          before: null,
          after: { slot, key, url: cacheBustedUrl },
        });
      }

      return NextResponse.json({
        slot,
        key: uploaded.key,
        publicUrl: cacheBustedUrl,
      });
    }

    // JSON presigned PUT URL mode
    const body = (await req.json()) as unknown;
    const parsed = AdminTemplateUploadUrlSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid upload request." },
        { status: 400 }
      );
    }

    const { slot, contentType, fileSize } = parsed.data;
    const ruleError = validateMediaSlotRules(slot, contentType, fileSize);
    if (ruleError) {
      return NextResponse.json({ error: ruleError }, { status: 400 });
    }

    const key = buildTargetR2Key(templateId, slot, contentType);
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
    console.error(`[admin/templates/${templateId}/upload-url] Failed:`, error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to process template upload.",
      },
      { status: 500 }
    );
  }
}
