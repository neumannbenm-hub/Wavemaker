import { NextResponse, type NextRequest } from "next/server";
import { hoursByDay, toCsv } from "@bg/core";
import { getAccess } from "@/lib/access";
import { publicEnv } from "@/lib/public-env";
import { loadCompletedJobs, loadRates } from "@/lib/server/workforce";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Hours by person and day for an approved period: the shape most payroll providers
 * import for hourly staff. Only the jobs frozen into the approved lines are counted,
 * so it always matches the approved totals. Owner only.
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
    supabase.from("payroll_lines").select("person_id, employment_type, job_ids, people(full_name, email)").eq("pay_period_id", id).is("archived_at", null),
    loadCompletedJobs(supabase, period.starts_on, period.ends_on),
    loadRates(supabase),
  ]);
  const frozen = new Set((lines ?? []).flatMap((l) => (l.job_ids ?? []) as string[]));
  const who = new Map((lines ?? []).map((l) => [l.person_id, { ...(Array.isArray(l.people) ? l.people[0] : l.people), type: l.employment_type }]));
  const propName = new Map(jobs.map((j) => [j.propertyId, j.propertyName]));
  const rows: (string | number | null)[][] = [["Date", "Person", "Email", "Employment type", "Property", "Hours", "Jobs", "Jobs with estimated time"]];
  for (const r of hoursByDay(jobs.filter((j) => frozen.has(j.id)), rates)) {
    const p = who.get(r.personId);
    rows.push([r.day, p?.full_name ?? "", p?.email ?? "", p?.type ?? "", propName.get(r.propertyId) ?? "", Math.round((r.minutes / 60) * 100) / 100, r.jobs, r.estimated]);
  }
  return new NextResponse(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="hours-by-day-${period.starts_on}-to-${period.ends_on}.csv"`,
      "cache-control": "no-store",
    },
  });
}
