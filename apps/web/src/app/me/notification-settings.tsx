import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, Input } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { confirmSms, savePreferences, startSmsOptIn, stopSms } from "./actions";

const TYPES: [string, string][] = [
  ["job_assigned", "New job assigned to me"],
  ["job_changed", "My job changed (today or tomorrow)"],
  ["urgent_problem", "Urgent problem at my property"],
  ["decision_new", "A decision needs me"],
  ["decision_reminder", "Decision reminders"],
  ["decision_escalation", "Overdue decisions"],
  ["integration_failure", "A connection stopped working"],
  ["vendor_document_expiring", "A vendor document is about to expire"],
  ["claim_deadline", "A damage claim deadline is near"],
];

export async function NotificationSettings() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const [{ data: consent }, { data: prefs }, { data: up }, { data: defaultsRow }, { data: recent }] = await Promise.all([
    supabase.from("sms_consents").select("phone_e164, status").eq("person_id", access.person_id).maybeSingle(),
    supabase.from("notification_preferences").select("alert_type, channels").eq("person_id", access.person_id),
    supabase.from("user_preferences").select("*").eq("person_id", access.person_id).maybeSingle(),
    supabase.from("settings").select("value").eq("key", "notifications.default_channels").maybeSingle(),
    supabase.from("notifications").select("id, channel, title, body, status, created_at").eq("person_id", access.person_id).order("created_at", { ascending: false }).limit(8),
  ]);
  const defaults = (defaultsRow?.value ?? {}) as Record<string, string[]>;
  const chosen = (t: string, c: string) => (prefs?.find((p) => p.alert_type === t)?.channels ?? defaults[t] ?? []).includes(c);

  return (
    <>
      <Card title="Text alerts">
        {consent?.status === "opted_in" ? (
          <div className="space-y-2 text-sm" data-testid="sms-status">
            <p>Texts go to <strong>{consent.phone_e164}</strong> <Badge tone="good">on</Badge></p>
            <form action={stopSms}><Button variant="secondary" type="submit">Stop text alerts</Button></form>
          </div>
        ) : (
          <div className="space-y-3">
            {consent?.status === "opted_out" ? <p className="text-sm">Text alerts are off for {consent.phone_e164}.</p> : null}
            <ActionForm action={startSmsOptIn} submitLabel="Text me a code" testId="sms-optin-form">
              <label className="block text-sm">My mobile number<Input name="phone" type="tel" inputMode="tel" autoComplete="tel" required /></label>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="consent" value="yes" className="mt-1" />
                <span>I agree to receive work alerts from Book and Gather by text. Message and data rates may apply. Reply STOP to opt out, HELP for help.</span>
              </label>
            </ActionForm>
            {consent?.status === "pending" ? (
              <ActionForm action={confirmSms} submitLabel="Confirm" testId="sms-confirm-form">
                <label className="block text-sm">6-digit code<Input name="code" inputMode="numeric" maxLength={6} required /></label>
              </ActionForm>
            ) : null}
          </div>
        )}
        <p className="mt-3 text-xs text-muted">Texts only ever contain a short alert and a link. Never codes or guest details.</p>
      </Card>

      <Card title="Which alerts, and how" className="md:col-span-2">
        <ActionForm action={savePreferences} testId="prefs-form">
          <table className="w-full text-sm">
            <thead><tr><th className="text-left">Alert</th><th>Text</th><th>Push</th><th>Email</th></tr></thead>
            <tbody>
              {TYPES.map(([t, label]) => (
                <tr key={t} className="border-t border-line">
                  <td className="py-1">{label}</td>
                  {["sms", "push", "email"].map((c) => (
                    <td key={c} className="text-center"><input type="checkbox" name={`${t}:${c}`} defaultChecked={chosen(t, c)} aria-label={`${label} by ${c}`} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">Quiet hours from<Input type="time" name="quiet_start" defaultValue={up?.quiet_hours_start?.slice(0, 5) ?? "21:00"} /></label>
            <label className="block text-sm">until<Input type="time" name="quiet_end" defaultValue={up?.quiet_hours_end?.slice(0, 5) ?? "07:00"} /></label>
            <label className="block text-sm">My time zone<Input name="timezone" defaultValue={up?.timezone ?? "America/New_York"} /></label>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="allow_urgent" defaultChecked={up?.allow_urgent_during_quiet_hours ?? false} /> Let urgent alerts through during quiet hours</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="daily_digest" defaultChecked={up?.daily_digest ?? false} /> Also send me a daily summary email</label>
        </ActionForm>
      </Card>

      <Card title="Recent alerts to me" className="md:col-span-2">
        <ul className="space-y-1 text-sm" data-testid="my-alerts">
          {(recent ?? []).map((n) => (
            <li key={n.id}>
              <Badge>{n.channel}</Badge> {n.title} <Badge tone={n.status === "sent" || n.status === "delivered" ? "good" : n.status === "failed" ? "bad" : "neutral"}>{n.status.replace(/_/g, " ")}</Badge>
              {n.status === "stub_logged" && n.body ? <span className="block text-xs text-muted">Test mode, not actually sent: {n.body}</span> : null}
            </li>
          ))}
          {(recent ?? []).length === 0 ? <li className="text-muted">None yet.</li> : null}
        </ul>
      </Card>
    </>
  );
}
