/**
 * Mews API mode: the hotel, its rooms (with room types), bookings and the
 * booking system's own room status, mapped to the shape every booking system uses.
 * Field names follow the Mews Connector API docs (docs.mews.com/connector-api).
 */
import type { HotelRoomStatusWriter, PmsListing, PmsReservation, ReservationSource } from "../pms";
import type { AdapterCapabilities, HealthResult } from "../types";
import { createMewsClient, createMewsWriteClient, type MewsClient, type MewsCredentials } from "./client";

interface MewsEnterprise { Id: string; Name: string; TimeZoneIdentifier: string }
interface MewsResource { Id: string; Name: string; IsActive: boolean; State: string; Data?: { Discriminator?: string; Value?: { FloorNumber?: string } } | null }
interface MewsService { Id: string; IsActive: boolean; Data?: { Discriminator?: string } | null }
interface MewsCategory { Id: string; IsActive: boolean; Type?: string; Names?: Record<string, string> | null }
interface MewsCategoryAssignment { ResourceId: string; CategoryId?: string; ResourceCategoryId?: string; IsActive: boolean }
interface MewsReservation {
  Id: string; Number?: string; State: string; AccountId?: string | null; AccountType?: string | null; UpdatedUtc: string;
  AssignedResourceId?: string | null; ScheduledStartUtc: string; ScheduledEndUtc: string; PersonCounts?: { Count?: number }[] | null;
}
interface MewsCustomer { Id: string; FirstName?: string | null; LastName?: string | null }

/** Mews reservation state → our booking status. */
export function mewsStatus(state: string): PmsReservation["status"] {
  if (state === "Canceled") return "canceled";
  if (state === "Confirmed" || state === "Started" || state === "Processed") return "booked";
  return "tentative"; // Optional, Inquired, Requested…: held but not firm
}

/** Our room status → Mews resource state. */
export const MEWS_STATE_FOR: Record<string, string> = {
  dirty: "Dirty", in_progress: "Dirty", clean: "Clean", inspected: "Inspected", out_of_order: "OutOfOrder", out_of_service: "OutOfService",
};

