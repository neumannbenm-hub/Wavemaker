import { expect, test } from "@playwright/test";
import { twilioSignature } from "@bg/integrations";
import { runQueue, signIn, sql, waitForSql } from "./helpers";

const CLEANER = "b0000000-0000-4000-8000-000000000004";
const OWNER = "b0000000-0000-4000-8000-000000000001";

test("a cleaner opts in to texts with a confirmation code, and a STOP reply opts them out", async ({ page, request }) => {
  await signIn(page, "cleaner1@sample.test");
  await page.goto("/me");
  const optin = page.getByTestId("sms-optin-form");
  await optin.getByLabel("My mobile number").fill("(555) 010-0144");
  await optin.getByRole("checkbox").check();
  await optin.getByRole("button", { name: "Text me a code" }).click();
  await expect(optin.getByRole("status")).toContainText("We texted you");

  // Texts aren't live, so the code shows in the person's own alert list (test mode).
  const [row] = await waitForSql(`select body from public.notifications where person_id = $1 and alert_type = 'sms_confirmation'`, [CLEANER]);
  const code = String(row!.body).match(/\b(\d{6})\b/)![1]!;
  await page.reload();
  const confirm = page.getByTestId("sms-confirm-form");
  await confirm.getByLabel("6-digit code").fill(code);
  await confirm.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("sms-status")).toContainText("+15550100144");

  // An unsigned webhook is rejected.
  const params = { From: "+15550100144", Body: "STOP", MessageSid: "SMtest" };
  const bad = await request.post("http://127.0.0.1:8080/twilio/inbound", { form: params, headers: { "x-twilio-signature": "nope" } });
  expect(bad.status()).toBe(403);
  // A signed STOP opts out immediately.
  const sig = twilioSignature("test-token-not-real", "http://127.0.0.1:8080/twilio/inbound", params);
  const ok = await request.post("http://127.0.0.1:8080/twilio/inbound", { form: params, headers: { "x-twilio-signature": sig } });
  expect(ok.status()).toBe(200);
  expect(await ok.text()).toContain("unsubscribed");
  expect((await sql<{ status: string }>(`select status from public.sms_consents where person_id = $1`, [CLEANER]))[0]!.status).toBe("opted_out");

  // An opted-out number gets no texts.
  await sql(`delete from pgboss.job where name = 'notify.send'`).catch(() => {});
  await runQueue("notify.send", { personId: CLEANER, alertType: "job_assigned", title: "New job: Sample test", linkPath: "/schedule" });
  const sms = await sql<{ status: string }>(`select status from public.notifications where person_id = $1 and alert_type = 'job_assigned' and channel = 'sms' order by created_at desc limit 1`, [CLEANER]);
  expect(sms[0]!.status).toBe("skipped_opted_out");
});

test("a stale decision reminds, then escalates by text, push and email, respecting quiet hours", async () => {
  // Owner has texts on; quiet hours off for the first part.
  await sql(`insert into public.sms_consents (person_id, phone_e164, status, opted_in_at) values ($1, '+15550100101', 'opted_in', now())
             on conflict (person_id) do update set status = 'opted_in'`, [OWNER]);
  await sql(`update public.user_preferences set quiet_hours_start = null, quiet_hours_end = null where person_id = $1`, [OWNER]);
  const [d] = await sql<{ id: string }>(`
    insert into public.decisions (kind, title, home_entity_type, home_entity_id, property_id, assigned_role, assigned_person, created_at, due_at, is_sample)
    values ('schedule_conflict', 'Sample stale decision', 'job', null, 'd0000000-0000-4000-8000-000000000001', 'owner', $1,
            now() - interval '3 hours', now() + interval '1 hour', true) returning id`, [OWNER]);

  await runQueue("decisions.sweep");
  await waitForSql(`select 1 from public.decision_events where decision_id = $1 and event = 'reminded'`, [d!.id]);
  await waitForSql(`select 1 from public.notifications where decision_id = $1 and alert_type = 'decision_reminder'`, [d!.id]);

  await sql(`update public.decisions set due_at = now() - interval '1 minute' where id = $1`, [d!.id]);
  await runQueue("decisions.sweep");
  await waitForSql(`select 1 from public.decision_events where decision_id = $1 and event = 'escalated'`, [d!.id]);
  const esc = await waitForSql(
    `select array_agg(channel || ':' || status order by channel) as c from public.notifications where decision_id = $1 and alert_type = 'decision_escalation' having count(*) >= 3`, [d!.id]);
  expect(esc[0]!.c).toEqual(["email:stub_logged", "push:stub_logged", "sms:stub_logged"]);

  // Quiet hours now: the next escalation text is held, not sent.
  await sql(`update public.user_preferences set timezone = 'UTC',
               quiet_hours_start = (now() at time zone 'UTC' - interval '1 hour')::time,
               quiet_hours_end = (now() at time zone 'UTC' + interval '1 hour')::time,
               allow_urgent_during_quiet_hours = false where person_id = $1`, [OWNER]);
  await sql(`update public.decisions set escalated_at = now() - interval '2 days' where id = $1`, [d!.id]);
  await runQueue("decisions.sweep");
  const held = await waitForSql(
    `select status from public.notifications where decision_id = $1 and alert_type = 'decision_escalation' and channel = 'sms' and status = 'held_quiet_hours'`, [d!.id]);
  expect(held.length).toBe(1);
});
