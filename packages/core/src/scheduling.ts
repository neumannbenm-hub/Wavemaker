/**
 * Live checks when a job is assigned to someone: overlapping jobs, travel
 * time between properties, availability, time off, skills, and whether the
 * job fits its window. All limits come from settings, never hard-coded.
 */
import { localDate, tzOffsetMinutes } from "./time";

export interface GeoPoint { lat: number; lng: number }

export interface SchedJob {
  id: string;
  title: string;
  propertyName: string;
  start: Date; // planned start
  minutes: number; // planned length
  windowStart: Date;
  windowEnd: Date;
  location: GeoPoint | null;
  requiredSkills: string[];
  timezone: string;
}

export interface SchedPerson {
  id: string;
  name: string;
  skills: string[];
}

export interface AvailabilityRule { weekday: number; start: string; end: string; effectiveFrom?: string | null; effectiveTo?: string | null }
export interface TimeOff { start: Date; end: Date; status: "requested" | "approved" | "denied" | "cancelled" }

export interface SchedSettings {
  travelBufferMinutes: number;
  travelSpeedMph: number;
  roadFactor: number;
}

export type ConflictKind = "overlap" | "travel" | "unavailable" | "time_off" | "time_off_requested" | "skills" | "window";

export interface Conflict {
  kind: ConflictKind;
  severity: "block" | "warn";
  message: string;
  otherJobId?: string;
}

const end = (j: { start: Date; minutes: number }) => new Date(j.start.getTime() + j.minutes * 60_000);
const overlaps = (a0: Date, a1: Date, b0: Date, b1: Date) => a0 < b1 && b0 < a1;
const fmt = (d: Date, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit" }).format(d);

/** Straight-line miles between two points. */
export function haversineMiles(a: GeoPoint, b: GeoPoint): number {
  const R = 3958.8;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Estimated driving minutes (straight line × road factor at an average speed). A map service can replace this later. */
export function travelMinutes(a: GeoPoint | null, b: GeoPoint | null, s: SchedSettings): number {
  if (!a || !b) return 0;
  return Math.round(((haversineMiles(a, b) * s.roadFactor) / s.travelSpeedMph) * 60);
}

function minutesOfDay(t: string) {
  const [h, m] = t.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

/** Is [start, end) inside one of the person's weekly availability blocks (in the property's time zone)? */
export function withinAvailability(start: Date, endAt: Date, rules: AvailabilityRule[], tz: string): boolean {
  if (rules.length === 0) return true; // availability not set up: don't block
  const day = localDate(start, tz);
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  const offset = tzOffsetMinutes(start, tz);
  const startMin = Math.round(((start.getTime() / 60000 + offset) % 1440 + 1440) % 1440);
  const endMin = startMin + Math.round((endAt.getTime() - start.getTime()) / 60000);
  return rules.some(
    (r) =>
      r.weekday === weekday &&
      (!r.effectiveFrom || r.effectiveFrom <= day) &&
      (!r.effectiveTo || r.effectiveTo >= day) &&
      minutesOfDay(r.start) <= startMin &&
      minutesOfDay(r.end) >= endMin,
  );
}

export function checkAssignment(
  job: SchedJob,
  person: SchedPerson,
  otherJobs: SchedJob[],
  availability: AvailabilityRule[],
  timeOff: TimeOff[],
  settings: SchedSettings,
): Conflict[] {
  const out: Conflict[] = [];
  const jobEnd = end(job);

  if (job.start < job.windowStart || jobEnd > job.windowEnd) {
    out.push({ kind: "window", severity: "warn", message: `The job (${job.minutes} min) doesn't fit inside its window.` });
  }

  const missing = job.requiredSkills.filter((s) => !person.skills.includes(s));
  if (missing.length) out.push({ kind: "skills", severity: "block", message: `${person.name} doesn't have: ${missing.join(", ")}.` });

  const others = otherJobs.filter((o) => o.id !== job.id).sort((a, b) => a.start.getTime() - b.start.getTime());
  for (const o of others) {
    const oEnd = end(o);
    if (overlaps(job.start, jobEnd, o.start, oEnd)) {
      out.push({
        kind: "overlap", severity: "block", otherJobId: o.id,
        message: `${person.name} is already on ${o.title} at ${o.propertyName} (${fmt(o.start, o.timezone)}).`,
      });
      continue;
    }
    // Travel between back-to-back jobs at different places.
    const before = oEnd <= job.start;
    const gap = before ? (job.start.getTime() - oEnd.getTime()) / 60000 : (o.start.getTime() - jobEnd.getTime()) / 60000;
    if (gap < 24 * 60) {
      const needed = travelMinutes(o.location, job.location, settings);
      if (needed > 0 && gap < needed + settings.travelBufferMinutes) {
        out.push({
          kind: "travel", severity: "warn", otherJobId: o.id,
          message: `Only ${Math.max(0, Math.round(gap))} min ${before ? "after" : "before"} ${o.title} at ${o.propertyName}; about ${needed} min drive plus ${settings.travelBufferMinutes} min buffer needed.`,
        });
      }
    }
  }

  if (!withinAvailability(job.start, jobEnd, availability, job.timezone)) {
    out.push({ kind: "unavailable", severity: "warn", message: `${person.name} isn't usually available then.` });
  }
  for (const t of timeOff) {
    if (!overlaps(job.start, jobEnd, t.start, t.end)) continue;
    if (t.status === "approved") out.push({ kind: "time_off", severity: "block", message: `${person.name} has approved time off then.` });
    else if (t.status === "requested") out.push({ kind: "time_off_requested", severity: "warn", message: `${person.name} has asked for time off then.` });
  }
  return out;
}
