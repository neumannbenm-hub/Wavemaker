import pino from "pino";
import { redact } from "./redact";

/**
 * The only logger the app and worker use. Every log object and message passes
 * through redact(), so credentials and access codes never reach log storage.
 */
export function createLogger(name: string) {
  return pino({
    name,
    level: process.env.LOG_LEVEL ?? "info",
    hooks: {
      logMethod(args, method) {
        const cleaned = args.map((a) => redact(a)) as Parameters<typeof method>;
        return method.apply(this, cleaned);
      },
    },
  });
}

export type Logger = ReturnType<typeof createLogger>;
