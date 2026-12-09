import { describe, expect, it } from "vitest";
import {
  availableMinutesOn, buildPayroll, coverage, forecastDemand, jobPay, laborCostByPropertyMonth, persistentGaps, resolveRate, toCsv,
  type LaborStandard, type PayRate, type WorkedJob,
} from "./workforce";

const KIND_SKILLS = { turnover: "cleaning", hk_room: "cleaning", inspection: "inspection", maintenance: "maintenance", other: null };
const STANDARDS: LaborStandard[] = [
  { propertyId: null, jobKind: "hk_room", roomType: null, cleanType: "departure", minutes: 30 },
  { propertyId: null, jobKind: "hk_room", roomType: null, cleanType: "stayover", minutes: 15 },
  { propertyId: "H", jobKind: "hk_room", roomType: "King", cleanType: "departure", minutes: 40 },
];

// Hand-checked sample (see docs/decisions.md, Phase 3):
//  Dec 1: P1 turnover 180 + P2 maintenance 90 + hotel King stayover 15  → P1 180, P2 90, H 15
//  Dec 2: hotel King departure 40 (hotel-specific) + Double Queen departure 30 (general) → H 70
const demand = forecastDemand({
  days: ["2026-12-01", "2026-12-02"],
  jobs: [
    { propertyId: "P1", day: "2026-12-01", minutes: 180, kind: "turnover", requiredSkills: [], status: "scheduled" },
    { propertyId: "P1", day: "2026-12-01", minutes: 60, kind: "inspection", requiredSkills: [], status: "cancelled" },
    { propertyId: "P2", day: "2026-12-01", minutes: 90, kind: "maintenance", requiredSkills: ["maintenance"], status: "unassigned" },
    { propertyId: "P2", day: "2026-12-09", minutes: 500, kind: "maintenance", requiredSkills: [], status: "unassigned" },
  ],
  stays: [
    { propertyId: "H", roomType: "King", checkIn: "2026-11-30", checkOut: "2026-12-02", status: "booked" },
    { propertyId: "H", roomType: "Double Queen", checkIn: "2026-12-01", checkOut: "2026-12-02", status: "booked" },
    { propertyId: "H", roomType: "King", checkIn: "2026-12-01", checkOut: "2026-12-02", status: "cancelled" },
  ],
  standards: STANDARDS,
  kindSkills: KIND_SKILLS,
});
const at = (p: string, d: string) => demand.find((r) => r.propertyId === p && r.day === d);

describe("labor forecast", () => {
  it("matches the hand-checked sample", () => {
    expect(at("P1", "2026-12-01")).toMatchObject({ minutes: 180, jobs: 1, bySkill: { cleaning: 180 } });
    expect(at("P2", "2026-12-01")).toMatchObject({ minutes: 90, bySkill: { maintenance: 90 } });
    expect(at("H", "2026-12-01")).toMatchObject({ minutes: 15, stayovers: 1, departures: 0 });
    expect(at("H", "2026-12-02")).toMatchObject({ minutes: 70, departures: 2, stayovers: 0 });
    expect(demand.reduce((a, r) => a + r.minutes, 0)).toBe(355);
  });

  it("uses hotel room-clean jobs instead of bookings once they exist, so nothing is counted twice", () => {
    const rows = forecastDemand({
      days: ["2026-12-02"],
      jobs: [{ propertyId: "H", day: "2026-12-02", minutes: 45, kind: "hk_room", requiredSkills: [], status: "scheduled" }],
      stays: [{ propertyId: "H", roomType: "King", checkIn: "2026-12-01", checkOut: "2026-12-02", status: "booked" }],
      standards: STANDARDS, kindSkills: KIND_SKILLS,
    });
    expect(rows).toEqual([expect.objectContaining({ propertyId: "H", minutes: 45, departures: 0 })]);
  });
});

