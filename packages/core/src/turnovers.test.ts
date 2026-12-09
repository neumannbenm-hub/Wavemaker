import { describe, expect, it } from "vitest";
import { computeTurnovers, type TurnoverReservation } from "./turnovers";
import { zonedTimeToUtc } from "./time";

const prop = { timezone: "America/Detroit", defaultCheckinTime: "16:00", defaultCheckoutTime: "11:00", turnoverMinutes: 180 };
const opts = { defaultTurnoverMinutes: 180, openWindowHours: 72, fromDate: "2026-01-01", toDate: "2027-12-31" };
const r = (id: string, checkIn: string, checkOut: string, extra: Partial<TurnoverReservation> = {}): TurnoverReservation => ({
  id, unitId: "u1", checkIn, checkOut, checkInTime: null, checkOutTime: null, status: "booked", ...extra,
});

describe("time zones", () => {
  it("converts local wall time to UTC, including daylight saving", () => {
    expect(zonedTimeToUtc("2026-07-01", "11:00", "America/Detroit").toISOString()).toBe("2026-07-01T15:00:00.000Z");
    expect(zonedTimeToUtc("2026-12-01", "11:00", "America/Detroit").toISOString()).toBe("2026-12-01T16:00:00.000Z");
  });
});

describe("turnover windows", () => {
  it("runs from check-out to the next check-in", () => {
    const t = computeTurnovers(prop, [r("a", "2026-12-01", "2026-12-04"), r("b", "2026-12-04", "2026-12-06")], opts);
    expect(t[0]).toMatchObject({
      reservationOutId: "a", reservationInId: "b",
      windowStart: "2026-12-04T16:00:00.000Z", windowEnd: "2026-12-04T21:00:00.000Z", tooShort: false,
    });
  });

  it("uses per-booking times and flags a window shorter than the turnover", () => {
    const t = computeTurnovers(prop, [r("a", "2026-12-01", "2026-12-04"), r("b", "2026-12-04", "2026-12-06", { checkInTime: "12:00" })], opts);
    expect(t[0]!.windowEnd).toBe("2026-12-04T17:00:00.000Z");
    expect(t[0]!.tooShort).toBe(true);
  });

  it("keeps the window open when nobody arrives next", () => {
    const t = computeTurnovers(prop, [r("a", "2026-12-01", "2026-12-04")], opts);
    expect(t[0]!.reservationInId).toBeNull();
    expect(new Date(t[0]!.windowEnd).getTime() - new Date(t[0]!.windowStart).getTime()).toBe(72 * 3600_000);
  });

  it("skips cancelled stays and owner blocks, but blocks still end a window", () => {
    const t = computeTurnovers(prop, [
      r("a", "2026-12-01", "2026-12-04"),
      r("x", "2026-12-04", "2026-12-05", { status: "canceled" }),
      r("blk", "2026-12-06", "2026-12-08", { status: "blocked" }),
    ], opts);
    expect(t.map((x) => x.reservationOutId)).toEqual(["a"]);
    expect(t[0]!.reservationInId).toBe("blk");
  });

  it("handles each hotel room (unit) separately", () => {
    const t = computeTurnovers(prop, [r("a", "2026-12-01", "2026-12-03", { unitId: "101" }), r("b", "2026-12-03", "2026-12-04", { unitId: "102" })], opts);
    expect(t.every((x) => x.reservationInId === null)).toBe(true);
  });
});
