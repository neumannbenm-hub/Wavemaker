import { expect, test } from "@playwright/test";
import { runQueue, signIn, signInOwner, sql, waitForSql } from "./helpers";

const WARREN = "d0000000-0000-4000-8000-000000000005"; // stands in for The Warren (Mews)
const HOTEL_A = "d0000000-0000-4000-8000-000000000004";
const ATTENDANT = "b0000000-0000-4000-8000-000000000008";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function synced() {
  await runQueue("sync.tick");
  // Tasks made by the sync itself (other tests may have added their own test tasks).
  await waitForSql(`select 1 from public.jobs where property_id = $1 and source = 'generated' and (task_key like 'dep:%' or task_key like 'stay:%')`, [WARREN], 30_000);
}

test("room tasks are created from bookings for the pilot only, follow editable settings, and re-time and move with the stay", async ({ page }) => {
  await synced();
  const [{ n }] = (await sql<{ n: number }>(`select count(*)::int as n from public.jobs where property_id = $1 and task_type is not null`, [HOTEL_A])) as [{ n: number }];
  expect(n).toBe(0); // other hotels wait until their automatic tasks are switched on

  // Stayovers follow the hotel's own cadence: switch to "only on request", preview, then apply.
  await signInOwner(page);
  await page.goto(`/hotels/${WARREN}/settings`);
  const form = page.getByTestId("hotel-settings-form");
  await form.locator("select[name=stayover_every_days]").selectOption("0");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toContainText("Saved");
  await page.getByRole("button", { name: "Preview today & tomorrow" }).click();
  await expect(page.getByTestId("preview-counts")).toContainText(/[1-9]\d* cancelled/);
  await expect(page.getByTestId("preview-plan")).not.toContainText("Stayover service");
  const [{ before }] = (await sql<{ before: number }>(`select count(*)::int as before from public.jobs where property_id = $1 and task_type = 'stayover' and status <> 'cancelled'`, [WARREN])) as [{ before: number }];
  expect(before).toBeGreaterThan(0); // a preview changes nothing
  await page.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("plan-preview").getByRole("status")).toContainText("Applied");
  const [{ after }] = (await sql<{ after: number }>(`select count(*)::int as after from public.jobs where property_id = $1 and task_type = 'stayover' and status <> 'cancelled'`, [WARREN])) as [{ after: number }];
  expect(after).toBe(0);
  await form.locator("select[name=stayover_every_days]").selectOption("1");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toContainText("Saved");

  // A late checkout re-times its clean. (The test uses its own booking: the timed sync rewrites the
  // sample booking system's stays, as a real sync would, so editing one of those could be undone mid-test.)
  const ext = `TEST-RETIME-${Date.now()}`;
  await sql(`insert into public.reservations (property_id, unit_id, system, external_id, check_in, check_out, status, guest_name, is_sample)
    values ($1, (select id from public.units where property_id = $1 and name = '201'), 'mews', $2,
      (now() at time zone 'America/New_York')::date - 1, (now() at time zone 'America/New_York')::date, 'booked', 'Sample Guest Retime', true)`, [WARREN, ext]);
  await runQueue("hk.plan", { propertyId: WARREN });
  const [dep] = (await waitForSql(`select id from public.jobs where property_id = $1 and task_key = $2`, [WARREN, `dep:${ext}`])) as { id: string }[];
  await sql(`update public.reservations set check_out_time = '13:30' where external_id = $1`, [ext]);
  await runQueue("hk.plan", { propertyId: WARREN });
  const [moved] = await sql<{ local: string }>(`select to_char(window_start at time zone 'America/New_York', 'HH24:MI') as local from public.jobs where id = $1`, [dep!.id]);
  expect(moved!.local).toBe("13:30");
  // Done with it: the stay is canceled, so its clean drops off today's board.
  await sql(`update public.reservations set status = 'canceled' where external_id = $1`, [ext]);
  await runQueue("hk.plan", { propertyId: WARREN });

  // A room move creates the clean for the room the guest left.
  const [stay] = await sql<{ external_id: string; unit_id: string }>(
    `select external_id, unit_id from public.reservations where property_id = $1 and unit_id is not null and status = 'booked' order by check_in limit 1`, [WARREN]);
  await sql(`insert into public.pms_events (system, property_id, event_id, event_type, payload, is_sample)
             values ('mews', $1, 'test:move:' || $2, 'room_moved', jsonb_build_object('reservation', $2::text, 'from_unit', $3::text, 'to_unit', $3::text,
               'day', (now() at time zone 'America/New_York')::date::text), true)`, [WARREN, stay!.external_id, stay!.unit_id]);
  await runQueue("hk.plan", { propertyId: WARREN });
  await waitForSql(`select 1 from public.jobs where property_id = $1 and task_type = 'room_move' and task_key = $2`, [WARREN, `move:${stay!.external_id}:${stay!.unit_id}`]);
  await runQueue("hk.plan", { propertyId: WARREN }); // replaying changes nothing
  const [{ moves }] = (await sql<{ moves: number }>(`select count(*)::int as moves from public.jobs where property_id = $1 and task_type = 'room_move'`, [WARREN])) as [{ moves: number }];
  expect(moves).toBe(1);

  // A room blocked in the booking system gets one work order (not one per sync).
  await sql(`insert into public.reservations (property_id, unit_id, system, external_id, check_in, check_out, status, is_sample)
             values ($1, (select id from public.units where property_id = $1 and name = '202'), 'mews', 'TEST-BLOCK-1',
                     (now() at time zone 'America/New_York')::date, (now() at time zone 'America/New_York')::date + 2, 'blocked', true)`, [WARREN]);
  await runQueue("hk.plan", { propertyId: WARREN });
  await runQueue("hk.plan", { propertyId: WARREN });
  const [{ wo }] = (await sql<{ wo: number }>(`select count(*)::int as wo from public.items where property_id = $1 and type = 'work_order' and source = 'pms_block'`, [WARREN])) as [{ wo: number }];
  expect(wo).toBe(1);
});

