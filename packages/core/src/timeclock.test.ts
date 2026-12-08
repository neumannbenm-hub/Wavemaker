import { describe, expect, it } from "vitest";
import { billRateFor, chargeFor, coveredMinutes, daySummaries, roundUp, timeClockCsv, type ClockEntry, type ClockShift } from "./timeclock";

const TZ = "America/New_York";
const at = (hhmm: string) => new Date(`2026-12-08T${hhmm}:00-05:00`);
const shift = (from: string, to: string | null): ClockShift => ({ id: "s1", personId: "p1", personName: "Sample Tech", startedAt: at(from), endedAt: to ? at(to) : null, source: "app", note: "" });
const entry = (from: string, to: string | null, extra: Partial<ClockEntry> = {}): ClockEntry => ({
  id: `e${from}`, personId: "p1", personName: "Sample Tech", propertyId: "prop-a", propertyName: "Sample Rental A", timezone: TZ,
  workType: "work_order", workId: "w1", workTitle: "Fix porch step", unitName: null, categoryId: "maint", categoryName: "Maintenance", billable: true,
  startedAt: at(from), endedAt: to ? at(to) : null, source: "app", note: "", ...extra,
});
const rates = [{ categoryId: "maint", propertyId: null, hourlyRate: 60 }, { categoryId: "maint", propertyId: "prop-b", hourlyRate: 90 }];

describe("charge rates", () => {
  it("uses the property's own rate first, then the rate for every property", () => {
    expect(billRateFor(rates, "maint", "prop-a")).toBe(60);
    expect(billRateFor(rates, "maint", "prop-b")).toBe(90);
    expect(billRateFor(rates, "cleaning", "prop-a")).toBeNull();
  });
  it("rounds each block up only when charging", () => {
    expect(roundUp(31, 15)).toBe(45);
    expect(roundUp(30, 15)).toBe(30);
    expect(roundUp(7, 1)).toBe(7);
    const c = chargeFor(entry("08:00", "08:31"), rates, 15, at("12:00"));
    expect(c).toEqual({ minutes: 31, rate: 60, billableMinutes: 45, charge: 45 });
  });
  it("charges nothing for company time or a category with no rate", () => {
    expect(chargeFor(entry("08:00", "09:00", { billable: false }), rates, 1, at("12:00")).charge).toBe(0);
    expect(chargeFor(entry("08:00", "09:00", { categoryId: "x" }), rates, 1, at("12:00"))).toMatchObject({ rate: null, billableMinutes: 0, charge: 0 });
  });
});

describe("the day", () => {
  it("counts overlapping blocks once", () => {
    expect(coveredMinutes(at("08:00"), at("12:00"), [{ start: at("07:00"), end: at("09:00") }, { start: at("08:30"), end: at("10:00") }])).toBe(120);
  });
  it("splits the day into project time and time between jobs", () => {
    const [d] = daySummaries([shift("07:00", "15:30")], [entry("07:45", "10:15"), entry("11:00", "14:00")], TZ, at("18:00"));
    expect(d).toMatchObject({ day: "2026-12-08", clockedMinutes: 510, projectMinutes: 330, betweenMinutes: 180, outsideMinutes: 0, stillClockedIn: false });
  });
  it("flags project time outside the day clock and a day still open", () => {
    const [d] = daySummaries([shift("09:00", null)], [entry("08:00", "10:00")], TZ, at("11:00"));
    expect(d).toMatchObject({ clockedMinutes: 120, projectMinutes: 60, betweenMinutes: 60, outsideMinutes: 60, stillClockedIn: true });
  });
});

describe("the CSV", () => {
  it("has the shift, each project block with its charge, the time between jobs, and parts", () => {
    const csv = timeClockCsv({
      shifts: [shift("07:00", "15:30")],
      entries: [entry("07:45", "10:15"), entry("11:00", "14:00", { propertyId: "prop-b", propertyName: "Sample Rental B", billable: true })],
      parts: [{ propertyName: "Sample Rental A", timezone: TZ, workTitle: "Fix porch step", name: "Deck screws", quantity: 1, unit: "box", cost: 12.5, source: "bought", at: at("09:00") }],
      rates, roundUpMinutes: 15, tz: TZ, now: at("18:00"),
    });
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toMatch(/^Type,Date,Person,Property \(charge to\)/);
    expect(lines.find((l) => l.startsWith("Shift"))).toContain(",510,");
    expect(lines.filter((l) => l.startsWith("Project"))).toEqual([
      expect.stringContaining("Sample Rental A,,Work order: Fix porch step,Maintenance,2026-12-08 07:45,2026-12-08 10:15,150,150,60,150,"),
      expect.stringContaining("Sample Rental B,,Work order: Fix porch step,Maintenance,2026-12-08 11:00,2026-12-08 14:00,180,180,90,270,"),
    ]);
    expect(lines.find((l) => l.startsWith("Between jobs"))).toContain(",180,0,,0,");
    expect(lines.find((l) => l.startsWith("Part"))).toContain("Deck screws,1 box,12.5,bought for the job");
  });
  it("keeps formula-looking text from running in a spreadsheet", () => {
    const csv = timeClockCsv({ shifts: [], entries: [entry("08:00", "09:00", { propertyName: "=HYPERLINK(1)" })], parts: [], rates, roundUpMinutes: 1, tz: TZ, now: at("12:00") });
    expect(csv).not.toContain(",=HYPERLINK");
    expect(csv).toContain(",'=HYPERLINK");
  });
});
