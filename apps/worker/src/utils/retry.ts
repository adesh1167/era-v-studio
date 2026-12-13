export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  label?: string;
  shouldRetry?: (error: unknown) => boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs an async operation with exponential backoff and jitter.
 * Defaults to 2 retries (3 total attempts).
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const label = options.label ?? "operation";

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt + 1);
    } catch (error) {
      lastError = error;
      if (attempt >= maxRetries || (options.shouldRetry && !options.shouldRetry(error))) {
        break;
      }

      const jitter = Math.floor(Math.random() * 250);
      const delayMs = baseDelayMs * Math.pow(2, attempt) + jitter;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        `[retry] ${label} failed on attempt ${attempt + 1}/${maxRetries + 1}: ${message}. Retrying in ${delayMs}ms`
      );
      await sleep(delayMs);
    }
  }

  throw lastError;
}
