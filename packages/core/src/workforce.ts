/**
 * Workforce planning: labor forecast, staffing vs demand, pay and payroll.
 * Pure functions; the web app and worker load the data and call these.
 * Every standard, rate and threshold comes from settings, never from code.
 */
import { zonedTimeToUtc } from "./time";

// ---------------------------------------------------------------------------
// Demand (labor forecast)
// ---------------------------------------------------------------------------

export interface DemandJob {
  propertyId: string;
  day: string; // local YYYY-MM-DD at the property
  minutes: number;
  kind: string;
  requiredSkills: string[];
  status: string;
  /** The skill its work category needs (Settings → Work categories). */
  skill?: string | null;
}

export interface HotelStay {
  propertyId: string;
  roomType: string | null;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  status: string;
}

export interface LaborStandard {
  propertyId: string | null; // null = applies to every property
  jobKind: string; // e.g. "hk_room"
  roomType: string | null; // null = any room type
  cleanType: "departure" | "stayover" | null; // hotels only
  minutes: number;
}

export interface DemandRow {
  propertyId: string;
  day: string;
  minutes: number;
  jobs: number;
  departures: number;
  stayovers: number;
  bySkill: Record<string, number>;
}

/** Job kind → skill it needs, when the job doesn't list skills itself (a setting). */
export type KindSkills = Record<string, string | null>;

const CANCELLED_JOB = new Set(["cancelled"]);
const NOT_STAYING = new Set(["cancelled", "no_show", "owner_block", "blocked"]);

/** The most specific standard for a hotel room clean (property + room type beats a general one). */
export function findStandard(standards: LaborStandard[], q: { propertyId: string; jobKind: string; roomType: string | null; cleanType: "departure" | "stayover" }): LaborStandard | null {
  let best: LaborStandard | null = null;
  let bestScore = -1;
  for (const s of standards) {
    if (s.jobKind !== q.jobKind) continue;
    if (s.cleanType !== null && s.cleanType !== q.cleanType) continue;
    if (s.propertyId !== null && s.propertyId !== q.propertyId) continue;
    if (s.roomType !== null && s.roomType !== q.roomType) continue;
    const score = (s.propertyId ? 4 : 0) + (s.roomType ? 2 : 0) + (s.cleanType ? 1 : 0);
    if (score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return best;
}

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dayRange(from: string, days: number): string[] {
  return Array.from({ length: days }, (_, i) => addDays(from, i));
}

/**
 * Forecast labor minutes per property per day.
 * - Scheduled jobs (turnovers, inspections, maintenance, projects…) count at their estimated minutes.
 * - Hotel rooms count from bookings: a departure clean on the check-out day, a stayover clean on
 *   each night in between, at the standard minutes for that room type. Once a hotel has room-clean
 *   jobs for a day (Phase 5), those jobs are used instead, so nothing is counted twice.
 */
export function forecastDemand(input: {
  days: string[];
  jobs: DemandJob[];
  stays: HotelStay[];
  standards: LaborStandard[];
  kindSkills: KindSkills;
}): DemandRow[] {
  const inRange = new Set(input.days);
  const rows = new Map<string, DemandRow>();
  const row = (propertyId: string, day: string) => {
    const k = `${propertyId}|${day}`;
    let r = rows.get(k);
    if (!r) {
      r = { propertyId, day, minutes: 0, jobs: 0, departures: 0, stayovers: 0, bySkill: {} };
      rows.set(k, r);
    }
    return r;
  };
  const addSkill = (r: DemandRow, skill: string | null | undefined, minutes: number) => {
    const s = skill || "general";
    r.bySkill[s] = (r.bySkill[s] ?? 0) + minutes;
  };

  const roomJobDays = new Set<string>();
  for (const j of input.jobs) {
    if (!inRange.has(j.day) || CANCELLED_JOB.has(j.status)) continue;
    const r = row(j.propertyId, j.day);
    r.minutes += j.minutes;
    r.jobs += 1;
    addSkill(r, j.requiredSkills[0] ?? j.skill ?? input.kindSkills[j.kind], j.minutes);
    if (j.kind === "hk_room") roomJobDays.add(`${j.propertyId}|${j.day}`);
  }

  for (const s of input.stays) {
    if (NOT_STAYING.has(s.status)) continue;
    for (const day of input.days) {
      if (roomJobDays.has(`${s.propertyId}|${day}`)) continue;
      const cleanType = day === s.checkOut ? "departure" : s.checkIn < day && day < s.checkOut ? "stayover" : null;
      if (!cleanType) continue;
      const std = findStandard(input.standards, { propertyId: s.propertyId, jobKind: "hk_room", roomType: s.roomType, cleanType });
      if (!std) continue;
      const r = row(s.propertyId, day);
      r.minutes += std.minutes;
      if (cleanType === "departure") r.departures += 1;
      else r.stayovers += 1;
      addSkill(r, input.kindSkills.hk_room, std.minutes);
    }
  }
  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day) || a.propertyId.localeCompare(b.propertyId));
}

