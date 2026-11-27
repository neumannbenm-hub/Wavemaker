import type { PgBoss } from "pg-boss";
import type { Logger } from "@bg/core";

/** Queue names. The web app imports the same names (apps/web/src/lib/server/queue.ts). */
export const QUEUES = { systemTest: "system.test" } as const;

export interface SystemTestData {
  requestedBy: string;
  note?: string;
  requestedAt: string;
}

/** Register every queue and its handler. New job types are added here. */
export async function registerJobs(boss: PgBoss, log: Logger) {
  await boss.createQueue(QUEUES.systemTest, { retryLimit: 2, retryDelay: 5, retryBackoff: true });

  await boss.work<SystemTestData>(QUEUES.systemTest, async ([job]) => {
    if (!job) return;
    log.info({ jobId: job.id, queue: QUEUES.systemTest }, "test job received");
    return {
      ok: true,
      message: "The worker picked up and completed this job.",
      worker: process.env.RAILWAY_SERVICE_NAME ?? "local-worker",
      completedAt: new Date().toISOString(),
    };
  });
}
