/**
 * Quiet hours (in the person's own time zone). Returns when quiet hours end
 * if `now` falls inside them, otherwise null. Handles overnight ranges
 * like 21:00–07:00.
 */
import { localDate, tzOffsetMinutes, zonedTimeToUtc } from "./time";

export function quietHoursEnd(now: Date, tz: string, start: string | null, end: string | null): Date | null {
  if (!start || !end || start === end) return null;
  const offset = tzOffsetMinutes(now, tz);
  const minute = (((now.getTime() / 60000 + offset) % 1440) + 1440) % 1440;
  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number) as [number, number];
    return h * 60 + m;
  };
  const s = toMin(start);
  const e = toMin(end);
  const inside = s < e ? minute >= s && minute < e : minute >= s || minute < e;
  if (!inside) return null;
  const today = localDate(now, tz);
  const endToday = zonedTimeToUtc(today, end.slice(0, 5), tz);
  if (endToday > now) return endToday;
  const next = new Date(`${today}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return zonedTimeToUtc(next.toISOString().slice(0, 10), end.slice(0, 5), tz);
}
