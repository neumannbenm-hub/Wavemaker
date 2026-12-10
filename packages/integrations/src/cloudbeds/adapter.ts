/**
 * Cloudbeds API mode: each property the key can see, its rooms (with room types),
 * bookings (one record per booked room) and Cloudbeds' own clean/dirty condition,
 * mapped to the shape every booking system uses. Read-only.
 * Field names follow developers.cloudbeds.com (API v1.3).
 *
 * Room ids are stored as "<propertyID>:<roomID>" so rooms from different properties
 * under one organization key can never be confused.
 */
import type { PmsListing, PmsReservation, ReservationSource } from "../pms";
import type { AdapterCapabilities, HealthResult } from "../types";
import { createCloudbedsClient, type CloudbedsClient } from "./client";

interface CbHotel { propertyID: string; propertyName: string; propertyTimezone?: string }
interface CbRoom { roomID: string; roomName: string; roomTypeName?: string; isVirtual?: boolean; archivedAt?: string | null }
interface CbRoomsForProperty { propertyID: string; rooms?: CbRoom[] }
interface CbReservationRoom {
  roomTypeName?: string; roomTypeIsVirtual?: boolean; subReservationID?: string; reservationRoomID?: string;
  guestName?: string; adults?: string | number; children?: string | number;
  roomID?: string | null; roomName?: string | null; roomCheckIn?: string; roomCheckOut?: string;
  roomStatus?: "cancelled" | "in_house" | "checked_out" | "not_checked_in" | string;
}
export interface CbReservation {
  propertyID: string; reservationID: string; dateModified?: string | null; status: string;
  guestName?: string | null; startDate: string; endDate: string; adults?: string | number; children?: string | number;
  rooms?: CbReservationRoom[];
}
interface CbHousekeeping { roomID: string; roomCondition?: string; roomBlocked?: boolean }

export const roomKey = (propertyID: string, roomID: string) => `${propertyID}:${roomID}`;

/** Cloudbeds reservation status → our booking status. */
export function cloudbedsStatus(status: string, roomStatus?: string): PmsReservation["status"] {
  if (roomStatus === "cancelled") return "canceled";
  if (status === "canceled" || status === "no_show") return "canceled";
  if (status === "not_confirmed") return "tentative";
  return "booked"; // confirmed, checked_in, checked_out
}

const day = (s: string | null | undefined) => (s ?? "").slice(0, 10);
const num = (v: string | number | undefined) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** Cloudbeds sends "YYYY-MM-DD HH:MM:SS"; read it as UTC. */
export function cloudbedsTime(s: string | null | undefined, fallback: Date): string {
  if (!s) return fallback.toISOString();
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s.replace(" ", "T") : `${s.replace(" ", "T")}Z`);
  return Number.isFinite(t) ? new Date(t).toISOString() : fallback.toISOString();
}

