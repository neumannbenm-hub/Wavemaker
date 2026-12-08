import { NextResponse, type NextRequest } from "next/server";
import { timeClockCsv } from "@bg/core";
import { getAccess } from "@/lib/access";
import { publicEnv } from "@/lib/public-env";
import { CLOCK_TZ, loadTimeClock } from "@/lib/server/timeclock";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const day = /^\d{4}-\d{2}-\d{2}$/;

/** One CSV with every day clock, block of project time (with its charge), time between jobs and part (managers; the database scopes rows). */
export async function POST(req: NextRequest) {
  // Only from our own pages (blocks another site submitting this form).
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(publicEnv.siteUrl).origin) return new NextResponse("Not allowed.", { status: 403 });
  const access = await getAccess();
  const manager = access && (access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role)));
  if (!access || !manager || (access.mfa_required && !access.mfa_ok)) return new NextResponse("Not allowed.", { status: 403 });
  const form = await req.formData();
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") ?? "");
  if (!day.test(from) || !day.test(to) || to < from) return new NextResponse("Pick a date range.", { status: 400 });
  if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return new NextResponse("Pick a range of a year or less.", { status: 400 });
  const supabase = await createSupabaseServerClient();
  const data = await loadTimeClock(supabase, from, to);
  const csv = timeClockCsv({ ...data, tz: CLOCK_TZ, now: new Date() });
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="time-clock-${from}-to-${to}.csv"`,
      "cache-control": "no-store",
    },
  });
}
