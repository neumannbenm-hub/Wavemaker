import { describe, expect, it } from "vitest";
import { foldPmsEvents, overloaded, planHousekeeping, type PmsEvent, type Stay } from "./housekeeping";
import type { LaborStandard } from "./workforce";

const DAY = "2026-12-02";
const stay = (id: string, unit: string, checkIn: string, checkOut: string, extra: Partial<Stay> = {}): Stay =>
  ({ externalId: id, unitId: unit, checkIn, checkOut, checkInTime: null, checkOutTime: null, status: "booked", ...extra });

// A recorded day of booking-system events (fake).
const RECORDED: PmsEvent[] = [
  { id: "e1", type: "booked", stay: stay("A", "R101", "2026-11-30", DAY) },                                  // checks out today
  { id: "e2", type: "booked", stay: stay("B", "R101", DAY, "2026-12-04", { checkInTime: "14:00" }) },         // arrives 2 pm, same room
  { id: "e3", type: "booked", stay: stay("C", "R102", "2026-12-01", "2026-12-04") },                          // stayover
  { id: "e4", type: "booked", stay: stay("D", "R103", "2026-11-29", DAY) },
  { id: "e5", type: "changed", stay: stay("D", "R103", "2026-11-29", DAY, { checkOutTime: "13:00" }) },       // late checkout
  { id: "e6", type: "booked", stay: stay("F", "R104", "2026-12-01", "2026-12-05") },
  { id: "e7", type: "room_moved", reservation: "F", toUnit: "R105", day: DAY },                               // room move
  { id: "e8", type: "booked", stay: stay("G", "R104", DAY, "2026-12-03") },
  { id: "e9", type: "canceled", reservation: "G" },                                                            // cancelled arrival
];
const ROOMS = [
  { id: "R101", name: "101", roomType: "King" }, { id: "R102", name: "102", roomType: "Double Queen" },
  { id: "R103", name: "103", roomType: "King" }, { id: "R104", name: "104", roomType: "Double Queen" },
  { id: "R105", name: "105", roomType: "Double Queen" },
];
const SETTINGS = { timezone: "America/New_York", stayoverEveryDays: 1, shiftStart: "09:00", shiftEnd: "17:00", defaultCheckin: "15:00", defaultCheckout: "11:00" };
const STANDARDS: LaborStandard[] = [
  { propertyId: null, jobKind: "hk_room", roomType: null, cleanType: "departure", minutes: 30 },
  { propertyId: null, jobKind: "hk_room", roomType: null, cleanType: "stayover", minutes: 15 },
  { propertyId: "H", jobKind: "hk_room", roomType: "King", cleanType: "departure", minutes: 40 },
];
const plan = (events: PmsEvent[], over: Partial<typeof SETTINGS> = {}, rules = {}) => {
  const { stays, moves } = foldPmsEvents(events);
  return planHousekeeping({ day: DAY, stays, moves, rooms: ROOMS, settings: { ...SETTINGS, ...over }, rules, standards: STANDARDS, propertyId: "H" });
};

describe("housekeeping planner", () => {
  it("turns a recorded day of events into the expected task list", () => {
    expect(plan(RECORDED).map((t) => [t.key, t.unitId, t.minutes, t.rank])).toEqual([
      ["dep:A", "R101", 40, 840], // arrival at 14:00 in the same room: first
      ["move:F:R104", "R104", 30, 1000], // the room the guest moved out of
      ["dep:D", "R103", 40, 2000],
      ["stay:C:2026-12-02", "R102", 15, 3000],
      ["stay:F:2026-12-02", "R105", 15, 3000], // the moved guest's new room gets the stayover
    ]);
  });

  it("produces exactly the same tasks when the events are replayed twice", () => {
    expect(plan([...RECORDED, ...RECORDED])).toEqual(plan(RECORDED));
  });

  it("re-times a late checkout's clean", () => {
    const d = plan(RECORDED).find((t) => t.key === "dep:D")!;
    expect(d.windowStart).toBe("2026-12-02T18:00:00.000Z"); // 1 pm Eastern, not 11 am
    expect(d.windowEnd).toBe("2026-12-02T22:00:00.000Z"); // end of shift (no arrival)
    const a = plan(RECORDED).find((t) => t.key === "dep:A")!;
    expect([a.windowStart, a.windowEnd]).toEqual(["2026-12-02T16:00:00.000Z", "2026-12-02T19:00:00.000Z"]); // 11 am → 2 pm arrival
  });

  it("drops a cancelled arrival and follows the stayover cadence and rule switches", () => {
    expect(plan(RECORDED).some((t) => t.reservation === "G")).toBe(false);
    expect(plan(RECORDED, { stayoverEveryDays: 2 }).filter((t) => t.type === "stayover")).toEqual([]); // night 1 of an every-other-day cadence
    expect(plan(RECORDED, { stayoverEveryDays: 0 }).filter((t) => t.type === "stayover")).toEqual([]); // only on request
    const withArrivals = plan(RECORDED, {}, { arrival: { enabled: true }, departure: { enabled: false } });
    expect(withArrivals.map((t) => t.key)).toEqual(["arr:B", "move:F:R104", "stay:C:2026-12-02", "stay:F:2026-12-02"]);
    expect(plan(RECORDED, {}, { departure: { minutesOverride: 25, title: "Checkout" } }).find((t) => t.key === "dep:D")).toMatchObject({ minutes: 25, title: "Checkout" });
  });

  it("flags attendants whose tasks exceed their hours", () => {
    expect(overloaded([{ personId: "x", taskMinutes: 500, availableMinutes: 480 }, { personId: "y", taskMinutes: 520, availableMinutes: 480 }], 30))
      .toEqual([{ personId: "y", taskMinutes: 520, availableMinutes: 480 }]);
  });
});