/** One record per booked room (a multi-room booking needs each room cleaned). */
export function mapCloudbedsReservation(r: CbReservation, now: Date): PmsReservation[] {
  const updatedAt = cloudbedsTime(r.dateModified, now);
  const rooms = (r.rooms ?? []).filter((x) => !x.roomTypeIsVirtual);
  if (!rooms.length) {
    return [{
      externalId: r.reservationID, propertyExternalId: r.propertyID, roomExternalId: null,
      checkIn: day(r.startDate), checkOut: day(r.endDate), status: cloudbedsStatus(r.status),
      guestName: r.guestName || null, guestCount: num(r.adults) + num(r.children) || null, updatedAt,
    }];
  }
  return rooms.map((x, i) => ({
    externalId: `${r.reservationID}/${x.subReservationID || x.reservationRoomID || i}`,
    propertyExternalId: r.propertyID,
    roomExternalId: x.roomID ? roomKey(r.propertyID, x.roomID) : null,
    checkIn: day(x.roomCheckIn || r.startDate),
    checkOut: day(x.roomCheckOut || r.endDate),
    status: cloudbedsStatus(r.status, x.roomStatus),
    guestName: x.guestName || r.guestName || null,
    guestCount: num(x.adults) + num(x.children) || null,
    updatedAt,
  }));
}

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
/** "YYYY-MM-DD HH:MM:SS" in UTC, the date-time form Cloudbeds filters take. */
export const cbDateTime = (ms: number) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
const cbDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function createCloudbedsApiAdapter(opts: {
  getApiKey: () => Promise<string>;
  fetchImpl?: typeof fetch;
  client?: CloudbedsClient;
  now?: () => Date;
  horizonDays?: number;
}): ReservationSource & { rateLimitRemaining(): number } {
  const client = opts.client ?? createCloudbedsClient({ getApiKey: opts.getApiKey, fetchImpl: opts.fetchImpl });
  const now = opts.now ?? (() => new Date());
  const hotels = () => client.readAll<CbHotel>("getHotels");

  async function rooms(propertyID: string): Promise<CbRoom[]> {
    const out: CbRoom[] = [];
    for (let page = 1; page <= 50; page++) {
      const res = await client.read<CbRoomsForProperty[]>("getRooms", { propertyIDs: propertyID, pageNumber: page, pageSize: 100 });
      const list = (res.data ?? []).flatMap((p) => p.rooms ?? []);
      out.push(...list);
      if (list.length < 100) break;
    }
    return out.filter((r) => !r.archivedAt);
  }

  async function reservations(params: Record<string, string | boolean>): Promise<CbReservation[]> {
    return client.readAll<CbReservation>("getReservations", { includeAllRooms: true, ...params }, 100);
  }

  return {
    async listProperties(): Promise<PmsListing[]> {
      const list = await hotels();
      const out: PmsListing[] = [];
      for (const h of list) {
        const rs = await rooms(h.propertyID);
        out.push({
          externalId: h.propertyID, name: h.propertyName, active: true,
          rooms: rs.map((r) => ({ externalId: roomKey(h.propertyID, r.roomID), name: r.roomName, roomType: r.roomTypeName || undefined, kind: r.isVirtual ? "other" as const : "room" as const })),
        });
      }
      return out;
    },
    async listReservationsChangedSince(sinceIso: string): Promise<PmsReservation[]> {
      const n = now();
      const t = n.getTime();
      const since = Math.max(Date.parse(sinceIso) || t - 30 * DAY, t - 365 * DAY);
      const found = new Map<string, CbReservation>();
      // What changed since the last sync (a day's margin: Cloudbeds times are in property time)…
      for (const r of await reservations({ modifiedFrom: cbDateTime(since - DAY), modifiedTo: cbDateTime(t + DAY) })) found.set(r.reservationID, r);
      // …and on a first or long-gap sync, every stay in the planning horizon.
      if (t - since > 2 * DAY) {
        for (const r of await reservations({ checkOutFrom: cbDate(t - DAY), checkInTo: cbDate(t + (opts.horizonDays ?? 60) * DAY) })) found.set(r.reservationID, r);
      }
      return [...found.values()].flatMap((r) => mapCloudbedsReservation(r, n));
    },
    async listRoomStatuses() {
      const out: { roomExternalId: string; status: string }[] = [];
      for (const h of await hotels()) {
        const list = await client.readAll<CbHousekeeping>("getHousekeepingStatus", { propertyID: h.propertyID }, 500);
        for (const s of list) {
          if (s.roomCondition) out.push({ roomExternalId: roomKey(h.propertyID, s.roomID), status: s.roomBlocked ? "Blocked" : s.roomCondition[0]!.toUpperCase() + s.roomCondition.slice(1) });
        }
      }
      return out;
    },
    async healthCheck(): Promise<HealthResult> {
      try {
        const list = await hotels();
        const names = list.map((h) => h.propertyName).join(", ");
        return { status: "healthy", message: list.length ? `Connected to Cloudbeds: ${names}` : "Connected, but the key can't see any property. Check which properties the key covers.", checkedAt: new Date().toISOString() };
      } catch (err) {
        return { status: "failing", message: err instanceof Error ? err.message : "Cloudbeds check failed", checkedAt: new Date().toISOString() };
      }
    },
    capabilities(): AdapterCapabilities {
      return { mode: "api", reads: ["listProperties", "listReservationsChangedSince", "listRoomStatuses"], writes: [] };
    },
    rateLimitRemaining: () => client.rateLimitRemaining(),
  };
}
