import "server-only";

/**
 * The ONLY file that reads secret environment variables (an ESLint rule
 * enforces this). Values are entered by the Owner in Vercel / Railway.
 * Nothing here is ever sent to the browser or logged.
 */
export const serverEnv = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  xaiConfigured: Boolean(process.env.XAI_API_KEY),
  twilioConfigured: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN),
};
