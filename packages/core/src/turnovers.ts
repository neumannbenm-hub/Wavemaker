/**
 * Turnovers from reservations: the cleaning window runs from one guest's
 * check-out to the next guest's check-in. Per-booking times from the booking
 * system win over the property's default times.
 */
import { zonedTimeToUtc } from "./time";

export interface TurnoverProperty {
  timezone: string;
  defaultCheckinTime: string | null; // "16:00"
  defaultCheckoutTime: string | null; // "11:00"
  turnoverMinutes: number | null;
}

export interface TurnoverReservation {
  id: string;
  unitId: string | null;
  checkIn: string;
  checkOut: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  status: "booked" | "tentative" | "blocked" | "canceled";
}

export interface DesiredTurnover {
  reservationOutId: string;
  reservationInId: string | null;
  unitId: string | null;
  windowStart: string; // ISO UTC
  windowEnd: string;
  estimatedMinutes: number;
  /** True when the next guest arrives before the turnover can be finished. */
  tooShort: boolean;
}

export interface TurnoverOptions {
  defaultTurnoverMinutes: number;
  /** When nobody is arriving next, how long the window stays open. */
  openWindowHours: number;
  /** Only check-outs on or after this date (YYYY-MM-DD) get turnovers. */
  fromDate: string;
  toDate: string;
}

const hhmm = (t: string | null | undefined, fallback: string) => (t && /^\d{1,2}:\d{2}/.test(t) ? t.slice(0, 5) : fallback);

export function computeTurnovers(property: TurnoverProperty, reservations: TurnoverReservation[], opts: TurnoverOptions): DesiredTurnover[] {
  const minutes = property.turnoverMinutes ?? opts.defaultTurnoverMinutes;
  const live = reservations.filter((r) => r.status !== "canceled");
  const byUnit = new Map<string, TurnoverReservation[]>();
  for (const r of live) {
    const k = r.unitId ?? "_";
    byUnit.set(k, [...(byUnit.get(k) ?? []), r]);
  }
  const out: DesiredTurnover[] = [];
  for (const list of byUnit.values()) {
    list.sort((a, b) => a.checkIn.localeCompare(b.checkIn) || a.checkOut.localeCompare(b.checkOut));
    for (const r of list) {
      // Owner blocks don't need a cleaning afterwards; guest stays do.
      if (r.status === "blocked") continue;
      if (r.checkOut < opts.fromDate || r.checkOut > opts.toDate) continue;
      const start = zonedTimeToUtc(r.checkOut, hhmm(r.checkOutTime, hhmm(property.defaultCheckoutTime, "11:00")), property.timezone);
      const next = list.find((n) => n !== r && n.checkIn >= r.checkOut);
      let end = next
        ? zonedTimeToUtc(next.checkIn, hhmm(next.checkInTime, hhmm(property.defaultCheckinTime, "16:00")), property.timezone)
        : new Date(start.getTime() + opts.openWindowHours * 3600_000);
      if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + 60_000);
      out.push({
        reservationOutId: r.id,
        reservationInId: next?.id ?? null,
        unitId: r.unitId,
        windowStart: start.toISOString(),
        windowEnd: end.toISOString(),
        estimatedMinutes: minutes,
        tooShort: (end.getTime() - start.getTime()) / 60000 < minutes,
      });
    }
  }
  return out.sort((a, b) => a.windowStart.localeCompare(b.windowStart));
}
