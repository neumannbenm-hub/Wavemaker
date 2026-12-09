import { describe, expect, it } from "vitest";
import { dayPulse, laborKpis, type PulseTask } from "./hotel-ops";
import { hoursByDay, jobPay } from "./workforce";

const NOW = new Date("2026-12-01T15:00:00Z");      // 10:00 New York
const SHIFT_END = new Date("2026-12-01T22:00:00Z"); // 17:00 New York → 420 minutes left
const task = (o: Partial<PulseTask>): PulseTask => ({ id: "t", personId: "a", personName: "Ana", unitId: "u", room: "101", status: "scheduled", estimatedMinutes: 30, workedMinutes: 0, working: false, ...o });

describe("dayPulse", () => {
  it("counts rooms by status and lists arrivals whose room isn't ready, soonest first", () => {
    const p = dayPulse({
      rooms: [
        { id: "1", name: "101", status: "dirty", arrivalAt: new Date("2026-12-01T20:00:00Z") },
        { id: "2", name: "102", status: "clean", arrivalAt: new Date("2026-12-01T19:00:00Z") },
        { id: "3", name: "103", status: "in_progress", arrivalAt: new Date("2026-12-01T19:00:00Z") },
        { id: "4", name: "104", status: "dirty", arrivalAt: null },
      ],
      tasks: [], now: NOW, shiftEnd: SHIFT_END,
    });
    expect(p.statusCounts).toEqual({ dirty: 2, clean: 1, in_progress: 1 });
    expect(p.arrivalsNotReady.map((a) => [a.room, a.minutesUntil])).toEqual([["103", 240], ["101", 300]]);
  });

  it("flags an attendant who can't finish in their shift, and shows where they are", () => {
    const p = dayPulse({
      rooms: [], now: NOW, shiftEnd: SHIFT_END,
      tasks: [
        task({ id: "1", status: "completed", workedMinutes: 32 }),
        task({ id: "2", status: "in_progress", working: true, room: "102", estimatedMinutes: 40, workedMinutes: 10 }),
        ...Array.from({ length: 12 }, (_, n) => task({ id: `x${n}`, room: String(110 + n), estimatedMinutes: 35 })),
        task({ id: "b1", personId: "b", personName: "Ben", status: "completed" }),
        task({ id: "u1", personId: null, personName: null }),
      ],
    });
    expect(p.unassigned).toBe(1);
    expect(p.attendants[0]).toMatchObject({ name: "Ana", assigned: 14, done: 1, inRoom: "102", plannedMinutesLeft: 30 + 12 * 35, pace: "behind" });
    expect(p.attendants[1]).toMatchObject({ name: "Ben", pace: "done" });
  });
});

describe("laborKpis", () => {
  it("gives minutes and cost per occupied room, and productivity against the standard", () => {
    const k = laborKpis({
      days: ["2026-12-01", "2026-12-02"],
      occupiedByDay: { "2026-12-01": 10, "2026-12-02": 0 },
      supplyCostByDay: { "2026-12-01": 12.5 },
      cleans: [
        { day: "2026-12-01", personId: "a", personName: "Ana", taskType: "departure", minutes: 40, standardMinutes: 35, cost: 12 },
        { day: "2026-12-01", personId: "a", personName: "Ana", taskType: "stayover", minutes: 15, standardMinutes: 15, cost: 4.5 },
        { day: "2026-12-01", personId: "b", personName: "Ben", taskType: "departure", minutes: 30, standardMinutes: 35, cost: 9 },
      ],
    });
    expect(k.days[0]).toMatchObject({ occupied: 10, cleans: 3, minutes: 85, minutesPerOccupied: 8.5, cost: 25.5, costPerOccupied: 2.55, supplyCost: 12.5 });
    expect(k.days[1]).toMatchObject({ occupied: 0, minutesPerOccupied: null, costPerOccupied: null });
    expect(k.byPerson.map((p) => [p.name, p.productivity])).toEqual([["Ana", 91], ["Ben", 117]]);
    expect(k.total).toMatchObject({ occupied: 10, minutesPerOccupied: 8.5, supplyPerOccupied: 1.25 });
  });
});

describe("worked time in payroll", () => {
  const base = { id: "j", title: "Room 101", personId: "p", propertyId: "h", kind: "hk_room", day: "2026-12-01", estimatedMinutes: 35, payAmount: null };
  const rates = [{ id: "r", personId: null, propertyId: null, jobKind: null, categoryId: null, basis: "hourly" as const, amount: 18, effectiveFrom: null, effectiveTo: null }];
  it("pays time actually worked (pauses left out) over the start-to-finish span", () => {
    const j = { ...base, checkedInAt: new Date("2026-12-01T14:00:00Z"), checkedOutAt: new Date("2026-12-01T15:00:00Z"), workedMinutes: 40 };
    expect(jobPay(j, rates)).toMatchObject({ minutes: 40, minutesSource: "actual", amount: 12 });
  });
  it("adds up hours by person and day, counting estimated ones", () => {
    const rows = hoursByDay([
      { ...base, id: "1", checkedInAt: null, checkedOutAt: null, workedMinutes: 40 },
      { ...base, id: "2", checkedInAt: null, checkedOutAt: null },
      { ...base, id: "3", personId: null, checkedInAt: null, checkedOutAt: null },
    ], rates);
    expect(rows).toEqual([{ personId: "p", day: "2026-12-01", propertyId: "h", minutes: 75, jobs: 2, estimated: 1 }]);
  });
});
