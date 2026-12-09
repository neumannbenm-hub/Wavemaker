/**
 * Mews Connector API client.
 *
 * Mews uses HTTP POST for every call, reads included
 * (https://docs.mews.com/connector-api/guidelines/requests.md), so "read-only" here
 * means an allowlist of read operations. The only write operation, resources/update
 * (a room's housekeeping state), lives on a separate writer that the worker uses only
 * for a write a person approved, while the Owner's write switch is on (hard rule 8).
 */
import { HttpError, RateLimiter, withRetry } from "../http";

export const MEWS_HOSTS = { production: "https://api.mews.com", demo: "https://api.mews-demo.com" } as const;
export type MewsEnvironment = keyof typeof MEWS_HOSTS;

/** Everything this app may read from Mews. Anything else is refused before a request is made. */
export const MEWS_READ_OPERATIONS = [
  "configuration/get",
  "services/getAll",
  "resources/getAll",
  "resourceCategories/getAll",
  "resourceCategoryAssignments/getAll",
  "reservations/getAll/2023-06-06",
  "customers/getAll",
] as const;
export type MewsReadOperation = (typeof MEWS_READ_OPERATIONS)[number];
/** The one write, used only by the approved room-status writer. */
export const MEWS_WRITE_OPERATIONS = ["resources/update"] as const;
export type MewsWriteOperation = (typeof MEWS_WRITE_OPERATIONS)[number];

export interface MewsCredentials { clientToken: string; accessToken: string; environment: MewsEnvironment }

/**
 * The saved credential is JSON: {"clientToken": "...", "accessToken": "...", "environment": "production" | "demo"}.
 * Settings → Integrations builds it from three fields, so nobody types JSON by hand.
 */
export function parseMewsCredential(raw: string | null): MewsCredentials {
  if (!raw) throw new Error("No Mews tokens saved. Add them in Settings → Integrations → Mews.");
  let v: Partial<MewsCredentials>;
  try { v = JSON.parse(raw) as Partial<MewsCredentials>; } catch { throw new Error("The saved Mews tokens aren't in the expected form. Save them again in Settings → Integrations."); }
  if (!v.clientToken || !v.accessToken) throw new Error("Both the Mews client token and access token are needed.");
  return { clientToken: v.clientToken, accessToken: v.accessToken, environment: v.environment === "demo" ? "demo" : "production" };
}

export const MEWS_CLIENT_NAME = "Book and Gather Ops 1.0.0";

export interface MewsClient {
  read<T>(op: MewsReadOperation, body: Record<string, unknown>): Promise<T>;
  /** Pages through a getAll operation until Mews returns no cursor. */
  readAll<T>(op: MewsReadOperation, body: Record<string, unknown>, key: string): Promise<T[]>;
  rateLimitRemaining(): number;
}

interface Transport { post(op: string, body: Record<string, unknown>): Promise<unknown>; limiter: RateLimiter }

function transport(opts: { getCredentials: () => Promise<MewsCredentials>; fetchImpl?: typeof fetch; limiter?: RateLimiter }): Transport {
  const doFetch = opts.fetchImpl ?? fetch;
  // Mews allows 200 requests per access token per 30 seconds; stay under it.
  const limiter = opts.limiter ?? new RateLimiter(180, 30_000);
  return {
    limiter,
    async post(op, body) {
      const cred = await opts.getCredentials();
      return withRetry(async () => {
        await limiter.take();
        const res = await doFetch(`${MEWS_HOSTS[cred.environment]}/api/connector/v1/${op}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ClientToken: cred.clientToken, AccessToken: cred.accessToken, Client: MEWS_CLIENT_NAME, ...body }),
        });
        if (!res.ok) {
          const ra = Number(res.headers.get("retry-after"));
          let message = `Mews ${op} failed (${res.status})`;
          try { const j = (await res.json()) as { Message?: string }; if (j?.Message) message += `: ${j.Message}`; } catch { /* no body */ }
          throw new HttpError(res.status, message, Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined);
        }
        return res.json();
      }, { isRetryable: (e) => e instanceof HttpError ? e.status === 429 || e.status === 408 || e.status >= 500 : e instanceof TypeError });
    },
  };
}

export function createMewsClient(opts: { getCredentials: () => Promise<MewsCredentials>; fetchImpl?: typeof fetch; limiter?: RateLimiter }): MewsClient {
  const t = transport(opts);
  const allowed = new Set<string>(MEWS_READ_OPERATIONS);
  const read = async <T,>(op: MewsReadOperation, body: Record<string, unknown>): Promise<T> => {
    if (!allowed.has(op)) throw new Error(`Mews operation "${op}" is not on the read list.`);
    return (await t.post(op, body)) as T;
  };
  return {
    read,
    async readAll<T>(op: MewsReadOperation, body: Record<string, unknown>, key: string): Promise<T[]> {
      const out: T[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 500; page++) {
        const res: Record<string, unknown> & { Cursor?: string | null } = await read(op, { ...body, Limitation: { Count: 1000, ...(cursor ? { Cursor: cursor } : {}) } });
        const items = (res[key] as T[] | undefined) ?? [];
        out.push(...items);
        cursor = res.Cursor ?? null;
        if (!cursor || items.length === 0) break;
      }
      return out;
    },
    rateLimitRemaining: () => t.limiter.remaining(),
  };
}

/** Separate on purpose: only the approved-write path in the worker builds one of these. */
export function createMewsWriteClient(opts: { getCredentials: () => Promise<MewsCredentials>; fetchImpl?: typeof fetch; limiter?: RateLimiter }) {
  const t = transport(opts);
  return {
    async write(op: MewsWriteOperation, body: Record<string, unknown>) {
      if (!(MEWS_WRITE_OPERATIONS as readonly string[]).includes(op)) throw new Error(`Mews write "${op}" is not allowed.`);
      return t.post(op, body);
    },
  };
}