describe("available hours", () => {
  const rules = [{ weekday: 2, start: "08:00:00", end: "16:00:00" }]; // Tuesdays
  it("counts the weekly hours on a matching day, minus approved time off", () => {
    expect(availableMinutesOn("2026-12-01", "America/New_York", rules, [])).toBe(480);
    const off = { start: new Date("2026-12-01T17:00:00Z"), end: new Date("2026-12-01T19:00:00Z") }; // 12–2 pm Eastern
    expect(availableMinutesOn("2026-12-01", "America/New_York", rules, [off])).toBe(360);
    expect(availableMinutesOn("2026-12-02", "America/New_York", rules, [])).toBe(0);
  });
});

describe("staffing vs demand", () => {
  const rows = coverage({
    days: ["2026-12-01", "2026-12-02"],
    groups: ["R", "HG"],
    demand,
    groupOf: { P1: "R", P2: "R", H: "HG" },
    people: [
      { id: "A", skills: ["cleaning"], groups: ["R"], minutesByDay: { "2026-12-01": 480 } },
      { id: "B", skills: ["maintenance"], groups: ["R", "HG"], minutesByDay: { "2026-12-01": 240 } },
    ],
    settings: { targetUtilization: 0.75, gapThresholdMinutes: 30 },
  });
  const r = (g: string, d: string) => rows.find((x) => x.groupId === g && x.day === d)!;

  it("splits a person's hours between the areas they work in and applies the utilization target", () => {
    expect(r("R", "2026-12-01")).toMatchObject({ demandMinutes: 270, availableMinutes: 600, capacityMinutes: 450, gapMinutes: -180, isGap: false });
    expect(r("R", "2026-12-01").skills).toEqual([
      { skill: "cleaning", demandMinutes: 180, capacityMinutes: 360, gapMinutes: -180 },
      { skill: "maintenance", demandMinutes: 90, capacityMinutes: 90, gapMinutes: 0 },
    ]);
    expect(r("HG", "2026-12-01")).toMatchObject({ demandMinutes: 15, availableMinutes: 120, isGap: false });
  });

  it("flags a gap when demand is more than capacity by the threshold", () => {
    expect(r("HG", "2026-12-02")).toMatchObject({ demandMinutes: 70, availableMinutes: 0, gapMinutes: 70, isGap: true });
    expect(persistentGaps(rows, 1)).toEqual([expect.objectContaining({ groupId: "HG", gapDays: 1, skill: "cleaning" })]);
    expect(persistentGaps(rows, 2)).toEqual([]);
  });
});

const RATES: PayRate[] = [
  { id: "default-turnover", personId: null, propertyId: null, jobKind: "turnover", basis: "per_job", amount: 100, effectiveFrom: null, effectiveTo: null },
  { id: "A-hourly", personId: "A", propertyId: null, jobKind: null, basis: "hourly", amount: 25, effectiveFrom: null, effectiveTo: null },
  { id: "A-P1-turnover", personId: "A", propertyId: "P1", jobKind: "turnover", basis: "per_job", amount: 120, effectiveFrom: null, effectiveTo: null },
  { id: "maint-hourly", personId: null, propertyId: null, jobKind: "maintenance", basis: "hourly", amount: 30, effectiveFrom: null, effectiveTo: null },
  { id: "maint-old", personId: null, propertyId: null, jobKind: "maintenance", basis: "hourly", amount: 99, effectiveFrom: null, effectiveTo: "2026-01-31" },
];
const t = (iso: string) => new Date(iso);
const JOBS: WorkedJob[] = [
  { id: "J1", title: "Turnover P1", personId: "A", propertyId: "P1", kind: "turnover", day: "2026-12-01", estimatedMinutes: 180, checkedInAt: t("2026-12-01T15:00:00Z"), checkedOutAt: t("2026-12-01T18:30:00Z"), payAmount: null },
  { id: "J2", title: "Fix sink P2", personId: "B", propertyId: "P2", kind: "maintenance", day: "2026-12-01", estimatedMinutes: 90, checkedInAt: null, checkedOutAt: null, payAmount: null },
  { id: "J3", title: "Inspect P2", personId: "A", propertyId: "P2", kind: "inspection", day: "2026-12-02", estimatedMinutes: 30, checkedInAt: t("2026-12-02T15:00:00Z"), checkedOutAt: t("2026-12-02T16:00:00Z"), payAmount: null },
  { id: "J4", title: "Turnover P1 (unassigned)", personId: null, propertyId: "P1", kind: "turnover", day: "2026-12-03", estimatedMinutes: 180, checkedInAt: null, checkedOutAt: null, payAmount: null },
  { id: "J5", title: "Odd job P1", personId: "B", propertyId: "P1", kind: "other", day: "2026-12-03", estimatedMinutes: 30, checkedInAt: null, checkedOutAt: null, payAmount: null },
  { id: "J6", title: "Flat-fee job", personId: "B", propertyId: "P2", kind: "other", day: "2026-11-30", estimatedMinutes: 60, checkedInAt: null, checkedOutAt: null, payAmount: 55 },
];

