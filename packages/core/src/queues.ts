/** Job queue names, shared by the web app (which adds jobs) and the worker (which runs them). */
export const QUEUES = {
  systemTest: "system.test",
  notionImport: "notion.import",
  syncReservations: "sync.reservations",
  syncTick: "sync.tick",
  decisionsSweep: "decisions.sweep",
  notify: "notify.send",
  notifySweep: "notify.sweep",
  smsConfirm: "sms.confirm",
  workforceSweep: "workforce.sweep",
  opsReminders: "ops.reminders",
  pmsWrite: "pms.write",
  hkPlan: "hk.plan",
  maintSweep: "maint.sweep",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface NotionImportJob {
  mode: "dry_run" | "apply";
  requestedBy: string;
  dryRunId?: string;
}

export type AlertType =
  | "job_assigned" | "job_changed" | "urgent_problem" | "decision_new" | "decision_reminder" | "decision_escalation" | "integration_failure"
  | "vendor_document_expiring" | "claim_deadline";

/**
 * One alert to one person. The worker picks channels from their preferences,
 * respects quiet hours and opt-outs, and logs every send. Alerts carry a short
 * title and a link only: never codes, guest details or free-form agent text.
 */
export interface AlertJob {
  personId: string;
  alertType: AlertType;
  title: string;
  linkPath: string;
  decisionId?: string;
  urgent?: boolean;
}