// ---------------------------------------------------------------------------
// Supply (available hours)
// ---------------------------------------------------------------------------

export interface WeeklyRule { weekday: number; start: string; end: string; effectiveFrom?: string | null; effectiveTo?: string | null }
export interface Absence { start: Date; end: Date }

/** Minutes a person is available on a local day: weekly availability minus approved time off. */
export function availableMinutesOn(day: string, tz: string, rules: WeeklyRule[], timeOff: Absence[]): number {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  let total = 0;
  for (const r of rules) {
    if (r.weekday !== weekday) continue;
    if (r.effectiveFrom && day < r.effectiveFrom) continue;
    if (r.effectiveTo && day > r.effectiveTo) continue;
    const s = zonedTimeToUtc(day, r.start.slice(0, 5), tz).getTime();
    const e = zonedTimeToUtc(day, r.end.slice(0, 5), tz).getTime();
    if (e <= s) continue;
    let minutes = (e - s) / 60_000;
    for (const t of timeOff) {
      const o0 = Math.max(s, t.start.getTime());
      const o1 = Math.min(e, t.end.getTime());
      if (o1 > o0) minutes -= (o1 - o0) / 60_000;
    }
    total += Math.max(0, minutes);
  }
  return Math.round(total);
}

// ---------------------------------------------------------------------------
// Coverage (staffing vs demand)
// ---------------------------------------------------------------------------

export interface SupplyPerson {
  id: string;
  skills: string[];
  /** Areas (property groups) this person can work in. Their hours are split evenly between them. */
  groups: string[];
  minutesByDay: Record<string, number>;
}

export interface CoverageSettings {
  /** Share of available hours that can realistically be scheduled (e.g. 0.85 leaves room for travel). */
  targetUtilization: number;
  /** A shortfall smaller than this (minutes) is not flagged. */
  gapThresholdMinutes: number;
}

export interface CoverageRow {
  groupId: string;
  day: string;
  demandMinutes: number;
  availableMinutes: number;
  capacityMinutes: number;
  gapMinutes: number; // demand - capacity (positive = short)
  isGap: boolean;
  skills: { skill: string; demandMinutes: number; capacityMinutes: number; gapMinutes: number }[];
}

