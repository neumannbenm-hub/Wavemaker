/** Job queue names, shared by the web app (which adds jobs) and the worker (which runs them). */
export const QUEUES = {
  systemTest: "system.test",
  notionImport: "notion.import",
  syncReservations: "sync.reservations",
  syncTick: "sync.tick",
  decisionsSweep: "decisions.sweep",
  notify: "notify.send",
  notifySweep: "notify.sweep",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface NotionImportJob {
  mode: "dry_run" | "apply";
  requestedBy: string;
  dryRunId?: string;
}
