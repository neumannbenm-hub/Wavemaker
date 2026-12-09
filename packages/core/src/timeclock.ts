/**
 * Time clocks: the day clock (shifts) and the project clock (time on each job or
 * work order), turned into a daily summary and one CSV for charging properties.
 *
 *  - Paid time is the day clock. Project time inside it is charged to the
 *    property at the category's charge rate (or that property's own rate).
 *  - "Between jobs" is day-clock time not on any project: driving, pickups and
 *    the like. It is company time, never charged.
 *  - Each block of project time can be rounded up (a setting), only when charging.
 */
import { localDate } from "./time";
import { toCsv } from "./workforce";

export interface ClockShift { id: string; personId: string; personName: string; startedAt: Date; endedAt: Date | null; source: string; note: string }
export interface ClockEntry {
  id: string; personId: string; personName: string; propertyId: string; propertyName: string; timezone: string;
  workType: "job" | "work_order"; workId: string; workTitle: string; unitName: string | null;
  categoryId: string | null; categoryName: string; billable: boolean;
  startedAt: Date; endedAt: Date | null; source: string; note: string;
}
export interface ClockPart { propertyName: string; timezone: string; workTitle: string; name: string; quantity: number; unit: string; cost: number | null; source: string; at: Date }
export interface BillRate { categoryId: string; propertyId: string | null; hourlyRate: number }

const MIN = 60_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
export const minutesBetween = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / MIN));

/** The property's own rate for this category, else the rate for every property, else none. */
export function billRateFor(rates: BillRate[], categoryId: string | null, propertyId: string): number | null {
  if (!categoryId) return null;
  const own = rates.find((r) => r.categoryId === categoryId && r.propertyId === propertyId);
  const all = rates.find((r) => r.categoryId === categoryId && r.propertyId === null);
  return (own ?? all)?.hourlyRate ?? null;
}

export function roundUp(minutes: number, step: number): number {
  if (minutes <= 0) return 0;
  const s = Math.max(1, Math.floor(step));
  return Math.ceil(minutes / s) * s;
}

/** What one block of project time charges. */
export function chargeFor(e: ClockEntry, rates: BillRate[], roundUpMinutes: number, now: Date) {
  const minutes = minutesBetween(e.startedAt, e.endedAt ?? now);
  const rate = e.billable ? billRateFor(rates, e.categoryId, e.propertyId) : null;
  const billableMinutes = e.billable && rate !== null ? roundUp(minutes, roundUpMinutes) : 0;
  return { minutes, rate, billableMinutes, charge: rate === null ? 0 : round2((billableMinutes / 60) * rate) };
}

/** Minutes of [start, end) covered by the given intervals (overlaps counted once). */
export function coveredMinutes(start: Date, end: Date, intervals: { start: Date; end: Date }[]): number {
  const clipped = intervals
    .map((i) => ({ s: Math.max(i.start.getTime(), start.getTime()), e: Math.min(i.end.getTime(), end.getTime()) }))
    .filter((i) => i.e > i.s)
    .sort((a, b) => a.s - b.s);
  let total = 0; let curS = -1; let curE = -1;
  for (const i of clipped) {
    if (i.s > curE) { if (curE > curS) total += curE - curS; curS = i.s; curE = i.e; }
    else curE = Math.max(curE, i.e);
  }
  if (curE > curS) total += curE - curS;
  return Math.round(total / MIN);
}

export interface DaySummary {
  personId: string; personName: string; day: string;
  clockedMinutes: number; projectMinutes: number; betweenMinutes: number;
  /** Project time outside any day clock (shouldn't happen; flagged). */
  outsideMinutes: number;
  stillClockedIn: boolean;
}

/** Per person per day (company time zone): time clocked, on projects, and between jobs. */
export function daySummaries(shifts: ClockShift[], entries: ClockEntry[], tz: string, now: Date): DaySummary[] {
  const out = new Map<string, DaySummary>();
  const get = (personId: string, personName: string, day: string) => {
    const k = `${personId}|${day}`;
    const v = out.get(k) ?? { personId, personName, day, clockedMinutes: 0, projectMinutes: 0, betweenMinutes: 0, outsideMinutes: 0, stillClockedIn: false };
    out.set(k, v);
    return v;
  };
  const iv = (e: ClockEntry) => ({ start: e.startedAt, end: e.endedAt ?? now });
  for (const s of shifts) {
    const end = s.endedAt ?? now;
    const d = get(s.personId, s.personName, localDate(s.startedAt, tz));
    const clocked = minutesBetween(s.startedAt, end);
    const onProjects = coveredMinutes(s.startedAt, end, entries.filter((e) => e.personId === s.personId).map(iv));
    d.clockedMinutes += clocked;
    d.projectMinutes += onProjects;
    d.betweenMinutes += Math.max(0, clocked - onProjects);
    if (!s.endedAt) d.stillClockedIn = true;
  }
  for (const e of entries) {
    const total = minutesBetween(e.startedAt, e.endedAt ?? now);
    const inside = shifts.filter((s) => s.personId === e.personId)
      .reduce((n, s) => n + coveredMinutes(s.startedAt, s.endedAt ?? now, [iv(e)]), 0);
    if (total - inside > 0) get(e.personId, e.personName, localDate(e.startedAt, tz)).outsideMinutes += total - inside;
  }
  return [...out.values()].sort((a, b) => b.day.localeCompare(a.day) || a.personName.localeCompare(b.personName));
}