describe("pay rates", () => {
  it("picks the most specific rate", () => {
    expect(resolveRate(RATES, { personId: "A", propertyId: "P1", jobKind: "turnover", date: "2026-12-01" })?.id).toBe("A-P1-turnover");
    expect(resolveRate(RATES, { personId: "A", propertyId: "P2", jobKind: "turnover", date: "2026-12-01" })?.id).toBe("A-hourly");
    expect(resolveRate(RATES, { personId: "C", propertyId: "P2", jobKind: "turnover", date: "2026-12-01" })?.id).toBe("default-turnover");
    expect(resolveRate(RATES, { personId: "B", propertyId: "P2", jobKind: "maintenance", date: "2026-12-01" })?.id).toBe("maint-hourly");
    expect(resolveRate(RATES, { personId: "B", propertyId: "P2", jobKind: "other", date: "2026-12-01" })).toBeNull();
  });

  it("matches a rate set for a work category", () => {
    const rates: PayRate[] = [...RATES, { id: "pool", personId: null, propertyId: null, jobKind: null, categoryId: "cat-pool", basis: "per_job", amount: 70, effectiveFrom: null, effectiveTo: null }];
    expect(resolveRate(rates, { personId: "B", propertyId: "P2", jobKind: "other", categoryId: "cat-pool", date: "2026-12-01" })?.id).toBe("pool");
    expect(resolveRate(rates, { personId: "B", propertyId: "P2", jobKind: "other", categoryId: "cat-other", date: "2026-12-01" })).toBeNull();
  });

  it("prices a job per job, by the hour (actual or estimated time), or by its own fixed amount", () => {
    expect(jobPay(JOBS[0]!, RATES)).toMatchObject({ minutes: 210, minutesSource: "actual", amount: 120, basis: "per_job" });
    expect(jobPay(JOBS[1]!, RATES)).toMatchObject({ minutes: 90, minutesSource: "estimated", amount: 45, basis: "hourly" });
    expect(jobPay(JOBS[2]!, RATES)).toMatchObject({ minutes: 60, amount: 25 });
    expect(jobPay(JOBS[5]!, RATES)).toMatchObject({ amount: 55, basis: "job_amount" });
  });
});

