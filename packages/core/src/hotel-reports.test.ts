import { describe, expect, it } from "vitest";
import { readiness, requestStats, requestsBy, type HotelFacts, type RequestRow } from "./hotel-reports";

const NOW = new Date("2026-12-01T18:00:00Z");
const at = (m: number) => new Date(NOW.getTime() + m * 60_000);
const row = (o: Partial<RequestRow>): RequestRow => ({ status: "done", routesTo: "housekeeping", createdAt: at(-120), dueAt: at(-100), doneAt: at(-110), typeName: "Extra towels", ...o });

describe("requestStats", () => {
  it("counts on time, overdue and average time to done", () => {
    const s = requestStats([
      row({}),                                          // done in 10 min, on time
      row({ doneAt: at(-60) }),                         // done in 60 min, late
      row({ status: "open", doneAt: null, dueAt: at(-5) }),   // overdue
      row({ status: "open", doneAt: null, dueAt: at(10) }),   // open, not yet due
      row({ status: "cancelled", doneAt: null }),       // ignored
    ], NOW);
    expect(s).toEqual({ count: 4, done: 2, open: 2, overdue: 1, onTimeRate: 33.3, avgMinutes: 35 });
  });
  it("is empty-safe", () => {
    expect(requestStats([], NOW)).toMatchObject({ count: 0, onTimeRate: null, avgMinutes: null });
  });
  it("groups by type, busiest first", () => {
    const g = requestsBy([row({}), row({}), row({ typeName: "Crib or rollaway bed" })], "typeName", NOW);
    expect(g.map((x) => [x.key, x.count])).toEqual([["Extra towels", 2], ["Crib or rollaway bed", 1]]);
  });
});

describe("readiness", () => {
  const facts: HotelFacts = {
    rooms: 8, roomsWithType: 8, roomsWithZone: 8, roomTypes: ["King", "Double Queen"], roomTypesWithStandards: ["King", "Double Queen"],
    hotelChecklists: 0, attendants: 2, attendantsWithLogin: 2, supervisors: 1, suppliesWithUsage: 3, assets: 2,
    pmsMode: "api", writesEnabled: false, sampleRooms: 0,
  };
  const allManual = { staff_trained: true, inspection_reviewed: true, spanish_checked: true, trial_day: true, fallback: true };
  it("is ready when every required step is done (optional ones can wait)", () => {
    const r = readiness(facts, allManual);
    expect(r.ready).toBe(true);
    expect(r.steps.find((s) => s.key === "checklists")).toMatchObject({ done: false, required: false });
  });
  it("is not ready on sample data, missing standards or untrained staff", () => {
    const r = readiness({ ...facts, pmsMode: "stub", roomTypesWithStandards: ["King"], sampleRooms: 8 }, { ...allManual, staff_trained: false });
    expect(r.ready).toBe(false);
    const blocked = r.steps.filter((s) => s.required && !s.done).map((s) => s.key);
    expect(blocked).toEqual(["standards", "booking_system", "no_sample", "staff_trained"]);
    expect(r.steps.find((s) => s.key === "standards")!.detail).toBe("Missing: Double Queen.");
  });
});
