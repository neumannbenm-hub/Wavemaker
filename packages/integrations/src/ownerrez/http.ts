/**
 * OwnerRez HTTP client (API mode). GET only.
 *
 * The client exposes a single `get` method. The request function sends the
 * literal method "GET" and refuses anything else, so no code path can send
 * POST, PUT, PATCH or DELETE to OwnerRez (hard rule 1).
 */

export class OwnerRezWriteBlockedError extends Error {
  constructor(method: string) {
    super(`OwnerRez is read-only. Refused to send ${method}. Only GET is allowed.`);
    this.name = "OwnerRezWriteBlockedError";
  }
}

export function assertOwnerRezReadMethod(method: string): void {
  if (method.toUpperCase() !== "GET") throw new OwnerRezWriteBlockedError(method.toUpperCase());
}

export interface OwnerRezHttpOptions {
  baseUrl: string;
  /** Returns the Authorization header value. Decrypted in the worker only. */
  getAuthorization: () => Promise<string>;
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

export interface OwnerRezHttpClient {
  get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T>;
}

export function createOwnerRezHttpClient(opts: OwnerRezHttpOptions): OwnerRezHttpClient {
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    async get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
      const url = new URL(path.replace(/^\//, ""), opts.baseUrl.endsWith("/") ? opts.baseUrl : `${opts.baseUrl}/`);
      for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
      const init: RequestInit = {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: await opts.getAuthorization(),
          "User-Agent": opts.userAgent ?? "BookAndGatherOps/1.0",
        },
      };
      assertOwnerRezReadMethod(init.method ?? "");
      const res = await doFetch(url, init);
      if (!res.ok) throw new Error(`OwnerRez GET ${url.pathname} failed with status ${res.status}`);
      return (await res.json()) as T;
    },
  };
}