describe("payroll and labor cost", () => {
  it("adds up each person's jobs and lists what needs a look", () => {
    const { lines, exceptions } = buildPayroll(JOBS, RATES, { longJobFactor: 1.5 });
    expect(lines.find((l) => l.personId === "A")).toMatchObject({ jobs: 2, minutes: 270, amount: 145 });
    expect(lines.find((l) => l.personId === "B")).toMatchObject({ jobs: 3, minutes: 180, amount: 100 });
    expect(exceptions.map((e) => `${e.jobId}:${e.kind}`).sort()).toEqual([
      "J2:no_check_out", "J3:long_job", "J4:no_person", "J5:no_check_out", "J5:no_rate", "J6:no_check_out",
    ]);
  });

  it("pays day-clock people for clocked hours (time between jobs included), not per job", () => {
    const rates: PayRate[] = [
      ...RATES,
      { id: "cat-maint", personId: null, propertyId: null, jobKind: null, categoryId: "maint", basis: "hourly", amount: 30, effectiveFrom: null, effectiveTo: null },
    ];
    const shifts = [
      { id: "S1", personId: "B", day: "2026-12-01", startedAt: t("2026-12-01T13:00:00Z"), endedAt: t("2026-12-01T21:00:00Z") }, // 8 h
      { id: "S2", personId: "B", day: "2026-12-02", startedAt: t("2026-12-02T13:00:00Z"), endedAt: t("2026-12-02T17:30:00Z") }, // 4.5 h
      { id: "S3", personId: "B", day: "2026-12-03", startedAt: t("2026-12-03T13:00:00Z"), endedAt: null }, // forgot to clock out
      { id: "S4", personId: "A", day: "2026-12-01", startedAt: t("2026-12-01T13:00:00Z"), endedAt: t("2026-12-01T14:00:00Z") }, // A is not on the day clock
    ];
    const { lines, exceptions } = buildPayroll(JOBS, rates, { longJobFactor: 1.5 }, { people: new Set(["B"]), shifts, categories: new Map([["B", ["no-rate-cat", "maint"]]]) });
    const b = lines.find((l) => l.personId === "B")!;
    expect(b).toMatchObject({ basis: "day_clock", jobs: 3, minutes: 750, amount: 375, shiftIds: ["S1", "S2"] });
    expect(b.jobIds.sort()).toEqual(["J2", "J5", "J6"]); // listed, not paid again (the $55 flat fee included)
    expect(lines.find((l) => l.personId === "A")).toMatchObject({ basis: "jobs", amount: 145, shiftIds: [] });
    // B's job problems no longer matter for pay; the open shift does.
    expect(exceptions.map((e) => `${e.jobId ?? e.shiftId}:${e.kind}`).sort()).toEqual(["J3:long_job", "J4:no_person", "S3:open_shift"]);
  });

  it("flags day-clock people with no hourly rate or no clocked hours", () => {
    const one = buildPayroll(JOBS, RATES, { longJobFactor: 1.5 }, {
      people: new Set(["B"]),
      shifts: [{ id: "S1", personId: "B", day: "2026-12-01", startedAt: t("2026-12-01T13:00:00Z"), endedAt: t("2026-12-01T15:00:00Z") }],
    });
    expect(one.lines.find((l) => l.personId === "B")).toMatchObject({ minutes: 120, amount: 0 });
    expect(one.exceptions.filter((e) => e.personId === "B").map((e) => e.kind)).toEqual(["no_hourly_rate"]);
    const none = buildPayroll(JOBS, RATES, { longJobFactor: 1.5 }, { people: new Set(["B"]), shifts: [] });
    expect(none.exceptions.filter((e) => e.personId === "B").map((e) => e.kind)).toEqual(["no_clocked_hours"]);
  });

  it("reconciles labor cost per property per month with completed jobs × rates", () => {
    const rows = laborCostByPropertyMonth(JOBS, RATES);
    const p1 = rows.find((r) => r.propertyId === "P1" && r.month === "2026-12")!;
    const p2dec = rows.find((r) => r.propertyId === "P2" && r.month === "2026-12")!;
    const p2nov = rows.find((r) => r.propertyId === "P2" && r.month === "2026-11")!;
    expect(p1).toMatchObject({ jobs: 3, amount: 220, unpriced: 1 }); // 120 + 100 (default turnover rate) + J5 unpriced
    expect(p2dec).toMatchObject({ jobs: 2, amount: 70 }); // 45 + 25
    expect(p2nov).toMatchObject({ jobs: 1, amount: 55 });
  });

  it("writes CSV safely", () => {
    expect(toCsv([["Name", "Amount"], ["O'Neil, Pat", 12.5], ["=HYPERLINK(\"x\")", null]]))
      .toBe('Name,Amount\r\n"O\'Neil, Pat",12.5\r\n"\'=HYPERLINK(""x"")",\r\n');
  });
});
