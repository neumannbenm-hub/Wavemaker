/**
 * Shared helpers for every integration: retries with exponential backoff and
 * jitter, and a per-connection rate limiter.
 */

export class HttpError extends Error {
  constructor(public status: number, message: string, public retryAfterMs?: number) {
    super(message);
    this.name = "HttpError";
  }
}

export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Return true if this error is worth retrying. */
  isRetryable?: (err: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  onRetry?: (attempt: number, err: unknown, delayMs: number) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function isRetryableHttp(err: unknown): boolean {
  if (err instanceof HttpError) return err.status === 429 || err.status >= 500;
  // Network failures (fetch TypeError) are retryable.
  return err instanceof TypeError;
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const retries = opts.retries ?? 4;
  const base = opts.baseDelayMs ?? 500;
  const max = opts.maxDelayMs ?? 30_000;
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;
  const retryable = opts.isRetryable ?? isRetryableHttp;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= retries || !retryable(err)) throw err;
      const backoff = Math.min(max, base * 2 ** attempt);
      const jittered = Math.round(backoff / 2 + random() * (backoff / 2));
      const delay = err instanceof HttpError && err.retryAfterMs ? Math.max(err.retryAfterMs, jittered) : jittered;
      opts.onRetry?.(attempt + 1, err, delay);
      await sleep(delay);
    }
  }
}

/**
 * Allows at most `maxRequests` per `perMs` window (sliding). Each connection
 * gets its own limiter, set to stay under the vendor's published limits.
 */
export class RateLimiter {
  private stamps: number[] = [];
  constructor(
    private maxRequests: number,
    private perMs: number,
    private now: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = defaultSleep,
  ) {}

  async take(): Promise<void> {
    for (;;) {
      const t = this.now();
      this.stamps = this.stamps.filter((s) => t - s < this.perMs);
      if (this.stamps.length < this.maxRequests) {
        this.stamps.push(t);
        return;
      }
      const wait = this.perMs - (t - this.stamps[0]!) + 1;
      await this.sleep(wait);
    }
  }

  /** Requests left in the current window (shown on the health panel). */
  remaining(): number {
    const t = this.now();
    return this.maxRequests - this.stamps.filter((s) => t - s < this.perMs).length;
  }
}

export function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const secs = Number(header);
  return Number.isFinite(secs) ? secs * 1000 : undefined;
}
