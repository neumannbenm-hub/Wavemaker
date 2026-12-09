import "server-only";
import { assertNoAccessCodes, createLogger, QUEUES, type AlertJob } from "@bg/core";
import { getQueue, isQueueConfigured } from "./queue";

const log = createLogger("web-alerts");

/**
 * Queue an alert for the worker to deliver (text, push, email per the
 * person's preferences). Never throws: a failed alert must not undo the
 * change that caused it. Failures are logged.
 */
export async function queueAlert(alert: AlertJob): Promise<void> {
  try {
    assertNoAccessCodes(alert.title);
    if (!isQueueConfigured()) return;
    await (await getQueue()).send(QUEUES.notify, alert, { retryLimit: 5, retryBackoff: true });
  } catch (err) {
    log.error({ err, alertType: alert.alertType }, "could not queue alert");
  }
}
