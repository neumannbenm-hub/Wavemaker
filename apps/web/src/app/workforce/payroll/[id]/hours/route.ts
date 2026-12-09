import { NextResponse, type NextRequest } from "next/server";
import { hoursByDay, localDate, toCsv } from "@bg/core";
import { getAccess } from "@/lib/access";
import { publicEnv } from "@/lib/public-env";
import { CLOCK_TZ } from "@/lib/server/timeclock";
import { loadCompletedJobs, loadRates } from "@/lib/server/workforce";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Hours by person and day for an approved period: the shape most payroll providers
 * import for hourly staff. Only the jobs and day-clock shifts frozen into the approved
 * lines are counted, so it always matches the approved totals. People paid from the day
 * clock get one row per day with their clocked hours. Owner only.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(publicEnv.siteUrl).origin) return new NextResponse("Not allowed.", { status: 403 });
  const access = await getAccess();
  if (!access?.is_owner || (access.mfa_required && !access.mfa_ok)) return new NextResponse("Not allowed.", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found.", { status: 404 });
  const supabase = await createSupabaseServerClient();
  const { data: period } = await supabase.from("pay_periods").select("id, starts_on, ends_on, status").eq("id", id).maybeSingle();
  if (!period) return new NextResponse("Not found.", { status: 404 });
  if (period.status === "open") return new NextResponse("Approve the pay period before exporting it.", { status: 409 });
  const [{ data: lines }, jobs, rates] = await Promise.all([
    supabase.from("payroll_lines").select("person_id, employment_type, job_ids, pay_basis, shift_ids, people(full_name, email)").eq("pay_period_id", id).is("archived_at", null),
    loadCompletedJobs(supabase, period.starts_on, period.ends_on),
    loadRates(supabase),
  ]);
  const byJobs = (lines ?? []).filter((l) => l.pay_basis !== "day_clock");
  const frozen = new Set(byJobs.flatMap((l) => (l.job_ids ?? []) as string[]));
  const shiftIds = (lines ?? []).flatMap((l) => (l.pay_basis === "day_clock" ? (l.shift_ids ?? []) as string[] : []));
  const clockJobs = new Set((lines ?? []).flatMap((l) => (l.pay_basis === "day_clock" ? (l.job_ids ?? []) as string[] : [])));
  const who = new Map((lines ?? []).map((l) => [l.person_id, { ...(Array.isArray(l.people) ? l.people[0] : l.people), type: l.employment_type }]));
  const propName = new Map(jobs.map((j) => [j.propertyId, j.propertyName]));
  const rows: (string | number | null)[][] = [["Date", "Person", "Email", "Employment type", "Property", "Hours", "Jobs", "Jobs with estimated time"]];
  for (const r of hoursByDay(jobs.filter((j) => frozen.has(j.id)), rates)) {
    const p = who.get(r.personId);
    rows.push([r.day, p?.full_name ?? "", p?.email ?? "", p?.type ?? "", propName.get(r.propertyId) ?? "", Math.round((r.minutes / 60) * 100) / 100, r.jobs, r.estimated]);
  }
  if (shiftIds.length) {
    const days = new Map<string, { personId: string; day: string; minutes: number }>();
    for (let i = 0; i < shiftIds.length; i += 300) {
      const { data } = await supabase.from("shifts").select("person_id, started_at, ended_at").in("id", shiftIds.slice(i, i + 300));
      for (const sh of data ?? []) {
        if (!sh.ended_at) continue;
        const day = localDate(new Date(sh.started_at), CLOCK_TZ);
        const k = `${sh.person_id}|${day}`;
        const d = days.get(k) ?? { personId: sh.person_id, day, minutes: 0 };
        d.minutes += Math.max(0, Math.round((Date.parse(sh.ended_at) - Date.parse(sh.started_at)) / 60_000));
        days.set(k, d);
      }
    }
    const jobsOn = (personId: string, day: string) => jobs.filter((j) => clockJobs.has(j.id) && j.personId === personId && j.day === day).length;
    for (const d of [...days.values()].sort((a, b) => a.personId.localeCompare(b.personId) || a.day.localeCompare(b.day))) {
      const p = who.get(d.personId);
      rows.push([d.day, p?.full_name ?? "", p?.email ?? "", p?.type ?? "", "Day clock (all properties)", Math.round((d.minutes / 60) * 100) / 100, jobsOn(d.personId, d.day), 0]);
    }
  }
  return new NextResponse(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="hours-by-day-${period.starts_on}-to-${period.ends_on}.csv"`,
      "cache-control": "no-store",
    },
  });
}
