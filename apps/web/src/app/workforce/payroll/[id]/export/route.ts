import { NextResponse, type NextRequest } from "next/server";
import { toCsv } from "@bg/core";
import { getAccess } from "@/lib/access";
import { publicEnv } from "@/lib/public-env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Payroll CSV for an approved period (Owner only; the database checks too). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Only from our own pages (blocks another site submitting this form).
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
  const { data: lines } = await supabase.from("payroll_lines").select("person_id, employment_type, jobs, minutes, amount, people(full_name, email)").eq("pay_period_id", id);
  const rows: (string | number | null)[][] = [["Period start", "Period end", "Person", "Email", "Employment type", "Jobs", "Hours", "Pay (USD)"]];
  for (const l of lines ?? []) {
    const p = Array.isArray(l.people) ? l.people[0] : l.people;
    rows.push([period.starts_on, period.ends_on, p?.full_name ?? "", p?.email ?? "", l.employment_type ?? "", l.jobs, Math.round((l.minutes / 60) * 100) / 100, Number(l.amount).toFixed(2)]);
  }
  const { error } = await supabase.rpc("mark_pay_period_exported", { p_period: id });
  if (error) return new NextResponse("Could not export.", { status: 500 });
  return new NextResponse(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="payroll-${period.starts_on}-to-${period.ends_on}.csv"`,
      "cache-control": "no-store",
    },
  });
}
