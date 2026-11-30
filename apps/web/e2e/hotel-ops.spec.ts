import { expect, test } from "@playwright/test";
import { signInOwner, sql } from "./helpers";

// Test bookings are cancelled afterwards so the housekeeping planner in other tests doesn't plan around them.
test.afterEach(async () => {
  await sql(`update public.reservations set status = 'canceled' where external_id like 'TEST-TODAY-%' or external_id like 'TEST-LABOR-%'`);
});

const WARREN = "d0000000-0000-4000-8000-000000000005"; // stands in for The Warren (Mews)
const ATTENDANT = "b0000000-0000-4000-8000-000000000008";
const TZ_TODAY = `(now() at time zone 'America/New_York')::date`;

test("Today shows arriving guests whose room isn't ready and each attendant's progress; a finished clean draws supplies down", async ({ page }) => {
  // Room 102 has a guest arriving today and isn't clean yet; the attendant has it to do.
  await sql(`update public.units set hk_status = 'dirty' where property_id = $1 and name = '102'`, [WARREN]);
  await sql(`insert into public.reservations (property_id, unit_id, system, external_id, check_in, check_out, status, guest_name, is_sample)
    values ($1, (select id from public.units where property_id = $1 and name = '102'), 'mews', 'TEST-TODAY-' || gen_random_uuid(), ${TZ_TODAY}, ${TZ_TODAY} + 2, 'booked', 'Sample Guest Today', true)`, [WARREN]);
  const [job] = await sql<{ id: string }>(
    `insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, priority_rank, assignee_person_id, status, source, is_sample)
     values ('hk_room', 'departure', 'test:today:' || gen_random_uuid(), 'Checkout clean · room 102', $1, (select id from public.units where property_id = $1 and name = '102'),
       now(), now() + interval '2 hours', 35, 900, $2, 'scheduled', 'generated', true) returning id`, [WARREN, ATTENDANT]);

  await signInOwner(page);
  await page.goto(`/hotels/${WARREN}`);
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page).toHaveURL(new RegExp(`/hotels/${WARREN}/today`));
  await expect(page.getByTestId("today-arrivals")).toContainText("Room 102");
  await expect(page.getByTestId("today-attendants").getByTestId("attendant-Test Room Attendant 1")).toBeVisible();

  // Each checkout clean uses 3 shampoo (an editable setting on the hotel's supplies).
  await page.goto(`/properties/${WARREN}/supplies`);
  const row = page.getByTestId("supply-Shampoo");
  await row.getByText("Edit").click();
  const form = row.locator("form").filter({ has: page.getByLabel("Used per checkout clean") });
  await form.getByLabel("Used per checkout clean").fill("3");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved.");
  await expect(page.getByTestId("usage-Shampoo")).toContainText("3 checkout");
  const before = (await sql<{ n: number }>(`select on_hand as n from public.supply_items where property_id = $1 and name = 'Shampoo' and archived_at is null`, [WARREN]))[0]!.n;
  await sql(`update public.jobs set status = 'completed', checked_out_at = now() where id = $1`, [job!.id]);
  // (The finished clean made an inspection; cancel it so it doesn't sit on other tests' boards.)
  await sql(`update public.jobs set status = 'cancelled' where parent_job_id = $1 and status <> 'completed'`, [job!.id]);
  const after = (await sql<{ n: number }>(`select on_hand as n from public.supply_items where property_id = $1 and name = 'Shampoo' and archived_at is null`, [WARREN]))[0]!.n;
  expect(after).toBe(Math.max(0, before - 3));
  const [usage] = await sql<{ quantity: string }>(`select quantity::text from public.supply_usage u join public.supply_items s on s.id = u.supply_item_id where u.job_id = $1 and s.name = 'Shampoo'`, [job!.id]);
  expect(Number(usage!.quantity)).toBe(3);
});

test("the labor report gives minutes per occupied room and each attendant against the standard", async ({ page }) => {
  // A finished checkout clean with 40 minutes on task (the start-to-finish span was an hour: 20 minutes paused).
  const [job] = await sql<{ id: string }>(
    `insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, assignee_person_id, status, source, is_sample)
     values ('hk_room', 'departure', 'test:labor:' || gen_random_uuid(), 'Checkout clean · room 101', $1, (select id from public.units where property_id = $1 and name = '101'),
       now() - interval '2 hours', now() + interval '2 hours', 35, $2, 'scheduled', 'generated', true) returning id`, [WARREN, ATTENDANT]);
  await sql(`insert into public.time_entries (job_id, person_id, property_id, started_at, ended_at, is_sample) values
    ($1, $2, $3, now() - interval '70 minutes', now() - interval '50 minutes', true), ($1, $2, $3, now() - interval '30 minutes', now() - interval '10 minutes', true)`, [job!.id, ATTENDANT, WARREN]);
  await sql(`update public.jobs set status = 'completed', checked_in_at = now() - interval '70 minutes', checked_out_at = now() - interval '10 minutes' where id = $1`, [job!.id]);
  await sql(`update public.jobs set status = 'cancelled' where parent_job_id = $1 and status <> 'completed'`, [job!.id]);
  await sql(`insert into public.reservations (property_id, unit_id, system, external_id, check_in, check_out, status, guest_name, is_sample)
    values ($1, (select id from public.units where property_id = $1 and name = '101'), 'mews', 'TEST-LABOR-' || gen_random_uuid(), ${TZ_TODAY}, ${TZ_TODAY} + 1, 'booked', 'Sample Guest Labor', true)`, [WARREN]);

  await signInOwner(page);
  await page.goto(`/hotels/${WARREN}/labor`);
  await expect(page.getByTestId("labor-mpor")).not.toContainText("—");
  await expect(page.getByTestId("labor-people").getByTestId("labor-person-Test Room Attendant 1")).toBeVisible();

  const target = page.getByTestId("labor-target");
  await target.getByLabel("Target cleaning minutes per occupied room").fill("25");
  await target.getByRole("button", { name: "Save" }).click();
  await expect(target.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(page.getByTestId("labor-summary")).toContainText("Target 25");
});
