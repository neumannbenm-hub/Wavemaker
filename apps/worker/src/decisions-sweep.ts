/**
 * Decision reminders and escalation (runs every few minutes).
 * Defaults (Ben): remind at 50% of the time to the due date, escalate to the
 * Owner at the due date, then remind again on a repeat interval. All values
 * are settings.
 */
import type { AlertJob, Logger } from "@bg/core";
import { getSetting, type Sql } from "./db";

interface OpenDecision {
  id: string;
  title: string;
  home_entity_type: string;
  home_entity_id: string | null;
  assigned_person: string | null;
  created_at: string;
  due_at: string | null;
  reminder_sent_at: string | null;
  escalation_level: number;
  escalated_at: string | null;
}

export function homePath(type: string, id: string | null, decisionId: string): string {
  const anchor = `#decision-${decisionId}`;
  if (type === "job") return `/jobs/${id}${anchor}`;
  if (type === "property") return `/properties/${id}${anchor}`;
  if (type === "person") return `/people/${id}${anchor}`;
  if (type === "integration") return `/settings/integrations${anchor}`;
  if (type === "coverage_day") return `/workforce/gap/${id}${anchor}`;
  if (type === "pay_period") return `/workforce/payroll/${id}${anchor}`;
  if (type === "property_supplies") return `/properties/${id}/supplies${anchor}`;
  if (type === "hotel_board") return `/hotels/${id}${anchor}`;
  if (type === "hotel_assign") return `/hotels/${id}/assign${anchor}`;
  if (type === "item") return `/tickets/${id}${anchor}`;
  if (type === "claim") return `/claims/${id}${anchor}`;
  return `/decisions/${decisionId}`;
}

export async function sweepDecisions(sql: Sql, log: Logger, alert: (a: AlertJob) => Promise<void>, now = new Date()) {
  const fraction = Number(await getSetting(sql, "decisions.reminder_at_fraction", 0.5));
  const escalate = Boolean(await getSetting(sql, "decisions.escalate_at_due", true));
  const repeatHours = Number(await getSetting(sql, "decisions.escalation_repeat_hours", 24));
  const [owner] = await sql<{ id: string }>(`select app.default_owner_person() as id`);
  const open = await sql<OpenDecision>(
    `select id, title, home_entity_type, home_entity_id, assigned_person, created_at, due_at, reminder_sent_at, escalation_level, escalated_at
     from public.decisions where status = 'open' and due_at is not null and archived_at is null`);
  let reminded = 0;
  let escalated = 0;
  for (const d of open) {
    const created = new Date(d.created_at).getTime();
    const due = new Date(d.due_at!).getTime();
    const link = homePath(d.home_entity_type, d.home_entity_id, d.id);

    if (!d.reminder_sent_at && now.getTime() >= created + fraction * (due - created) && now.getTime() < due && d.assigned_person) {
      await sql(`update public.decisions set reminder_sent_at = now() where id = $1`, [d.id]);
      await sql(`insert into public.decision_events (decision_id, event, detail) values ($1, 'reminded', '{}'::jsonb)`, [d.id]);
      await alert({ personId: d.assigned_person, alertType: "decision_reminder", title: `Reminder: ${d.title}`.slice(0, 120), linkPath: link, decisionId: d.id });
      reminded++;
      continue;
    }

    const dueForEscalation = now.getTime() >= due &&
      (d.escalation_level === 0 || (d.escalated_at && now.getTime() >= new Date(d.escalated_at).getTime() + repeatHours * 3600_000));
    if (escalate && dueForEscalation) {
      const to = owner?.id ?? d.assigned_person;
      await sql(
        `update public.decisions set escalation_level = escalation_level + 1, escalated_at = now(),
           assigned_person = coalesce($2, assigned_person) where id = $1`,
        [d.id, to],
      );
      await sql(`insert into public.decision_events (decision_id, event, detail) values ($1, 'escalated', $2::jsonb)`, [
        d.id, JSON.stringify({ to, level: d.escalation_level + 1 }),
      ]);
      if (to) await alert({ personId: to, alertType: "decision_escalation", title: `Overdue decision: ${d.title}`.slice(0, 120), linkPath: link, decisionId: d.id, urgent: true });
      escalated++;
    }
  }
  if (reminded || escalated) log.info({ reminded, escalated }, "decision sweep");
  return { reminded, escalated };
}
