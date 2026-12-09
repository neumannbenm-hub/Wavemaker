import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/public-env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Where the magic link lands. Exchanges the link for a session. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const supabase = await createSupabaseServerClient();
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  let ok = false;
  if (code) ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  else if (tokenHash && type) ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;

  // Redirects are built from the configured site address, never the request's Host header.
  if (!ok) return NextResponse.redirect(new URL("/login?error=link", publicEnv.siteUrl));
  // Carry the person's language preference into a cookie for the UI.
  const { data } = await supabase.rpc("my_access");
  const res = NextResponse.redirect(new URL("/", publicEnv.siteUrl));
  const lang = (data as { language?: string } | null)?.language;
  if (lang === "en" || lang === "es") res.cookies.set("locale", lang, { path: "/", sameSite: "lax", maxAge: 31536000 });
  return res;
}
