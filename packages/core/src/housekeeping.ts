/**
 * Hotel housekeeping planner (Phase 5b). Pure functions:
 *  - foldPmsEvents: replay booking-system events into the current state of stays
 *    and room moves (duplicate events are ignored, so replaying twice is harmless);
 *  - planHousekeeping: turn that state into the room tasks wanted for one day,
 *    each with a stable key so the database can apply it idempotently.
 * Every rule, time and minute value comes from per-hotel settings.
 */
import { findStandard, type LaborStandard } from "./workforce";
import { zonedTimeToUtc } from "./time";

export type HkEvent = "departure" | "stayover" | "arrival" | "room_move" | "inspection" | "block";
export type Priority = "low" | "normal" | "high" | "urgent";

export interface HkRule { enabled: boolean; priority: Priority; minutesOverride: number | null; title: string | null }
export const DEFAULT_RULES: Record<HkEvent, HkRule> = {
  departure: { enabled: true, priority: "normal", minutesOverride: null, title: null },
  stayover: { enabled: true, priority: "normal", minutesOverride: null, title: null },
  arrival: { enabled: false, priority: "normal", minutesOverride: 10, title: null },
  room_move: { enabled: true, priority: "high", minutesOverride: null, title: null },
  inspection: { enabled: true, priority: "normal", minutesOverride: 10, title: null },
  block: { enabled: true, priority: "normal", minutesOverride: null, title: null },
};

export interface HotelSettings {
  timezone: string;
  stayoverEveryDays: number; // 0 = only on request
  shiftStart: string; // "09:00"
  shiftEnd: string; // "17:00"
  defaultCheckin: string; // "15:00"
  defaultCheckout: string; // "11:00"
}

export interface Stay {
  externalId: string;
  unitId: string | null;
  checkIn: string;
  checkOut: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  status: string; // booked | canceled | tentative | blocked
}
export interface RoomMove { reservation: string; fromUnit: string; toUnit: string; day: string }
export interface Room { id: string; name: string; roomType: string | null }

export interface PlannedTask {
  key: string;
  type: "departure" | "stayover" | "arrival" | "room_move";
  unitId: string;
  windowStart: string;
  windowEnd: string;
  minutes: number;
  rank: number; // lower = do first
  title: string;
  reservation: string;
}

// ---------------------------------------------------------------------------
// Events → state
// ---------------------------------------------------------------------------

export type PmsEvent =
  | { id: string; type: "booked"; stay: Stay }
  | { id: string; type: "changed"; stay: Stay }
  | { id: string; type: "canceled"; reservation: string }
  | { id: string; type: "room_moved"; reservation: string; toUnit: string; day: string };

/** Replay events in order into stays and room moves. Repeated event ids are ignored. */
export function foldPmsEvents(events: PmsEvent[]): { stays: Stay[]; moves: RoomMove[] } {
  const seen = new Set<string>();
  const stays = new Map<string, Stay>();
  const moves: RoomMove[] = [];
  for (const e of events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    if (e.type === "booked" || e.type === "changed") stays.set(e.stay.externalId, { ...e.stay });
    else if (e.type === "canceled") {
      const s = stays.get(e.reservation);
      if (s) s.status = "canceled";
    } else if (e.type === "room_moved") {
      const s = stays.get(e.reservation);
      if (s && s.unitId && s.unitId !== e.toUnit) {
        moves.push({ reservation: e.reservation, fromUnit: s.unitId, toUnit: e.toUnit, day: e.day });
        s.unitId = e.toUnit;
      }
    }
  }
  return { stays: [...stays.values()], moves };
}

// ---------------------------------------------------------------------------
// State → tasks for one day
// ---------------------------------------------------------------------------

const minutesOfDay = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400_000);

