import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/public-env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Short links in text alerts. Signed-out people log in first (the proxy handles that). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{10,16}$/.test(code)) return NextResponse.redirect(new URL("/", publicEnv.siteUrl));
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("resolve_short_link", { p_code: code });
  const target = typeof data === "string" && data.startsWith("/") && !data.startsWith("//") ? data : "/";
  return NextResponse.redirect(new URL(target, publicEnv.siteUrl));
}
