/**
 * Cloudbeds API client (read-only).
 *
 * Follows developers.cloudbeds.com (API v1.3, property or organization API key in the
 * `x-api-key` header). Every request is a GET to an endpoint on the read list below;
 * anything else is refused before a request is made. Nothing is ever written to Cloudbeds
 * from here (outside writes need their own switch and an approval, hard rule 8).
 */
import { HttpError, RateLimiter, withRetry } from "../http";

export const CLOUDBEDS_BASE_URL = "https://api.cloudbeds.com/api/v1.3";

/** Everything this app may read from Cloudbeds. */
export const CLOUDBEDS_READ_ENDPOINTS = ["getHotels", "getRooms", "getRoomTypes", "getReservations", "getHousekeepingStatus"] as const;
export type CloudbedsReadEndpoint = (typeof CLOUDBEDS_READ_ENDPOINTS)[number];

/** The API key permissions to tick in Cloudbeds when creating the key. */
export const CLOUDBEDS_SCOPES = ["read:hotel", "read:room", "read:reservation", "read:housekeeping"] as const;

/** The saved credential is the API key itself (it starts with "cbat_"). */
export function parseCloudbedsCredential(raw: string | null): string {
  const key = (raw ?? "").trim();
  if (!key) throw new Error("No Cloudbeds API key saved. Add it in Settings → Integrations → Cloudbeds.");
  if (/\s/.test(key)) throw new Error("The saved Cloudbeds API key has spaces in it. Save it again in Settings → Integrations.");
  return key;
}

interface Envelope { success?: boolean; message?: string; data?: unknown; count?: number; total?: number }

export interface CloudbedsClient {
  read<T>(endpoint: CloudbedsReadEndpoint, params?: Record<string, string | number | boolean | undefined>): Promise<Envelope & { data: T }>;
  /** Pages through a list endpoint until every result is read. */
  readAll<T>(endpoint: CloudbedsReadEndpoint, params?: Record<string, string | number | boolean | undefined>, pageSize?: number): Promise<T[]>;
  rateLimitRemaining(): number;
}

export function createCloudbedsClient(opts: { getApiKey: () => Promise<string>; fetchImpl?: typeof fetch; limiter?: RateLimiter }): CloudbedsClient {
  const doFetch = opts.fetchImpl ?? fetch;
  // Stay well under Cloudbeds' per-key limits; a 429 waits and retries.
  const limiter = opts.limiter ?? new RateLimiter(4, 1000);
  const allowed = new Set<string>(CLOUDBEDS_READ_ENDPOINTS);

  async function read<T>(endpoint: CloudbedsReadEndpoint, params: Record<string, string | number | boolean | undefined> = {}) {
    if (!allowed.has(endpoint)) throw new Error(`Cloudbeds endpoint "${endpoint}" is not on the read list.`);
    const key = await opts.getApiKey();
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
    const url = `${CLOUDBEDS_BASE_URL}/${endpoint}${qs.size ? `?${qs}` : ""}`;
    return withRetry(async () => {
      await limiter.take();
      const res = await doFetch(url, { method: "GET", headers: { "x-api-key": key, accept: "application/json" } });
      let body: Envelope | null = null;
      try { body = (await res.json()) as Envelope; } catch { /* no body */ }
      if (!res.ok) {
        const ra = Number(res.headers.get("retry-after"));
        const why = body?.message ?? (body as { error_description?: string } | null)?.error_description ?? "";
        throw new HttpError(res.status, `Cloudbeds ${endpoint} failed (${res.status})${why ? `: ${why}` : ""}`, Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined);
      }
      // Cloudbeds can answer 200 with success: false and a message.
      if (!body || body.success === false) throw new Error(`Cloudbeds ${endpoint}: ${body?.message ?? "no answer"}`);
      return body as Envelope & { data: T };
    }, { isRetryable: (e) => e instanceof HttpError ? e.status === 429 || e.status === 408 || e.status >= 500 : e instanceof TypeError });
  }

  return {
    read,
    async readAll<T>(endpoint: CloudbedsReadEndpoint, params: Record<string, string | number | boolean | undefined> = {}, pageSize = 100): Promise<T[]> {
      const out: T[] = [];
      for (let page = 1; page <= 500; page++) {
        const res = await read<T[]>(endpoint, { ...params, pageNumber: page, pageSize });
        const items = Array.isArray(res.data) ? res.data : [];
        out.push(...items);
        if (items.length < pageSize || (typeof res.total === "number" && out.length >= res.total)) break;
      }
      return out;
    },
    rateLimitRemaining: () => limiter.remaining(),
  };
}