export function coverage(input: {
  days: string[];
  groups: string[];
  demand: DemandRow[];
  groupOf: Record<string, string>; // propertyId → groupId
  people: SupplyPerson[];
  settings: CoverageSettings;
}): CoverageRow[] {
  const out: CoverageRow[] = [];
  for (const groupId of input.groups) {
    for (const day of input.days) {
      const dem = input.demand.filter((d) => d.day === day && input.groupOf[d.propertyId] === groupId);
      const demandMinutes = dem.reduce((a, d) => a + d.minutes, 0);
      const demandBySkill: Record<string, number> = {};
      for (const d of dem) for (const [s, m] of Object.entries(d.bySkill)) demandBySkill[s] = (demandBySkill[s] ?? 0) + m;

      let available = 0;
      const supplyBySkill: Record<string, number> = {};
      for (const p of input.people) {
        if (!p.groups.includes(groupId)) continue;
        const share = (p.minutesByDay[day] ?? 0) / p.groups.length;
        available += share;
        for (const s of p.skills) supplyBySkill[s] = (supplyBySkill[s] ?? 0) + share;
      }
      const u = input.settings.targetUtilization;
      const capacity = available * u;
      const gap = demandMinutes - capacity;
      out.push({
        groupId, day,
        demandMinutes: Math.round(demandMinutes),
        availableMinutes: Math.round(available),
        capacityMinutes: Math.round(capacity),
        gapMinutes: Math.round(gap),
        isGap: demandMinutes > 0 && gap > input.settings.gapThresholdMinutes,
        skills: Object.keys(demandBySkill).sort().map((skill) => {
          const cap = skill === "general" ? capacity : (supplyBySkill[skill] ?? 0) * u;
          return { skill, demandMinutes: Math.round(demandBySkill[skill]!), capacityMinutes: Math.round(cap), gapMinutes: Math.round(demandBySkill[skill]! - cap) };
        }),
      });
    }
  }
  return out;
}

/** Areas with a gap on at least `minDays` days: a sign to hire. */
export function persistentGaps(rows: CoverageRow[], minDays: number) {
  const byGroup = new Map<string, CoverageRow[]>();
  for (const r of rows) if (r.isGap) byGroup.set(r.groupId, [...(byGroup.get(r.groupId) ?? []), r]);
  return [...byGroup.entries()]
    .filter(([, list]) => list.length >= minDays)
    .map(([groupId, list]) => {
      const skillShort: Record<string, number> = {};
      for (const r of list) for (const s of r.skills) if (s.gapMinutes > 0) skillShort[s.skill] = (skillShort[s.skill] ?? 0) + s.gapMinutes;
      const topSkill = Object.entries(skillShort).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "general";
      return { groupId, gapDays: list.length, shortMinutes: list.reduce((a, r) => a + r.gapMinutes, 0), skill: topSkill, days: list.map((r) => r.day) };
    });
}

// ---------------------------------------------------------------------------
// Pay
// ---------------------------------------------------------------------------

export interface PayRate {
  id: string;
  personId: string | null;
  propertyId: string | null;
  jobKind: string | null;
  categoryId?: string | null;
  basis: "hourly" | "per_job";
  amount: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
}

