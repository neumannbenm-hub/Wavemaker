import type { PgBoss } from "pg-boss";
import { QUEUES, type Logger, type NotionImportJob } from "@bg/core";
import { makeSql } from "./db";
import { runNotionImport } from "./notion-import";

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
}
