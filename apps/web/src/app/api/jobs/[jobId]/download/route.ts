import { NextRequest, NextResponse } from "next/server";
import { getTemplateById } from "@retro-studio/shared";
import { getAdminDb, verifyBearerToken } from "@/lib/firebase/admin";
import { getR2PublicUrl } from "@/lib/r2";
import {
  createR2PresignedGetUrl,
  extractR2KeyFromUrl,
  getR2ObjectBuffer,
  sanitizeDownloadFilename,
} from "@/lib/r2-downloads";
import { createZipBuffer } from "@/lib/zip";

type DownloadMode = "single" | "all" | "zip";

class MissingAssetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingAssetError";
  }
}

function isR2NotFoundError(error: unknown): boolean {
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

async function fetchJobOutputBuffer(item: {
  url: string;
  key: string;
}): Promise<Buffer> {
  const candidateUrls: string[] = [];
  const trimmedUrl = item.url.trim();
  if (/^https?:\/\//i.test(trimmedUrl)) {
    candidateUrls.push(trimmedUrl);
  }
  const publicUrl = getR2PublicUrl(item.key);
  if (/^https?:\/\//i.test(publicUrl) && !candidateUrls.includes(publicUrl)) {
    candidateUrls.push(publicUrl);
  }

  let sawNotFound = false;
  for (const candidateUrl of candidateUrls) {
    try {
      const res = await fetch(candidateUrl, {
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) {
        return Buffer.from(await res.arrayBuffer());
      }
      if (res.status === 404) {
        sawNotFound = true;
      }
    } catch (fetchErr) {
      console.warn(
        `[api/jobs/download] Public fetch failed for ${item.key}, trying fallback:`,
        fetchErr instanceof Error ? fetchErr.message : fetchErr
      );
    }
  }

  try {
    return await getR2ObjectBuffer(item.key);
  } catch (s3Err) {
    if (sawNotFound || isR2NotFoundError(s3Err)) {
      throw new MissingAssetError(
        "One or more files have expired or are no longer available."
      );
    }
    throw s3Err;
  }
}

async function resolveDownloadUrl(item: {
  url: string;
  key: string;
  filename: string;
  contentType: string;
}): Promise<string> {
  try {
    return await createR2PresignedGetUrl({
      key: item.key,
      filename: item.filename,
      contentType: item.contentType,
    });
  } catch (signErr) {
    if (/^https?:\/\//i.test(item.url.trim())) {
      console.warn(
        `[api/jobs/download] Presign failed for ${item.key}; falling back to public URL:`,
        signErr instanceof Error ? signErr.message : signErr
      );
      return item.url.trim();
    }
    throw signErr;
  }
}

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

    let body: { mode?: unknown; index?: unknown; delivery?: unknown } = {};
    try {
      body = (await req.json()) as {
        mode?: unknown;
        index?: unknown;
        delivery?: unknown;
      };
    } catch {
      body = {};
    }

    const rawMode = String(body.mode ?? "single").trim();
    const mode: DownloadMode =
      rawMode === "all" || rawMode === "zip" ? rawMode : "single";
    const delivery = String(body.delivery ?? "url").trim();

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
      return { url, key, filename, contentType };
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

      if (delivery === "stream") {
        const buffer = await fetchJobOutputBuffer(target);
        return new NextResponse(new Uint8Array(buffer), {
          status: 200,
          headers: {
            "Content-Type": target.contentType,
            "Content-Disposition": `attachment; filename="${target.filename}"`,
            "Content-Length": String(buffer.byteLength),
            "Cache-Control": "private, no-store",
          },
        });
      }

      const signedUrl = await resolveDownloadUrl(target);

      return NextResponse.json({
        url: signedUrl,
        filename: target.filename,
      });
    }

    if (mode === "all") {
      if (delivery === "stream") {
        return NextResponse.json({
          files: items.map((item, index) => ({
            index,
            filename: item.filename,
          })),
        });
      }

      const files = await Promise.all(
        items.map(async (item) => ({
          url: await resolveDownloadUrl(item),
          filename: item.filename,
        }))
      );

      return NextResponse.json({ files });
    }

    // mode === "zip"
    const buffers = await Promise.all(
      items.map(async (item) => ({
        name: item.filename,
        data: await fetchJobOutputBuffer(item),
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
    if (error instanceof MissingAssetError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("[api/jobs/download] Failed:", error);
    const detail =
      process.env.NODE_ENV !== "production" && error instanceof Error
        ? error.message
        : "Unable to prepare download. Please try again.";
    return NextResponse.json({ error: detail }, { status: 500 });
  }
}
