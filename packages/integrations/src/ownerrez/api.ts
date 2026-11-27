/**
 * OwnerRez API mode (GET only, hard rule 1).
 *
 * Endpoint and field names follow OwnerRez API v2 as documented when this was
 * written (properties, bookings with since_utc). They are checked against the
 * live API in Phase 2, when Ben connects OwnerRez; only the mapping below would
 * change. Stays under OwnerRez's published limits (about 300 requests per
 * 5 minutes) with a rate limiter.
 */
import { HttpError, RateLimiter, withRetry } from "../http";
import type { PmsListing, PmsReservation } from "../pms";
import type { AdapterCapabilities, HealthResult } from "../types";
import type { OwnerRezAdapter } from "./adapter";
import { createOwnerRezHttpClient, type OwnerRezHttpClient } from "./http";

interface OrProperty { id: number | string; name: string; active?: boolean }
interface OrBooking {
  id: number | string;
  property_id: number | string;
  arrival: string;
  departure: string;
  check_in?: string | null;
  check_out?: string | null;
  status?: string;
  is_block?: boolean;
  adults?: number;
  children?: number;
  guest?: { first_name?: string; last_name?: string } | null;
  updated_utc?: string;
}
interface Page<T> { items: T[]; next_page_url?: string | null }

export function mapOwnerRezBooking(b: OrBooking): PmsReservation {
  const status: PmsReservation["status"] = b.is_block
    ? "blocked"
    : /cancel/i.test(b.status ?? "") ? "canceled" : /tentative|hold|inquiry/i.test(b.status ?? "") ? "tentative" : "booked";
  const guest = b.guest ? [b.guest.first_name, b.guest.last_name].filter(Boolean).join(" ").trim() : "";
  const count = (b.adults ?? 0) + (b.children ?? 0);
  return {
    externalId: String(b.id),
    propertyExternalId: String(b.property_id),
    checkIn: b.arrival.slice(0, 10),
    checkOut: b.departure.slice(0, 10),
    checkInTime: b.check_in ? b.check_in.slice(0, 5) : null,
    checkOutTime: b.check_out ? b.check_out.slice(0, 5) : null,
    status,
    guestName: guest || null,
    guestCount: count > 0 ? count : null,
    updatedAt: b.updated_utc ?? new Date().toISOString(),
  };
}

export function createOwnerRezApiAdapter(opts: {
  getAuthorization: () => Promise<string>;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  limiter?: RateLimiter;
  client?: OwnerRezHttpClient;
}): OwnerRezAdapter & { rateLimitRemaining(): number } {
  const limiter = opts.limiter ?? new RateLimiter(250, 5 * 60 * 1000);
  const client =
    opts.client ??
    createOwnerRezHttpClient({ baseUrl: opts.baseUrl ?? "https://api.ownerrez.com/v2/", getAuthorization: opts.getAuthorization, fetchImpl: opts.fetchImpl });

  const get = <T,>(path: string, query?: Record<string, string | number | undefined>) =>
    withRetry(async () => {
      await limiter.take();
      try {
        return await client.get<T>(path, query);
      } catch (e) {
        const m = e instanceof Error ? e.message.match(/status (\d{3})/) : null;
        throw m ? new HttpError(Number(m[1]), (e as Error).message) : e;
      }
    });

  async function all<T>(path: string, query: Record<string, string | number | undefined>): Promise<T[]> {
    const out: T[] = [];
    let offset = 0;
    for (let i = 0; i < 100; i++) {
      const page = await get<Page<T>>(path, { ...query, limit: 100, offset });
      out.push(...page.items);
      if (!page.next_page_url || page.items.length === 0) break;
      offset += page.items.length;
    }
    return out;
  }

  return {
    async listProperties(): Promise<PmsListing[]> {
      const items = await all<OrProperty>("properties", {});
      return items.map((p) => ({ externalId: String(p.id), name: p.name, active: p.active !== false }));
    },
    async listReservationsChangedSince(sinceIso: string): Promise<PmsReservation[]> {
      const items = await all<OrBooking>("bookings", { since_utc: sinceIso, include_guest: "true" });
      return items.map(mapOwnerRezBooking);
    },
    async healthCheck(): Promise<HealthResult> {
      try {
        await get("properties", { limit: 1 });
        return { status: "healthy", checkedAt: new Date().toISOString() };
      } catch (e) {
        const status = e instanceof HttpError && (e.status === 401 || e.status === 403) ? "needs_login" : "failing";
        return { status, message: e instanceof Error ? e.message : "error", checkedAt: new Date().toISOString() };
      }
    },
    capabilities(): AdapterCapabilities {
      return { mode: "api", reads: ["listProperties", "listReservationsChangedSince"], writes: [] };
    },
    rateLimitRemaining: () => limiter.remaining(),
  };
}
