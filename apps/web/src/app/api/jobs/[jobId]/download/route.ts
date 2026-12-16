import { NextRequest, NextResponse } from "next/server";
import { getTemplateById } from "@retro-studio/shared";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";
import {
  createR2PresignedGetUrl,
  extractR2KeyFromUrl,
  getR2ObjectBuffer,
  sanitizeDownloadFilename,
} from "@/lib/r2-downloads";
import { createZipBuffer } from "@/lib/zip";

type DownloadMode = "single" | "all" | "zip";

function slugifyTitle(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "tribute";
}

function resolveJobOutputKey(params: {
  url: string;
  uid: string;
  jobId: string;
  index: number;
  isVideo: boolean;
}): string {
  const expectedPrefix = `outputs/${params.uid}/${params.jobId}/`;
  const extracted = extractR2KeyFromUrl(params.url);
  if (extracted && extracted.startsWith(expectedPrefix)) {
    return extracted;
  }
  return params.isVideo
    ? `${expectedPrefix}final.mp4`
    : `${expectedPrefix}selfie-${params.index + 1}.png`;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req.headers.get("authorization"));
  } catch {
    return NextResponse.json(
      { error: "Your session expired. Please sign in again." },
      { status: 401 }
    );
  }

  if (!decoded) {
    return NextResponse.json(
      { error: "Please sign in to continue." },
      { status: 401 }
    );
  }

  try {
    const { jobId: rawJobId } = await context.params;
    const jobId = rawJobId?.trim();
    if (!jobId) {
      return NextResponse.json(
        { error: "Missing job identifier." },
        { status: 400 }
      );
    }

    let body: { mode?: unknown; index?: unknown } = {};
    try {
      body = (await req.json()) as { mode?: unknown; index?: unknown };
    } catch {
      body = {};
    }

    const rawMode = String(body.mode ?? "single").trim();
    const mode: DownloadMode =
      rawMode === "all" || rawMode === "zip" ? rawMode : "single";

    const snap = await getAdminDb().collection("jobs").doc(jobId).get();
    if (!snap.exists) {
      return NextResponse.json({ error: "We could not find this creation." }, { status: 404 });
    }

    const data = snap.data() ?? {};
    if (String(data.userId ?? "") !== decoded.uid) {
      return NextResponse.json(
        { error: "You cannot download this file." },
        { status: 403 }
      );
    }

    const outputUrls = Array.isArray(data.outputUrls)
      ? data.outputUrls.map((u) => String(u)).filter(Boolean)
      : [];

    if (data.status !== "completed" || outputUrls.length === 0) {
      return NextResponse.json(
        { error: "Your files are not ready yet." },
        { status: 409 }
      );
    }

    const outputType = String(data.outputType ?? "selfie_pack");
    const isVideo = outputType !== "selfie_pack";
    const templateId = String(data.templateId ?? "");
    const template = getTemplateById(templateId);
    const baseSlug = slugifyTitle(template?.name ?? templateId);
    const shortId = jobId.slice(0, 8).toLowerCase();

    const items = outputUrls.map((url, index) => {
      const key = resolveJobOutputKey({
        url,
        uid: decoded.uid,
        jobId,
        index,
        isVideo,
      });
      const lowerKey = key.toLowerCase();
      const imageMeta =
        lowerKey.endsWith(".jpg") || lowerKey.endsWith(".jpeg")
          ? { ext: "jpg", contentType: "image/jpeg" }
          : lowerKey.endsWith(".webp")
            ? { ext: "webp", contentType: "image/webp" }
            : { ext: "png", contentType: "image/png" };
      const filename = sanitizeDownloadFilename(
        isVideo
          ? `era-v-${baseSlug}-${shortId}.mp4`
          : `era-v-${baseSlug}-${shortId}-${index + 1}.${imageMeta.ext}`
      );
      const contentType = isVideo ? "video/mp4" : imageMeta.contentType;
      return { key, filename, contentType };
    });

    if (mode === "single") {
      const requestedIndex =
        typeof body.index === "number" && Number.isInteger(body.index)
          ? body.index
          : 0;
      const target = items[requestedIndex];
      if (!target) {
        return NextResponse.json(
          { error: "We could not find that file." },
          { status: 400 }
        );
      }

      const signedUrl = await createR2PresignedGetUrl({
        key: target.key,
        filename: target.filename,
        contentType: target.contentType,
      });

      return NextResponse.json({
        url: signedUrl,
        filename: target.filename,
      });
    }

    if (mode === "all") {
      const files = await Promise.all(
        items.map(async (item) => ({
          url: await createR2PresignedGetUrl({
            key: item.key,
            filename: item.filename,
            contentType: item.contentType,
          }),
          filename: item.filename,
        }))
      );

      return NextResponse.json({ files });
    }

    // mode === "zip"
    const buffers = await Promise.all(
      items.map(async (item) => ({
        name: item.filename,
        data: await getR2ObjectBuffer(item.key),
      }))
    );

    const zipBuffer = createZipBuffer(buffers);
    const zipFilename = sanitizeDownloadFilename(
      `era-v-${baseSlug}-${shortId}-pack.zip`
    );

    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${zipFilename}"`,
        "Content-Length": String(zipBuffer.byteLength),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[api/jobs/download] Failed:", error);
    const detail =
      process.env.NODE_ENV !== "production" && error instanceof Error
        ? error.message
        : "Unable to prepare download. Please try again.";
    return NextResponse.json({ error: detail }, { status: 500 });
  }
}