test("a finished clean marks the room clean and creates its inspection; an overloaded attendant raises a decision", async ({ browser }) => {
  test.setTimeout(150_000);
  await synced();
  // Give the attendant just 30 minutes today, so two rooms is too much.
  await sql(`update public.availability_rules set archived_at = now() where person_id = $1 and archived_at is null`, [ATTENDANT]);
  await sql(`insert into public.availability_rules (person_id, weekday, start_time, end_time, is_sample)
             values ($1, extract(dow from (now() at time zone 'America/New_York'))::int, '08:00', '08:30', true)`, [ATTENDANT]);

  const owner = await (await browser.newContext()).newPage();
  await signInOwner(owner);
  await owner.goto(`/hotels/${WARREN}/assign`);
  await expect(owner.getByTestId("live-indicator")).toHaveAttribute("data-live", "yes", { timeout: 15_000 });
  const unassigned = owner.getByTestId("assign-col-unassigned");
  const target = owner.getByTestId(`assign-col-${ATTENDANT}`);
  const first = unassigned.locator("li").first();
  const room = (await first.getAttribute("data-testid"))!;
  await first.dragTo(target);
  await expect(target.getByTestId(room)).toBeVisible();
  await unassigned.locator("li").first().dragTo(target);
  await expect(owner.getByTestId("decision-card").filter({ hasText: "minutes available today" }).first()).toBeVisible();

  // The attendant cleans the first room on their phone.
  const [job] = await sql<{ id: string; unit_id: string; task_key: string }>(
    `select id, unit_id, task_key from public.jobs where property_id = $1 and assignee_person_id = $2 and kind = 'hk_room' and status = 'scheduled'
       and (task_key like 'dep:%' or task_key like 'stay:%') order by priority_rank limit 1`, [WARREN, ATTENDANT]);
  const att = await (await browser.newContext()).newPage();
  await signIn(att, "attendant1@sample.test");
  await att.goto(`/field/rooms/${job!.id}`);
  await att.getByRole("button", { name: "Start" }).click();
  await waitForSql(`select 1 from public.units where id = $1 and hk_status = 'in_progress'`, [job!.unit_id]);
  const list = att.getByTestId("room-checklist");
  for (const box of await list.getByRole("checkbox").all()) await box.check();
  for (const input of await list.locator('input[type="file"]').all()) await input.setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
  await att.getByRole("button", { name: "Finish room" }).click();
  await waitForSql(`select 1 from public.units where id = $1 and hk_status = 'clean'`, [job!.unit_id]);
  await waitForSql(`select 1 from public.jobs where task_key = $1 and kind = 'inspection'`, [`${job!.task_key}:inspect`]);
});
