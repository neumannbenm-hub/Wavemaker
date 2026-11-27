import type { PgBoss } from "pg-boss";
import { QUEUES, type Logger, type NotionImportJob } from "@bg/core";
import { makeSql } from "./db";
import { runNotionImport } from "./notion-import";
import { connectionsToSync, syncConnection } from "./sync";

export { QUEUES };

export interface SystemTestData {
  requestedBy: string;
  note?: string;
  requestedAt: string;
}

/** Register every queue and its handler. New job types are added here. */
export async function registerJobs(boss: PgBoss, log: Logger) {
  const sql = makeSql(boss);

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

  // Notion import: no automatic retries (a failed import is reviewed by a person).
  await boss.createQueue(QUEUES.notionImport, { retryLimit: 0 });
  await boss.work<NotionImportJob>(QUEUES.notionImport, async ([job]) => {
    if (!job) return;
    return runNotionImport(sql, log, job.data);
  });

  // Booking-system sync: one job per connection; a schedule queues them all.
  await boss.createQueue(QUEUES.syncReservations, { retryLimit: 3, retryDelay: 30, retryBackoff: true, policy: "singleton" });
  await boss.work<{ connectionId: string }>(QUEUES.syncReservations, async ([job]) => {
    if (!job) return;
    const outcome = await syncConnection(sql, log, job.data.connectionId);
    await afterSync(sql, outcome);
    return { ok: outcome.ok, read: outcome.read, changed: outcome.changed, turnovers: outcome.turnovers, error: outcome.error };
  });
  await boss.createQueue(QUEUES.syncTick, { retryLimit: 0 });
  await boss.work(QUEUES.syncTick, async () => {
    for (const id of await connectionsToSync(sql)) {
      await boss.send(QUEUES.syncReservations, { connectionId: id }, { singletonKey: id });
    }
  });
  const minutes = Math.max(1, Math.min(60, Number(process.env.SYNC_INTERVAL_MINUTES ?? 5)));
  await boss.schedule(QUEUES.syncTick, `*/${minutes} * * * *`);
}

/** Hooks that run after each sync (notifications are added in Phase 1f). */
async function afterSync(_sql: ReturnType<typeof makeSql>, _outcome: Awaited<ReturnType<typeof syncConnection>>) {}