export function planHousekeeping(input: {
  day: string;
  stays: Stay[];
  moves: RoomMove[];
  rooms: Room[];
  settings: HotelSettings;
  rules: Partial<Record<HkEvent, Partial<HkRule>>>;
  standards: LaborStandard[];
  propertyId: string;
}): PlannedTask[] {
  const { day, settings: s } = input;
  const rule = (e: HkEvent): HkRule => ({ ...DEFAULT_RULES[e], ...(input.rules[e] ?? {}) });
  const room = new Map(input.rooms.map((r) => [r.id, r]));
  const at = (time: string) => zonedTimeToUtc(day, time.slice(0, 5), s.timezone).toISOString();
  const live = input.stays.filter((x) => x.status === "booked" && x.unitId && room.has(x.unitId));
  const arrivalIn = (unitId: string) => live.find((x) => x.unitId === unitId && x.checkIn === day);
  const minutesFor = (unitId: string, clean: "departure" | "stayover", r: HkRule) =>
    r.minutesOverride ?? findStandard(input.standards, { propertyId: input.propertyId, jobKind: "hk_room", roomType: room.get(unitId)?.roomType ?? null, cleanType: clean })?.minutes ?? (clean === "departure" ? 30 : 15);
  const tasks: PlannedTask[] = [];

  // Checkout cleans: from the (possibly late or early) checkout time until the next guest arrives.
  const dep = rule("departure");
  if (dep.enabled) {
    for (const x of live.filter((x) => x.checkOut === day)) {
      const next = arrivalIn(x.unitId!);
      const start = at(x.checkOutTime ?? s.defaultCheckout);
      let end = next ? at(next.checkInTime ?? s.defaultCheckin) : at(s.shiftEnd);
      if (end <= start) end = new Date(Date.parse(start) + 60 * 60_000).toISOString();
      tasks.push({
        key: `dep:${x.externalId}`, type: "departure", unitId: x.unitId!, windowStart: start, windowEnd: end,
        minutes: minutesFor(x.unitId!, "departure", dep),
        // Rooms with a guest arriving today come first, earliest arrival first.
        rank: next ? minutesOfDay(next.checkInTime ?? s.defaultCheckin) : 2000,
        title: dep.title ?? `Checkout clean · room ${room.get(x.unitId!)!.name}`, reservation: x.externalId,
      });
    }
  }

  // Stayover service on the hotel's cadence (every N nights; 0 = only on request).
  const stay = rule("stayover");
  if (stay.enabled && s.stayoverEveryDays > 0) {
    for (const x of live.filter((x) => x.checkIn < day && x.checkOut > day)) {
      if (daysBetween(x.checkIn, day) % s.stayoverEveryDays !== 0) continue;
      tasks.push({
        key: `stay:${x.externalId}:${day}`, type: "stayover", unitId: x.unitId!, windowStart: at(s.shiftStart), windowEnd: at(s.shiftEnd),
        minutes: minutesFor(x.unitId!, "stayover", stay), rank: 3000,
        title: stay.title ?? `Stayover service · room ${room.get(x.unitId!)!.name}`, reservation: x.externalId,
      });
    }
  }

  // Pre-arrival check (off by default).
  const arr = rule("arrival");
  if (arr.enabled) {
    for (const x of live.filter((x) => x.checkIn === day)) {
      const arrive = at(x.checkInTime ?? s.defaultCheckin);
      const start = at(s.shiftStart);
      tasks.push({
        key: `arr:${x.externalId}`, type: "arrival", unitId: x.unitId!, windowStart: start < arrive ? start : arrive, windowEnd: arrive,
        minutes: arr.minutesOverride ?? 10, rank: minutesOfDay(x.checkInTime ?? s.defaultCheckin),
        title: arr.title ?? `Pre-arrival check · room ${room.get(x.unitId!)!.name}`, reservation: x.externalId,
      });
    }
  }

  // Room moves: clean the room the guest left (the new room was ready, or gets its own tasks).
  const mv = rule("room_move");
  if (mv.enabled) {
    for (const m of input.moves.filter((m) => m.day === day && room.has(m.fromUnit))) {
      tasks.push({
        key: `move:${m.reservation}:${m.fromUnit}`, type: "room_move", unitId: m.fromUnit, windowStart: at(s.shiftStart), windowEnd: at(s.shiftEnd),
        minutes: minutesFor(m.fromUnit, "departure", mv), rank: 1000,
        title: mv.title ?? `Room move: clean room ${room.get(m.fromUnit)!.name}`, reservation: m.reservation,
      });
    }
  }
  return tasks.sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key));
}

/** Total task minutes per attendant vs their available minutes: who is overloaded. */
export function overloaded(loads: { personId: string; taskMinutes: number; availableMinutes: number }[], toleranceMinutes: number) {
  return loads.filter((l) => l.taskMinutes > l.availableMinutes + toleranceMinutes);
}
