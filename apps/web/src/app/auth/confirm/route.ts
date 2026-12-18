import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/public-env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Where sign-in links land. Exchanges the link for a session.
 * Invitations from People → Add person arrive with the session in the part of
 * the address after "#", which only the browser can read, so those are passed
 * to /auth/invite (the browser keeps the "#" part across the redirect). That
 * page saves the session and comes back here with ?session=1.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const supabase = await createSupabaseServerClient();
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  let ok = false;
  if (code) ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  else if (tokenHash && type) ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  else if (url.searchParams.get("session") === "1") ok = Boolean((await supabase.auth.getUser()).data.user);
  else if (!url.searchParams.get("error")) return NextResponse.redirect(new URL("/auth/invite", publicEnv.siteUrl));

  // Redirects are built from the configured site address, never the request's Host header.
  if (!ok) return NextResponse.redirect(new URL("/login?error=link", publicEnv.siteUrl));
  // First sign-in: match this login to the person the Owner added (by confirmed email).
  await supabase.rpc("link_my_person");
  // Carry the person's language preference into a cookie for the UI.
  const { data } = await supabase.rpc("my_access");
  const res = NextResponse.redirect(new URL("/", publicEnv.siteUrl));
  const lang = (data as { language?: string } | null)?.language;
  if (lang === "en" || lang === "es") res.cookies.set("locale", lang, { path: "/", sameSite: "lax", maxAge: 31536000 });
  return res;
}
