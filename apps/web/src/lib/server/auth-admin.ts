import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createLogger } from "@bg/core";
import { publicEnv } from "../public-env";
import { serverEnv } from "./env";

/**
 * The ONLY place the web app uses the Supabase secret key, and only to email
 * sign-in invitations. Callers must already have checked that the signed-in
 * person is the Owner. The key never reaches the browser or the logs.
 */
const log = createLogger("web-invites");

export type InviteResult = "sent" | "already" | "not_configured" | "rate_limited" | "failed";

export const canSendInvites = () => Boolean(serverEnv.supabaseSecretKey && publicEnv.supabaseUrl);

export async function sendSignInInvite(email: string): Promise<InviteResult> {
  if (!canSendInvites()) return "not_configured";
  const admin = createClient(publicEnv.supabaseUrl, serverEnv.supabaseSecretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: new URL("/auth/confirm", publicEnv.siteUrl).toString(),
  });
  if (!error) return "sent";
  if (error.code === "email_exists" || /already been registered/i.test(error.message)) return "already";
  if (error.status === 429 || error.code === "over_email_send_rate_limit") return "rate_limited";
  log.warn({ status: error.status, code: error.code }, "invite failed");
  return "failed";
}
