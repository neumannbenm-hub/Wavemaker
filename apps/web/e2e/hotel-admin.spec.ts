import { expect, test } from "@playwright/test";
import { signIn, signInOwner, sql } from "./helpers";

const WARREN = "d0000000-0000-4000-8000-000000000005";
const ATTENDANT = "b0000000-0000-4000-8000-000000000008";

test("a supervisor makes a King-room checklist with Spanish wording that attendants see", async ({ browser }) => {
  const owner = await (await browser.newContext()).newPage();
  await signInOwner(owner);
  await owner.goto(`/hotels/${WARREN}/checklists`);
  const copy = owner.getByTestId("copy-template-form");
  await copy.getByLabel("Checklist").selectOption({ label: "Hotel room: checkout clean" });
  await copy.getByLabel("Only for room type (optional)").selectOption("King");
  await copy.getByRole("button", { name: "Make this hotel's copy" }).click();
  await expect(copy.getByRole("status")).toContainText("Copied");
  const spanish = owner.getByLabel("Spanish: Toilet, shower and sink cleaned and disinfected").first();
  await spanish.fill("Inodoro, ducha y lavabo (habitación King)");
  await spanish.locator("xpath=ancestor::form").getByRole("button", { name: "Save" }).click();

  // An attendant (Spanish) opens a King room: this hotel's King copy, in Spanish.
  const [job] = await sql<{ id: string }>(
    `insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, assignee_person_id, status, source, is_sample)
     values ('hk_room', 'departure', 'test:king:' || gen_random_uuid(), 'Checkout clean · room 101', $1, (select id from public.units where property_id = $1 and name = '101'),
       now(), now() + interval '4 hours', 35, $2, 'scheduled', 'generated', true) returning id`, [WARREN, ATTENDANT]);
  const ctx = await browser.newContext();
  const att = await ctx.newPage();
  await signIn(att, "attendant1@sample.test");
  await ctx.addCookies([{ name: "locale", value: "es", url: "http://127.0.0.1:3000" }]);
  await att.goto(`/field/rooms/${job!.id}`);
  await expect(att.getByTestId("room-checklist")).toContainText("Inodoro, ducha y lavabo (habitación King)");
});

test("lost & found items are matched to the guest's stay and closed out", async ({ page }) => {
  const [stay] = await sql<{ id: string; unit_id: string }>(
    `insert into public.reservations (property_id, unit_id, system, external_id, check_in, check_out, status, guest_name, is_sample)
     values ($1, (select id from public.units where property_id = $1 and name = '102'), 'mews', 'TEST-LF-' || gen_random_uuid(),
             current_date - 2, current_date, 'booked', 'Sample Guest LF', true) returning id, unit_id`, [WARREN]);
  await sql(`insert into public.lost_found_items (property_id, unit_id, description, found_at, found_by, storage_spot, is_sample)
             select $1, $2, 'Sample: silver watch', (r.check_out::timestamp + time '12:00') at time zone 'America/New_York', $3, 'Front desk safe', true
             from public.reservations r where r.id = $4`, [WARREN, stay!.unit_id, ATTENDANT, stay!.id]);
  await signInOwner(page);
  await page.goto(`/hotels/${WARREN}/lost-found`);
  const card = page.getByTestId("lost-found").locator("section").filter({ hasText: "Sample: silver watch" });
  await card.getByLabel("Guest's stay").selectOption(stay!.id);
  await card.getByLabel("Status").selectOption("returned");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("status")).toHaveText("Saved.");
  const [row] = await sql<{ status: string; matched_reservation_id: string }>(`select status, matched_reservation_id from public.lost_found_items where description = 'Sample: silver watch'`);
  expect(row).toEqual({ status: "returned", matched_reservation_id: stay!.id });
});
