const DEFAULT_WORKER_DISPATCH_TIMEOUT_MS = 20_000;
const WORKER_DISPATCH_RETRY_DELAY_MS = 600;

export function getWorkerConfig(): {
  workerUrl: string;
  workerSecret: string;
} | null {
  const workerUrl = process.env.WORKER_URL?.trim().replace(/\/+$/, "");
  const workerSecret = process.env.WORKER_SHARED_SECRET?.trim();
  if (!workerUrl || !workerSecret) {
    return null;
  }
  return { workerUrl, workerSecret };
}

export function getWorkerDispatchTimeoutMs(): number {
  const parsed = Number.parseInt(
    process.env.WORKER_DISPATCH_TIMEOUT_MS ?? "",
    10
  );
  if (!Number.isFinite(parsed)) {
    return DEFAULT_WORKER_DISPATCH_TIMEOUT_MS;
  }
  return Math.min(60_000, Math.max(3_000, parsed));
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

function isTransientDispatchError(error: unknown, status?: number): boolean {
  if (typeof status === "number") {
    return status === 502 || status === 503 || status === 504;
  }
  return !isTimeoutError(error);
}

export function extractDispatchDiagnostics(error: unknown): {
  name: string;
  message: string;
  causeCode?: string;
} {
  if (!(error instanceof Error)) {
    return { name: "UnknownError", message: String(error) };
  }
  const cause = (error as { cause?: unknown }).cause;
  const causeCode =
    cause &&
    typeof cause === "object" &&
    "code" in cause &&
    typeof (cause as { code?: unknown }).code === "string"
      ? (cause as { code: string }).code
      : undefined;

  return {
    name: error.name,
    message: error.message,
    ...(causeCode ? { causeCode } : {}),
  };
}

export async function dispatchJobToWorker(
  workerUrl: string,
  workerSecret: string,
  jobId: string
): Promise<void> {
  const timeoutMs = getWorkerDispatchTimeoutMs();

  for (let attempt = 0; attempt < 2; attempt++) {
    let response: Response;
    try {
      response = await fetch(`${workerUrl}/process-job`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Worker-Secret": workerSecret,
        },
        body: JSON.stringify({ jobId }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (networkError) {
      if (attempt === 0 && isTransientDispatchError(networkError)) {
        await new Promise((resolve) =>
          setTimeout(resolve, WORKER_DISPATCH_RETRY_DELAY_MS)
        );
        continue;
      }
      throw networkError;
    }

    if (response.ok) {
      return;
    }

    const detail = await response.text().catch(() => "");
    const statusErr = new Error(
      `Worker returned ${response.status}: ${detail.slice(0, 200)}`
    );
    if (attempt === 0 && isTransientDispatchError(statusErr, response.status)) {
      await new Promise((resolve) =>
        setTimeout(resolve, WORKER_DISPATCH_RETRY_DELAY_MS)
      );
      continue;
    }
    throw statusErr;
  }
}
