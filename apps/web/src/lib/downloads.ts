"use client";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function triggerFileDownload(url: string, filename?: string): void {
  if (typeof document === "undefined") {
    return;
  }

  const link = document.createElement("a");
  link.href = url;
  link.rel = "noopener";
  if (filename) {
    link.download = filename;
  }
  link.style.display = "none";

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function parseFilenameFromDisposition(
  header: string | null,
  fallback: string
): string {
  if (!header) {
    return fallback;
  }
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = header.match(/filename="([^"]+)"/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

async function readErrorMessage(res: Response): Promise<string> {
  const data = (await res.json().catch(() => null)) as {
    error?: string;
  } | null;
  return data?.error || `Download failed (HTTP ${res.status}).`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  try {
    triggerFileDownload(blobUrl, filename);
  } finally {
    setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
    }, 10_000);
  }
}

export async function downloadSingleJobAsset(params: {
  jobId: string;
  index?: number;
  token: string;
}): Promise<void> {
  const index = params.index ?? 0;
  const res = await fetch(`/api/jobs/${encodeURIComponent(params.jobId)}/download`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      mode: "single",
      index,
      delivery: "stream",
    }),
  });

  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }

  const blob = await res.blob();
  const fallbackName = `era-v-${params.jobId.slice(0, 8).toLowerCase()}-${index + 1}`;
  const filename = parseFilenameFromDisposition(
    res.headers.get("Content-Disposition"),
    fallbackName
  );
  triggerBlobDownload(blob, filename);
}

export async function downloadAllJobImages(params: {
  jobId: string;
  token: string;
  onProgress?: (current: number, total: number) => void;
}): Promise<void> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(params.jobId)}/download`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({ mode: "all", delivery: "stream" }),
  });

  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }

  const payload = (await res.json()) as {
    files: Array<{ index: number; filename: string }>;
  };

  const total = payload.files.length;
  for (let i = 0; i < total; i++) {
    const file = payload.files[i];
    params.onProgress?.(i + 1, total);
    await downloadSingleJobAsset({
      jobId: params.jobId,
      index: file.index,
      token: params.token,
    });
    if (i < total - 1) {
      await sleep(300);
    }
  }
}

export async function downloadJobZip(params: {
  jobId: string;
  token: string;
}): Promise<void> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(params.jobId)}/download`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({ mode: "zip" }),
  });

  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }

  const blob = await res.blob();
  const fallbackName = `era-v-pack-${params.jobId.slice(0, 8).toLowerCase()}.zip`;
  const filename = parseFilenameFromDisposition(
    res.headers.get("Content-Disposition"),
    fallbackName
  );

  triggerBlobDownload(blob, filename);
}
