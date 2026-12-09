"use server";
import { z } from "zod";
import { publicEnv } from "@/lib/public-env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const Email = z.email().max(254);

export type LoginState = { status: "idle" | "sent" | "error"; message?: string };

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = Email.safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (!parsed.success) return { status: "error", message: "Enter a valid email address." };
  const supabase = await createSupabaseServerClient();
  // Invite-only: shouldCreateUser is false, so unknown emails never get an account.
  await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { shouldCreateUser: false, emailRedirectTo: `${publicEnv.siteUrl}/auth/confirm` },
  });
  // Same answer whether or not the account exists, so the page can't be used to probe emails.
  return { status: "sent" };
}
