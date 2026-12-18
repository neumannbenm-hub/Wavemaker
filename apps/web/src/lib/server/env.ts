import "server-only";

/**
 * The ONLY file that reads secret environment variables (an ESLint rule
 * enforces this). Values are entered by the Owner in Railway.
 * Nothing here is ever sent to the browser or logged.
 */
export const serverEnv = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  // Supabase secret key: used ONLY to email sign-in invitations (src/lib/server/auth-admin.ts).
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? "",
  xaiConfigured: Boolean(process.env.XAI_API_KEY),
  twilioConfigured: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN),
};
