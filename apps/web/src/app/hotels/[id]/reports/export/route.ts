import { NextResponse, type NextRequest } from "next/server";
import { toCsv } from "@bg/core";
import { getAccess, isManager } from "@/lib/access";
import { publicEnv } from "@/lib/public-env";
import { loadHotelReport, reportRows } from "@/lib/server/hotel-report";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** The hotel report as a spreadsheet (managers; the database scopes what they can read). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(publicEnv.siteUrl).origin) return new NextResponse("Not allowed.", { status: 403 });
  const access = await getAccess();
  if (!access || !isManager(access) || (access.mfa_required && !access.mfa_ok)) return new NextResponse("Not allowed.", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found.", { status: 404 });
  const days = req.nextUrl.searchParams.get("days") === "30" ? 30 : 7;
  const now = new Date();
  const supabase = await createSupabaseServerClient();
  const r = await loadHotelReport(supabase, id, days, now);
  if (!r) return new NextResponse("Not found.", { status: 404 });
  const rows = reportRows(r);
  rows[0] = [r.hotel.name, "Period", `${r.from} to ${r.to}`];
  return new NextResponse(toCsv([["Section", "Measure", "Value"], ...rows]), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="report-${r.from}-to-${r.to}.csv"`,
      "cache-control": "no-store",
    },
  });
}
