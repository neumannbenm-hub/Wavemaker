import type { PgBoss } from "pg-boss";
import { QUEUES, type AlertJob, type Logger, type NotionImportJob } from "@bg/core";
import { makeSql, type Sql } from "./db";
import { sweepDecisions } from "./decisions-sweep";
import { runNotionImport } from "./notion-import";
import { deliverAlert, providersFromEnv, sendSmsConfirmation, sweepNotifications } from "./notify";
import { connectionsToSync, syncConnection, type SyncOutcome } from "./sync";
import { sweepWorkforce } from "./workforce";
import { sweepOpsReminders } from "./ops-reminders";
import { runPmsWrite } from "./pms-write";
import { planHotelTasks } from "./housekeeping";

export { QUEUES };

export interface SystemTestData {
  requestedBy: string;
  note?: string;
  requestedAt: string;
}

/** Register every queue and its handler. New job types are added here. */
export async function registerJobs(boss: PgBoss, log: Logger) {
  const sql = makeSql(boss);
  const providers = providersFromEnv();
  const alert = async (a: AlertJob) => {
    await boss.send(QUEUES.notify, a, { retryLimit: 5, retryBackoff: true });
  };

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
    await afterSync(sql, job.data.connectionId, outcome, alert);
    if (outcome.ok && outcome.changed > 0) await boss.send(QUEUES.workforceSweep, {}, { singletonKey: "workforce", singletonSeconds: 60 });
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

  // Alerts (text, email, push) with retries.
  await boss.createQueue(QUEUES.notify, { retryLimit: 5, retryDelay: 10, retryBackoff: true });
  await boss.work<AlertJob>(QUEUES.notify, async ([job]) => {
    if (!job) return;
    return deliverAlert(sql, log, providers, job.data);
  });
  await boss.createQueue(QUEUES.smsConfirm, { retryLimit: 2 });
  await boss.work<{ personId: string }>(QUEUES.smsConfirm, async ([job]) => {
    if (!job) return;
    return sendSmsConfirmation(sql, log, providers, job.data.personId);
  });
  await boss.createQueue(QUEUES.notifySweep, { retryLimit: 0 });
  await boss.work(QUEUES.notifySweep, async () => ({ sent: await sweepNotifications(sql, log, providers) }));
  await boss.schedule(QUEUES.notifySweep, "* * * * *");

  // Decision reminders and escalation.
  await boss.createQueue(QUEUES.decisionsSweep, { retryLimit: 0 });
  await boss.work(QUEUES.decisionsSweep, async () => sweepDecisions(sql, log, alert));
  await boss.schedule(QUEUES.decisionsSweep, "*/5 * * * *");

  // Workforce: forecast, coverage gaps (as decisions on the schedule), hiring suggestions.
  await boss.createQueue(QUEUES.workforceSweep, { retryLimit: 1, policy: "singleton" });
  await boss.work(QUEUES.workforceSweep, async () => sweepWorkforce(sql, log, alert));
  await boss.schedule(QUEUES.workforceSweep, "7 * * * *");

  // Vendor document expiry and claim deadline reminders (daily, 8:13 AM Eastern ≈ 13:13 UTC).
  await boss.createQueue(QUEUES.opsReminders, { retryLimit: 1 });
  await boss.work(QUEUES.opsReminders, async () => sweepOpsReminders(sql, log, alert));
  await boss.schedule(QUEUES.opsReminders, "13 13 * * *");

  // Preventive maintenance: due plans become work orders (each due date once). Daily, and on demand.
  await boss.createQueue(QUEUES.maintSweep, { retryLimit: 1, policy: "singleton" });
  await boss.work(QUEUES.maintSweep, async () => {
    const [r] = await sql<{ made: number }>(`select app.generate_maintenance(current_date) as made`);
    log.info({ made: r?.made ?? 0 }, "maintenance plans checked");
    return { made: r?.made ?? 0 };
  });
  await boss.schedule(QUEUES.maintSweep, "41 10 * * *");

  // Approved hotel room-status writes (only with the write switch on; never OwnerRez).
  await boss.createQueue(QUEUES.pmsWrite, { retryLimit: 0 });
  await boss.work<{ writeId: string }>(QUEUES.pmsWrite, async ([job]) => {
    if (!job) return;
    return runPmsWrite(sql, log, job.data.writeId);
  });

  // Hotel room tasks for one hotel: apply, or a dry-run preview (the web page waits for the result).
  await boss.createQueue(QUEUES.hkPlan, { retryLimit: 0 });
  await boss.work<{ propertyId: string; dryRun?: boolean }>(QUEUES.hkPlan, async ([job]) => {
    if (!job) return;
    return planHotelTasks(sql, log, job.data.propertyId, { dryRun: Boolean(job.data.dryRun) });
  });
}

/** After each sync: tell people whose jobs moved (today/tomorrow), and the Owner about failures. */
async function afterSync(sql: Sql, connectionId: string, outcome: SyncOutcome, alert: (a: AlertJob) => Promise<void>) {
  for (const m of outcome.moved) {
    const [j] = await sql<{ title: string; soon: boolean }>(
      `select title, window_start < now() + interval '48 hours' as soon from public.jobs where id = $1`, [m.job_id]);
    if (!j?.soon) continue;
    await alert({
      personId: m.person_id, alertType: "job_changed",
      title: m.cancelled ? `Cancelled: ${j.title}` : `Time changed: ${j.title}`, linkPath: `/jobs/${m.job_id}`,
    });
  }
  if (!outcome.ok) {
    const [conn] = await sql<{ system: string; prev: string | null }>(
      `select c.system, (select status from public.integration_runs r where r.connection_id = c.id order by started_at desc offset 1 limit 1) as prev
       from public.integration_connections c where c.id = $1`, [connectionId]);
    if (conn && conn.prev !== "failed") {
      const [owner] = await sql<{ id: string | null }>(`select app.default_owner_person() as id`);
      if (owner?.id) {
        await alert({
          personId: owner.id, alertType: "integration_failure",
          title: `${conn.system} sync is failing`, linkPath: "/settings/integrations",
        });
      }
    }
  }
}
