/**
 * Alerts: text (SMS), email and push. Runs only in the worker.
 *
 * - Channels come from the person's preferences, or the defaults in settings.
 * - Texts go only to people who opted in (and never after STOP).
 * - Quiet hours hold an alert until they end; urgent alerts break through only
 *   if the person allowed it.
 * - Texts are an alert plus a short link. No codes, no guest data.
 * - Until texts are switched live (feature flag sms.live + Twilio keys), every
 *   text is recorded as "stub_logged" instead of sent. Same for email.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import { assertNoAccessCodes, quietHoursEnd, type AlertJob, type Logger } from "@bg/core";
import { createResendEmail, createStubEmail, createStubSms, createTwilioSms, type EmailProvider, type SmsProvider } from "@bg/integrations";
import { getSetting, type Sql } from "./db";

interface Providers { sms: SmsProvider; email: EmailProvider }

export function providersFromEnv(): { live: Providers; stub: Providers } {
  const env = process.env;
  const stub = { sms: createStubSms(), email: createStubEmail() };
  return {
    stub,
    live: {
      sms: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER
        ? createTwilioSms({ accountSid: env.TWILIO_ACCOUNT_SID, authToken: env.TWILIO_AUTH_TOKEN, from: env.TWILIO_FROM_NUMBER })
        : stub.sms,
      email: env.RESEND_API_KEY && env.RESEND_FROM ? createResendEmail({ apiKey: env.RESEND_API_KEY, from: env.RESEND_FROM }) : stub.email,
    },
  };
}

const appUrl = () => (process.env.PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const workerUrl = () => process.env.WORKER_PUBLIC_URL?.replace(/\/$/, "");

async function flag(sql: Sql, key: string): Promise<boolean> {
  const [r] = await sql<{ enabled: boolean }>(`select enabled from public.feature_flags where key = $1`, [key]);
  return Boolean(r?.enabled);
}

async function shortLink(sql: Sql, personId: string, path: string): Promise<string> {
  const code = randomBytes(9).toString("base64url").replace(/[^A-Za-z0-9]/g, "").slice(0, 12).padEnd(10, "x");
  await sql(`insert into public.short_links (code, target_path, person_id) values ($1, $2, $3)`, [code, path, personId]);
  return `${appUrl()}/l/${code}`;
}

/** Create one notification row per channel and send (or hold) each. */
export async function deliverAlert(sql: Sql, log: Logger, providers: { live: Providers; stub: Providers }, alert: AlertJob) {
  assertNoAccessCodes(alert.title);
  const [person] = await sql<{ id: string; email: string | null; active: boolean }>(
    `select id, email, active from public.people where id = $1 and archived_at is null`, [alert.personId]);
  if (!person?.active) return { skipped: "inactive" };

  const [pref] = await sql<{ channels: string[] }>(
    `select channels from public.notification_preferences where person_id = $1 and alert_type = $2`, [alert.personId, alert.alertType]);
  const defaults = await getSetting<Record<string, string[]>>(sql, "notifications.default_channels", {});
  const channels = pref?.channels ?? defaults[alert.alertType] ?? ["email"];
  const [up] = await sql<{ timezone: string; quiet_hours_start: string | null; quiet_hours_end: string | null; allow_urgent_during_quiet_hours: boolean }>(
    `select timezone, quiet_hours_start::text, quiet_hours_end::text, allow_urgent_during_quiet_hours from public.user_preferences where person_id = $1`,
    [alert.personId]);
  const urgentTypes = await getSetting<string[]>(sql, "notifications.urgent_types", []);
  const urgent = Boolean(alert.urgent) || urgentTypes.includes(alert.alertType);
  const holdUntil = up ? quietHoursEnd(new Date(), up.timezone, up.quiet_hours_start, up.quiet_hours_end) : null;
  const held = holdUntil && !(urgent && up?.allow_urgent_during_quiet_hours);

  // Someone who hasn't opted in to texts is skipped at once, quiet hours or not (nothing is held for them).
  const [consent] = channels.includes("sms") ? await sql<{ status: string }>(`select status from public.sms_consents where person_id = $1`, [alert.personId]) : [];
  const smsAllowed = consent?.status === "opted_in";

  const results: Record<string, string> = {};
  for (const channel of channels) {
    if (channel === "sms" && !smsAllowed) {
      await sql(
        `insert into public.notifications (person_id, alert_type, channel, title, link_path, decision_id, status, send_after)
         values ($1, $2, 'sms', $3, $4, $5, 'skipped_opted_out', now())`,
        [alert.personId, alert.alertType, alert.title, alert.linkPath, alert.decisionId ?? null]);
      results[channel] = "skipped_opted_out";
      continue;
    }
    const [row] = await sql<{ id: string }>(
      `insert into public.notifications (person_id, alert_type, channel, title, link_path, decision_id, status, send_after)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [alert.personId, alert.alertType, channel, alert.title, alert.linkPath, alert.decisionId ?? null,
       held && channel === "sms" ? "held_quiet_hours" : "queued", held && channel === "sms" ? holdUntil!.toISOString() : new Date().toISOString()],
    );
    results[channel] = held && channel === "sms" ? "held_quiet_hours" : await sendOne(sql, log, providers, row!.id);
  }
  return results;
}

/** Send one queued notification. Records the outcome on the row. */
export async function sendOne(sql: Sql, log: Logger, providers: { live: Providers; stub: Providers }, notificationId: string): Promise<string> {
  const [n] = await sql<{ id: string; person_id: string; channel: string; title: string; link_path: string | null; attempts: number }>(
    `update public.notifications set attempts = attempts + 1 where id = $1 and status in ('queued', 'held_quiet_hours', 'failed')
     returning id, person_id, channel, title, link_path, attempts`, [notificationId]);
  if (!n) return "skipped";
  const setStatus = (status: string, extra: { provider_message_id?: string; error?: string } = {}) =>
    sql(`update public.notifications set status = $2, provider_message_id = coalesce($3, provider_message_id), error = $4,
           sent_at = case when $2 in ('sent', 'stub_logged') then now() else sent_at end where id = $1`,
        [n.id, status, extra.provider_message_id ?? null, extra.error ?? null]);
  try {
    if (n.channel === "sms") {
      const [c] = await sql<{ phone_e164: string; status: string }>(`select phone_e164, status from public.sms_consents where person_id = $1`, [n.person_id]);
      if (!c || c.status !== "opted_in") {
        await setStatus("skipped_opted_out");
        return "skipped_opted_out";
      }
      const body = `Book and Gather: ${n.title}${n.link_path ? `. Open: ${await shortLink(sql, n.person_id, n.link_path)}` : ""}`;
      const live = await flag(sql, "sms.live");
      const provider = live ? providers.live.sms : providers.stub.sms;
      const res = await provider.send(c.phone_e164, body, workerUrl() ? `${workerUrl()}/twilio/status` : undefined);
      await sql(`update public.notifications set body = $2 where id = $1`, [n.id, body]);
      await setStatus(res.stub ? "stub_logged" : "sent", { provider_message_id: res.id });
      return res.stub ? "stub_logged" : "sent";
    }
    if (n.channel === "email") {
      const [p] = await sql<{ email: string | null }>(`select email from public.people where id = $1`, [n.person_id]);
      if (!p?.email) {
        await setStatus("skipped_no_channel");
        return "skipped_no_channel";
      }
      const live = await flag(sql, "email.live");
      const provider = live ? providers.live.email : providers.stub.email;
      const text = `${n.title}\n\n${n.link_path ? `Open it here: ${appUrl()}${n.link_path}` : ""}\n\nYou can change which alerts you get under "Me" in the app.`;
      const res = await provider.send(p.email, n.title, text);
      await setStatus(res.stub ? "stub_logged" : "sent", { provider_message_id: res.id });
      return res.stub ? "stub_logged" : "sent";
    }
    // Web push needs browser keys (VAPID) and a push library: approved later. Recorded for now.
    await setStatus("stub_logged");
    return "stub_logged";
  } catch (e) {
    const message = e instanceof Error ? e.message : "send failed";
    await setStatus("failed", { error: message.slice(0, 300) });
    log.error({ notificationId: n.id, channel: n.channel, err: message }, "notification failed");
    return "failed";
  }
}

/** Send alerts whose quiet hours have ended, and retry recent failures. */
export async function sweepNotifications(sql: Sql, log: Logger, providers: { live: Providers; stub: Providers }) {
  const due = await sql<{ id: string }>(
    `select id from public.notifications
     where (status = 'held_quiet_hours' and send_after <= now())
        or (status = 'failed' and attempts < 5 and created_at > now() - interval '1 day')
     order by send_after limit 100`);
  for (const d of due) await sendOne(sql, log, providers, d.id);
  return due.length;
}

/** Text a 6-digit code to confirm a newly entered number. */
export async function sendSmsConfirmation(sql: Sql, log: Logger, providers: { live: Providers; stub: Providers }, personId: string) {
  const [c] = await sql<{ phone_e164: string; status: string }>(`select phone_e164, status from public.sms_consents where person_id = $1`, [personId]);
  if (!c || c.status !== "pending") return { skipped: true };
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await sql(`update public.sms_consents set confirm_code_hash = $2, confirm_expires_at = now() + interval '30 minutes' where person_id = $1`, [
    personId, createHash("sha256").update(code).digest("hex"),
  ]);
  const body = `Book and Gather: your code to turn on text alerts is ${code}. Reply STOP to opt out, HELP for help.`;
  const live = await flag(sql, "sms.live");
  const res = await (live ? providers.live.sms : providers.stub.sms).send(c.phone_e164, body);
  // In stub mode the code is shown to the person on their own "Me" page (texts aren't live yet).
  await sql(
    `insert into public.notifications (person_id, alert_type, channel, title, body, status, provider_message_id, sent_at)
     values ($1, 'sms_confirmation', 'sms', 'Text alert confirmation code', $2, $3, $4, now())`,
    [personId, res.stub ? body : "Confirmation code sent.", res.stub ? "stub_logged" : "sent", res.id],
  );
  log.info({ personId, stub: res.stub }, "sms confirmation sent");
  return { sent: true };
}

/** Twilio inbound reply: STOP / START / HELP. */
export async function handleInboundSms(sql: Sql, from: string, keyword: "stop" | "start" | "help" | null): Promise<string> {
  const rows = await sql<{ person_id: string; status: string }>(`select person_id, status from public.sms_consents where phone_e164 = $1`, [from]);
  if (keyword === "stop") {
    for (const r of rows) {
      await sql(`update public.sms_consents set status = 'opted_out', opted_out_at = now() where person_id = $1`, [r.person_id]);
      await sql(`insert into public.sms_consent_events (person_id, phone_e164, event, source) values ($1, $2, 'stopped_by_reply', 'sms_reply')`, [r.person_id, from]);
    }
    return "You're unsubscribed from Book and Gather alerts. Reply START to resubscribe.";
  }
  if (keyword === "start") {
    for (const r of rows) {
      await sql(`update public.sms_consents set status = 'opted_in', opted_in_at = now(), opted_out_at = null where person_id = $1`, [r.person_id]);
      await sql(`insert into public.sms_consent_events (person_id, phone_e164, event, source) values ($1, $2, 'opted_in_by_reply', 'sms_reply')`, [r.person_id, from]);
    }
    return "You're resubscribed to Book and Gather alerts. Reply STOP to opt out.";
  }
  if (keyword === "help") {
    for (const r of rows) await sql(`insert into public.sms_consent_events (person_id, phone_e164, event, source) values ($1, $2, 'help', 'sms_reply')`, [r.person_id, from]);
    return "Book and Gather staff alerts. Change settings in the app under Me. Reply STOP to opt out.";
  }
  return "";
}

/** Twilio delivery status callback. */
export async function handleSmsStatus(sql: Sql, messageSid: string, status: string, errorCode?: string) {
  const mapped = status === "delivered" ? "delivered" : ["failed", "undelivered"].includes(status) ? "failed" : null;
  if (!mapped) return;
  await sql(
    `update public.notifications set status = $2, delivered_at = case when $2 = 'delivered' then now() else delivered_at end,
       error = case when $2 = 'failed' then $3 else error end where provider_message_id = $1`,
    [messageSid, mapped, errorCode ? `Twilio error ${errorCode}` : null],
  );
}
