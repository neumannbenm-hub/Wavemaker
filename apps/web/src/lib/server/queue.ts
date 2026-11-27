import "server-only";
import { PgBoss } from "pg-boss";
import { serverEnv } from "./env";

/**
 * The web app only ADDS jobs to the queue. The always-on worker (apps/worker)
 * does the work. Both use the same Postgres database (schema "pgboss").
 */
let boss: PgBoss | null = null;
let starting: Promise<PgBoss> | null = null;

export function isQueueConfigured() {
  return Boolean(serverEnv.databaseUrl);
}

export async function getQueue(): Promise<PgBoss> {
  if (boss) return boss;
  if (!starting) {
    starting = (async () => {
      const b = new PgBoss({
        connectionString: serverEnv.databaseUrl,
        max: 2,
        supervise: false,
        schedule: false,
        migrate: false,
        createSchema: false,
        registerInstance: false,
      });
      b.on("error", () => {});
      await b.start();
      boss = b;
      return b;
    })();
  }
  return starting;
}

export const QUEUES = { systemTest: "system.test" } as const;