const stamp = (d: Date | null, tz: string) =>
  d ? new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).replace(",", "") : "";

export const TIMECLOCK_CSV_HEADER = [
  "Type", "Date", "Person", "Property (charge to)", "Unit", "Work", "Category", "Started", "Ended",
  "Minutes", "Billable minutes", "Charge rate", "Labor charge", "Part or material", "Quantity", "Part cost", "Note",
];

/**
 * One CSV with everything: each day clock (Shift), each block of project time (Project),
 * the time between jobs per day (Between jobs), and parts used on work orders (Part).
 */
export function timeClockCsv(input: {
  shifts: ClockShift[]; entries: ClockEntry[]; parts: ClockPart[]; rates: BillRate[];
  roundUpMinutes: number; tz: string; now: Date;
}): string {
  const { shifts, entries, parts, rates, roundUpMinutes, tz, now } = input;
  type Row = { sortKey: string; cells: (string | number | null)[] };
  const rows: Row[] = [];
  for (const s of shifts) {
    const end = s.endedAt ?? now;
    const day = localDate(s.startedAt, tz);
    const notes = [!s.endedAt ? "still clocked in" : "", s.source === "auto" ? "clocked in automatically when a project started" : "", s.source === "manager" ? `changed by a manager: ${s.note}` : ""].filter(Boolean).join("; ");
    rows.push({ sortKey: `${day}|${s.personName}|0|${s.startedAt.toISOString()}`, cells: ["Shift", day, s.personName, "", "", "", "", stamp(s.startedAt, tz), stamp(s.endedAt, tz), minutesBetween(s.startedAt, end), null, null, null, null, null, null, notes] });
  }
  for (const d of daySummaries(shifts, entries, tz, now)) {
    if (d.betweenMinutes > 0) rows.push({ sortKey: `${d.day}|${d.personName}|2|`, cells: ["Between jobs", d.day, d.personName, "", "", "", "", "", "", d.betweenMinutes, 0, null, 0, null, null, null, "driving, pickups and other time between jobs (company time)"] });
    if (d.outsideMinutes > 0) rows.push({ sortKey: `${d.day}|${d.personName}|3|`, cells: ["Check", d.day, d.personName, "", "", "", "", "", "", d.outsideMinutes, null, null, null, null, null, null, "project time outside the day clock: check the clock-in and clock-out"] });
  }
  for (const e of entries) {
    const c = chargeFor(e, rates, roundUpMinutes, now);
    const day = localDate(e.startedAt, e.timezone);
    const notes = [
      !e.endedAt ? "still running" : "",
      !e.billable ? "not billable (company time)" : c.rate === null ? "no charge rate set for this category" : "",
      e.source === "manager" ? `changed by a manager: ${e.note}` : "",
    ].filter(Boolean).join("; ");
    rows.push({ sortKey: `${day}|${e.personName}|1|${e.startedAt.toISOString()}`, cells: [
      "Project", day, e.personName, e.propertyName, e.unitName ?? "", `${e.workType === "work_order" ? "Work order" : "Job"}: ${e.workTitle}`, e.categoryName,
      stamp(e.startedAt, e.timezone), stamp(e.endedAt, e.timezone), c.minutes, c.billableMinutes, c.rate, c.charge, null, null, null, notes,
    ] });
  }
  for (const p of parts) {
    const day = localDate(p.at, p.timezone);
    rows.push({ sortKey: `${day}|~|4|${p.at.toISOString()}`, cells: [
      "Part", day, "", p.propertyName, "", `Work order: ${p.workTitle}`, "", "", "", null, null, null, null, p.name, `${p.quantity} ${p.unit}`, p.cost, p.source === "stock" ? "from stock" : "bought for the job",
    ] });
  }
  rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  return toCsv([TIMECLOCK_CSV_HEADER, ...rows.map((r) => r.cells)]);
}