/** The most specific rate: person beats category/job type beats property; newer beats older. */
export function resolveRate(rates: PayRate[], q: { personId: string | null; propertyId: string; jobKind: string; categoryId?: string | null; date: string }): PayRate | null {
  let best: PayRate | null = null;
  let bestScore = -1;
  for (const r of rates) {
    if (r.personId && r.personId !== q.personId) continue;
    if (r.propertyId && r.propertyId !== q.propertyId) continue;
    if (r.jobKind && r.jobKind !== q.jobKind) continue;
    if (r.categoryId && r.categoryId !== q.categoryId) continue;
    if (r.effectiveFrom && q.date < r.effectiveFrom) continue;
    if (r.effectiveTo && q.date > r.effectiveTo) continue;
    const score = (r.personId ? 4 : 0) + (r.jobKind || r.categoryId ? 2 : 0) + (r.propertyId ? 1 : 0);
    if (score > bestScore || (score === bestScore && (r.effectiveFrom ?? "") > (best?.effectiveFrom ?? ""))) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

export interface WorkedJob {
  id: string;
  title: string;
  personId: string | null;
  propertyId: string;
  kind: string;
  categoryId?: string | null;
  day: string; // local completion day
  estimatedMinutes: number;
  checkedInAt: Date | null;
  checkedOutAt: Date | null;
  payAmount: number | null; // a fixed amount set on the job overrides rates
  workedMinutes?: number | null; // time on task from start/pause/finish (hotel rooms); preferred when present
}

export interface JobPay {
  jobId: string;
  minutes: number;
  minutesSource: "actual" | "estimated";
  amount: number | null;
  basis: "job_amount" | "per_job" | "hourly" | "no_rate";
  rateId: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Hours worked and pay for one completed job. */
export function jobPay(job: WorkedJob, rates: PayRate[]): JobPay {
  const span = job.checkedInAt && job.checkedOutAt ? Math.max(0, Math.round((job.checkedOutAt.getTime() - job.checkedInAt.getTime()) / 60_000)) : null;
  // Time actually worked (pauses left out) beats the start-to-finish span.
  const actual = typeof job.workedMinutes === "number" ? Math.max(0, Math.round(job.workedMinutes)) : span;
  const minutes = actual ?? job.estimatedMinutes;
  const base = { jobId: job.id, minutes, minutesSource: actual === null ? "estimated" as const : "actual" as const };
  if (job.payAmount !== null) return { ...base, amount: round2(job.payAmount), basis: "job_amount", rateId: null };
  const rate = resolveRate(rates, { personId: job.personId, propertyId: job.propertyId, jobKind: job.kind, categoryId: job.categoryId, date: job.day });
  if (!rate) return { ...base, amount: null, basis: "no_rate", rateId: null };
  const amount = rate.basis === "per_job" ? rate.amount : (rate.amount * minutes) / 60;
  return { ...base, amount: round2(amount), basis: rate.basis, rateId: rate.id };
}

export interface PayrollException {
  jobId?: string;
  shiftId?: string;
  personId: string | null;
  kind: "no_rate" | "no_check_out" | "long_job" | "no_person" | "open_shift" | "no_hourly_rate" | "no_clocked_hours";
  message: string;
}

/** A day-clock shift for payroll; `day` is the local day it started. */
export interface PayShift { id: string; personId: string; day: string; startedAt: Date; endedAt: Date | null }

export interface PayrollLine {
  personId: string;
  jobs: number;
  minutes: number;
  amount: number;
  jobIds: string[];
  /** "day_clock": paid for clocked hours (shifts), not per job. */
  basis: "jobs" | "day_clock";
  shiftIds: string[];
}

/**
 * Payroll for a period: one line per person, plus anything a manager should look at first.
 * People on the day clock (`clock.people`) are paid for their clocked hours at their hourly
 * rate, so time between jobs is paid; their jobs are listed but not paid again. The rate is
 * their own hourly rate, else the hourly rate for the kind of work they did most that has one
 * (`clock.categories`, most worked first), e.g. the maintenance rate for a maintenance tech.
 */
export function buildPayroll(
  jobs: WorkedJob[],
  rates: PayRate[],
  opts: { longJobFactor: number },
  clock: { people: Set<string>; shifts: PayShift[]; categories?: Map<string, string[]> } = { people: new Set(), shifts: [] },
) {
  const lines = new Map<string, PayrollLine>();
  const exceptions: PayrollException[] = [];
  const pays: JobPay[] = [];
  const lineFor = (personId: string) => {
    const l = lines.get(personId) ?? { personId, jobs: 0, minutes: 0, amount: 0, jobIds: [], basis: clock.people.has(personId) ? "day_clock" as const : "jobs" as const, shiftIds: [] };
    lines.set(personId, l);
    return l;
  };
  for (const j of jobs) {
    const pay = jobPay(j, rates);
    pays.push(pay);
    if (!j.personId) {
      exceptions.push({ jobId: j.id, personId: null, kind: "no_person", message: `${j.title}: finished but nobody is assigned.` });
      continue;
    }
    const l = lineFor(j.personId);
    l.jobs += 1;
    l.jobIds.push(j.id);
    if (l.basis === "day_clock") continue; // paid from the day clock below
    if (pay.basis === "no_rate") exceptions.push({ jobId: j.id, personId: j.personId, kind: "no_rate", message: `${j.title}: no pay rate applies.` });
    if (pay.minutesSource === "estimated") exceptions.push({ jobId: j.id, personId: j.personId, kind: "no_check_out", message: `${j.title}: no check-in/out times, so the estimated ${j.estimatedMinutes} minutes were used.` });
    if (pay.minutesSource === "actual" && j.estimatedMinutes > 0 && pay.minutes > j.estimatedMinutes * opts.longJobFactor) {
      exceptions.push({ jobId: j.id, personId: j.personId, kind: "long_job", message: `${j.title}: took ${pay.minutes} minutes against an estimate of ${j.estimatedMinutes}.` });
    }
    l.minutes += pay.minutes;
    l.amount = round2(l.amount + (pay.amount ?? 0));
  }
  const noRateFlagged = new Set<string>();
  for (const sh of [...clock.shifts].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    if (!clock.people.has(sh.personId)) continue;
    if (!sh.endedAt) {
      exceptions.push({ shiftId: sh.id, personId: sh.personId, kind: "open_shift", message: `Clocked in on ${sh.day} but never clocked out, so that day is not paid until the time is fixed.` });
      lineFor(sh.personId);
      continue;
    }
    const minutes = Math.max(0, Math.round((sh.endedAt.getTime() - sh.startedAt.getTime()) / 60_000));
    const hourly = (categoryId: string | null) => {
      const r = resolveRate(rates, { personId: sh.personId, propertyId: "", jobKind: "", categoryId, date: sh.day });
      return r?.basis === "hourly" ? r : null;
    };
    const rate = hourly(null) ?? (clock.categories?.get(sh.personId) ?? []).map(hourly).find((r) => r) ?? null;
    const l = lineFor(sh.personId);
    l.minutes += minutes;
    l.shiftIds.push(sh.id);
    if (rate) l.amount = round2(l.amount + (rate.amount * minutes) / 60);
    else if (!noRateFlagged.has(sh.personId)) {
      noRateFlagged.add(sh.personId);
      exceptions.push({ shiftId: sh.id, personId: sh.personId, kind: "no_hourly_rate", message: "On the day clock but has no hourly pay rate that covers all their work, so clocked hours are paid $0." });
    }
  }
  for (const l of lines.values()) {
    if (l.basis === "day_clock" && l.shiftIds.length === 0 && l.jobs > 0) {
      exceptions.push({ jobId: l.jobIds[0], personId: l.personId, kind: "no_clocked_hours", message: `On the day clock but has ${l.jobs} finished ${l.jobs === 1 ? "job" : "jobs"} and no clocked hours in this period.` });
    }
  }
  return { lines: [...lines.values()], exceptions, pays };
}

/** Labor cost per property per month (YYYY-MM), from completed jobs × rates. */
export function laborCostByPropertyMonth(jobs: WorkedJob[], rates: PayRate[]) {
  const out = new Map<string, { propertyId: string; month: string; jobs: number; minutes: number; amount: number; unpriced: number }>();
  for (const j of jobs) {
    const pay = jobPay(j, rates);
    const month = j.day.slice(0, 7);
    const k = `${j.propertyId}|${month}`;
    const r = out.get(k) ?? { propertyId: j.propertyId, month, jobs: 0, minutes: 0, amount: 0, unpriced: 0 };
    r.jobs += 1;
    r.minutes += pay.minutes;
    if (pay.amount === null) r.unpriced += 1;
    else r.amount = round2(r.amount + pay.amount);
    out.set(k, r);
  }
  return [...out.values()];
}

/** CSV with quoting; formula-looking cells are prefixed so spreadsheets don't run them. */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    if (v === null) return "";
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export interface HoursRow { personId: string; day: string; propertyId: string; minutes: number; jobs: number; estimated: number }

/** Hours by person, day and property (for a payroll provider's hours import). "estimated" counts jobs without real times. */
export function hoursByDay(jobs: WorkedJob[], rates: PayRate[]): HoursRow[] {
  const rows = new Map<string, HoursRow>();
  for (const j of jobs) {
    if (!j.personId) continue;
    const pay = jobPay(j, rates);
    const k = `${j.personId}|${j.day}|${j.propertyId}`;
    const r = rows.get(k) ?? { personId: j.personId, day: j.day, propertyId: j.propertyId, minutes: 0, jobs: 0, estimated: 0 };
    r.minutes += pay.minutes;
    r.jobs += 1;
    if (pay.minutesSource === "estimated") r.estimated += 1;
    rows.set(k, r);
  }
  return [...rows.values()].sort((a, b) => a.personId.localeCompare(b.personId) || a.day.localeCompare(b.day) || a.propertyId.localeCompare(b.propertyId));
}
