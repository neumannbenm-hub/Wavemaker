import { describe, expect, it } from "vitest";
import { checkAssignment, haversineMiles, travelMinutes, withinAvailability, type SchedJob } from "./scheduling";

const settings = { travelBufferMinutes: 15, travelSpeedMph: 35, roadFactor: 1.3 };
const lake = { lat: 42.09, lng: -86.48 };
const dune = { lat: 41.95, lng: -86.55 };
const job = (id: string, startIso: string, minutes = 180, loc = lake, extra: Partial<SchedJob> = {}): SchedJob => ({
  id, title: "Turnover", propertyName: id, start: new Date(startIso), minutes,
  windowStart: new Date(startIso), windowEnd: new Date(new Date(startIso).getTime() + 6 * 3600_000),
  location: loc, requiredSkills: [], timezone: "America/Detroit", ...extra,
});
const person = { id: "p1", name: "Test Cleaner 1", skills: ["cleaning"] };

describe("assignment checks", () => {
  it("passes a clean assignment", () => {
    expect(checkAssignment(job("a", "2026-12-04T16:00:00Z"), person, [], [], [], settings)).toEqual([]);
  });

  it("blocks a double booking", () => {
    const c = checkAssignment(job("a", "2026-12-04T16:00:00Z"), person, [job("b", "2026-12-04T17:00:00Z")], [], [], settings);
    expect(c.map((x) => x.kind)).toEqual(["overlap"]);
    expect(c[0]!.severity).toBe("block");
  });

  it("warns when there isn't time to drive between properties", () => {
    const miles = haversineMiles(lake, dune);
    expect(miles).toBeGreaterThan(9);
    const drive = travelMinutes(lake, dune, settings);
    const c = checkAssignment(job("a", "2026-12-04T19:10:00Z", 180, lake), person, [job("b", "2026-12-04T16:00:00Z", 180, dune)], [], [], settings);
    expect(c.map((x) => x.kind)).toEqual(["travel"]);
    expect(c[0]!.message).toContain(`${drive} min drive`);
  });

  it("checks skills, time off and availability", () => {
    const c = checkAssignment(
      job("a", "2026-12-06T14:00:00Z", 120, lake, { requiredSkills: ["winterization"] }), // Sunday 9 AM Detroit
      person, [],
      [{ weekday: 1, start: "08:00", end: "18:00" }],
      [{ start: new Date("2026-12-06T00:00:00Z"), end: new Date("2026-12-07T00:00:00Z"), status: "approved" }],
      settings,
    );
    expect(c.map((x) => x.kind).sort()).toEqual(["skills", "time_off", "unavailable"]);
  });

  it("availability uses the property's local time", () => {
    // Monday 2026-12-07 9:00-12:00 in Detroit = 14:00-17:00 UTC
    expect(withinAvailability(new Date("2026-12-07T14:00:00Z"), new Date("2026-12-07T17:00:00Z"), [{ weekday: 1, start: "08:00", end: "18:00" }], "America/Detroit")).toBe(true);
    expect(withinAvailability(new Date("2026-12-07T22:00:00Z"), new Date("2026-12-08T01:00:00Z"), [{ weekday: 1, start: "08:00", end: "18:00" }], "America/Detroit")).toBe(false);
  });

  it("warns when the job doesn't fit its window", () => {
    const j = job("a", "2026-12-04T16:00:00Z", 400);
    expect(checkAssignment(j, person, [], [], [], settings).map((x) => x.kind)).toEqual(["window"]);
  });
});