/** "YYYY-MM-DD" and "HH:MM" of a UTC instant in the hotel's own time zone. */
export function localParts(iso: string, tz: string): { date: string; time: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function mapMewsReservation(r: MewsReservation, enterprise: MewsEnterprise, guests: Map<string, string>): PmsReservation {
  const start = localParts(r.ScheduledStartUtc, enterprise.TimeZoneIdentifier);
  const end = localParts(r.ScheduledEndUtc, enterprise.TimeZoneIdentifier);
  const count = (r.PersonCounts ?? []).reduce((n, c) => n + (c.Count ?? 0), 0);
  return {
    externalId: r.Id,
    propertyExternalId: enterprise.Id,
    roomExternalId: r.AssignedResourceId ?? null,
    checkIn: start.date, checkOut: end.date, checkInTime: start.time, checkOutTime: end.time,
    status: mewsStatus(r.State),
    guestName: (r.AccountId && guests.get(r.AccountId)) || null,
    guestCount: count > 0 ? count : null,
    updatedAt: r.UpdatedUtc,
  };
}

/** Mews room-category types that are guest rooms housekeeping cleans (not parking, meeting rooms, cots…). */
const GUEST_ROOM_TYPES = new Set(["Room", "Suite", "Apartment", "Villa", "Dorm", "Cabin", "Bed"]);

const DAY = 86_400_000;
const MAX_WINDOW = 89 * DAY; // Mews time filters allow at most 3 months

/** Splits [from, to) into windows Mews accepts. */
export function windows(fromMs: number, toMs: number): { StartUtc: string; EndUtc: string }[] {
  const out: { StartUtc: string; EndUtc: string }[] = [];
  for (let s = fromMs; s < toMs; s += MAX_WINDOW) out.push({ StartUtc: new Date(s).toISOString(), EndUtc: new Date(Math.min(toMs, s + MAX_WINDOW)).toISOString() });
  return out;
}

export function createMewsApiAdapter(opts: {
  getCredentials: () => Promise<MewsCredentials>;
  fetchImpl?: typeof fetch;
  client?: MewsClient;
  now?: () => Date;
  horizonDays?: number;
}): ReservationSource & { rateLimitRemaining(): number } {
  const client = opts.client ?? createMewsClient({ getCredentials: opts.getCredentials, fetchImpl: opts.fetchImpl });
  const now = opts.now ?? (() => new Date());
  let enterprise: MewsEnterprise | null = null;
  const getEnterprise = async () => {
    if (!enterprise) enterprise = (await client.read<{ Enterprise: MewsEnterprise }>("configuration/get", {})).Enterprise;
    return enterprise;
  };
  const getRooms = () => client.readAll<MewsResource>("resources/getAll", { Extent: { Resources: true, Inactive: false } }, "Resources")
    .then((list) => list.filter((r) => r.IsActive && (r.Data?.Discriminator ?? "Space") === "Space"));

  async function roomTypes(): Promise<Map<string, { name: string; guestRoom: boolean }>> {
    const services = (await client.readAll<MewsService>("services/getAll", {}, "Services")).filter((s) => s.IsActive && s.Data?.Discriminator === "Bookable");
    if (!services.length) return new Map();
    const cats = await client.readAll<MewsCategory>("resourceCategories/getAll", { ServiceIds: services.map((s) => s.Id) }, "ResourceCategories");
    const active = cats.filter((c) => c.IsActive);
    if (!active.length) return new Map();
    const names = new Map(active.map((c) => [c.Id, { name: c.Names?.["en-US"] ?? Object.values(c.Names ?? {})[0] ?? "", guestRoom: GUEST_ROOM_TYPES.has(c.Type ?? "") }]));
    const assigns = await client.readAll<MewsCategoryAssignment>("resourceCategoryAssignments/getAll", { ResourceCategoryIds: active.map((c) => c.Id).slice(0, 1000) }, "ResourceCategoryAssignments");
    const out = new Map<string, { name: string; guestRoom: boolean }>();
    for (const a of assigns) {
      const cat = a.CategoryId ?? a.ResourceCategoryId;
      if (a.IsActive && cat && names.get(cat)) out.set(a.ResourceId, names.get(cat)!);
    }
    return out;
  }

  async function guestNames(ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 1000) {
      const list = await client.readAll<MewsCustomer>("customers/getAll", { CustomerIds: ids.slice(i, i + 1000), Extent: { Customers: true, Documents: false, Addresses: false } }, "Customers");
      for (const c of list) out.set(c.Id, [c.FirstName, c.LastName].filter(Boolean).join(" ").trim());
    }
    return out;
  }

  return {
    async listProperties(): Promise<PmsListing[]> {
      const [e, rooms, types] = await Promise.all([getEnterprise(), getRooms(), roomTypes().catch(() => new Map<string, { name: string; guestRoom: boolean }>())]);
      return [{ externalId: e.Id, name: e.Name, active: true, rooms: rooms.map((r) => {
        const t = types.get(r.Id);
        return { externalId: r.Id, name: r.Name, roomType: t?.name || undefined, floor: r.Data?.Value?.FloorNumber || undefined, kind: t ? (t.guestRoom ? "room" as const : "other" as const) : undefined };
      }) }];
    },
    async listReservationsChangedSince(sinceIso: string): Promise<PmsReservation[]> {
      const e = await getEnterprise();
      const t = now().getTime();
      const since = Math.max(Date.parse(sinceIso) || t - 30 * DAY, t - 365 * DAY);
      const found = new Map<string, MewsReservation>();
      const add = (list: MewsReservation[]) => { for (const r of list) found.set(r.Id, r); };
      // What changed since the last sync…
      for (const w of windows(since - 60_000, t + 60_000)) {
        add(await client.readAll<MewsReservation>("reservations/getAll/2023-06-06", { EnterpriseIds: [e.Id], UpdatedUtc: w }, "Reservations"));
      }
      // …and on a first or long-gap sync, every stay in the planning horizon, however long ago it was booked.
      if (t - since > 2 * DAY) {
        for (const w of windows(t - DAY, t + (opts.horizonDays ?? 60) * DAY)) {
          add(await client.readAll<MewsReservation>("reservations/getAll/2023-06-06", { EnterpriseIds: [e.Id], CollidingUtc: w }, "Reservations"));
        }
      }
      const list = [...found.values()];
      const ids = [...new Set(list.filter((r) => r.AccountId && (r.AccountType ?? "Customer") === "Customer").map((r) => r.AccountId!))];
      const guests = ids.length ? await guestNames(ids).catch(() => new Map<string, string>()) : new Map<string, string>();
      return list.map((r) => mapMewsReservation(r, e, guests));
    },
    async listRoomStatuses() {
      return (await getRooms()).map((r) => ({ roomExternalId: r.Id, status: r.State }));
    },
    async healthCheck(): Promise<HealthResult> {
      try {
        const e = await getEnterprise();
        return { status: "healthy", message: `Connected to ${e.Name} in Mews`, checkedAt: new Date().toISOString() };
      } catch (err) {
        return { status: "failing", message: err instanceof Error ? err.message : "Mews check failed", checkedAt: new Date().toISOString() };
      }
    },
    capabilities(): AdapterCapabilities {
      return { mode: "api", reads: ["listProperties", "listReservationsChangedSince", "listRoomStatuses"], writes: [] };
    },
    rateLimitRemaining: () => client.rateLimitRemaining(),
  };
}

/** Approved room-status write-back (hard rule 8: the worker checks the switch and the approval first). */
export function createMewsRoomStatusWriter(opts: { getCredentials: () => Promise<MewsCredentials>; fetchImpl?: typeof fetch }): HotelRoomStatusWriter {
  const w = createMewsWriteClient(opts);
  return {
    async writeRoomStatus(roomExternalId, status) {
      const state = MEWS_STATE_FOR[status];
      if (!state) throw new Error(`No Mews room state for "${status}".`);
      await w.write("resources/update", { ResourceUpdates: [{ ResourceId: roomExternalId, State: { Value: state } }] });
      return { ok: true, reference: `mews-${roomExternalId}-${state}-${Date.now()}`, stub: false };
    },
  };
}
