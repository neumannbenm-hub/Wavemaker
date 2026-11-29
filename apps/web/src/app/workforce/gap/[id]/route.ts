import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/public-env";

/**
 * A coverage-gap decision lives on the schedule, on its day. Links in alerts point
 * here; this sends the person to that day (the #decision-… anchor is kept by the browser).
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const base = publicEnv.siteUrl;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.redirect(new URL("/workforce", base));
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("coverage_days").select("day").eq("id", id).maybeSingle();
  if (!data) return NextResponse.redirect(new URL("/workforce", base));
  return NextResponse.redirect(new URL(`/schedule?start=${data.day}&view=week&by=person`, base));
}
