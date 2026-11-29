import { expect, test } from "@playwright/test";
import { signInOwner, sql, waitForSql } from "./helpers";

const WARREN = "d0000000-0000-4000-8000-000000000005"; // stands in for The Warren (Mews)
const ATTENDANT = "b0000000-0000-4000-8000-000000000008";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("a failed inspection sends the room back with a re-clean of the failed items, rolls up by attendant, and is in the audit trail", async ({ page }) => {
  test.setTimeout(120_000);
  await signInOwner(page);

  // The hotel's inspection rules are editable: pass mark 90, every clean checked.
  await page.goto(`/hotels/${WARREN}/settings`);
  const rules = page.getByTestId("inspection-settings-form");
  await rules.getByLabel("Pass mark (out of 100)").fill("90");
  await rules.getByLabel("Spot-check share (%)").fill("100");
  await rules.getByRole("button", { name: "Save" }).click();
  await expect(rules.getByRole("status")).toContainText("Saved");

  // The attendant finishes room 103 (made directly; the phone flow is covered elsewhere): an inspection is waiting.
  const [clean] = await sql<{ id: string; unit_id: string }>(
    `insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, priority_rank, assignee_person_id, status, source, is_sample)
     values ('hk_room', 'departure', 'test:qc:' || gen_random_uuid(), 'Checkout clean · room 103', $1, (select id from public.units where property_id = $1 and name = '103'),
       now(), now() + interval '4 hours', 35, 5000, $2, 'scheduled', 'generated', true) returning id, unit_id`, [WARREN, ATTENDANT]);
  await sql(`update public.jobs set status = 'completed', checked_out_at = now() where id = $1`, [clean!.id]);
  const [ins] = (await waitForSql(`select id from public.jobs where parent_job_id = $1 and task_type = 'inspection'`, [clean!.id])) as { id: string }[];

  // The supervisor takes it from the quality page and inspects on their phone screen.
  await page.goto(`/hotels/${WARREN}/quality`);
  await page.getByTestId("qc-waiting").getByRole("button", { name: "Take inspection of room 103" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/field/rooms/${ins!.id}`));
  await page.getByRole("button", { name: "Start" }).click();
  const list = page.getByTestId("room-checklist");
  await expect(list.getByRole("button", { name: /^Pass: / }).first()).toBeEnabled();
  for (const pass of await list.getByRole("button", { name: /^Pass: / }).all()) await pass.click();
  await list.getByRole("button", { name: "Fail: Floors clean" }).click();
  await list.getByRole("button", { name: "Fail: Fixtures and lights working" }).click();
  await expect(page.getByTestId("inspection-fails")).toContainText("2 items fail");
  for (const input of await list.locator('input[type="file"]').all()) await input.setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Finish inspection" }).click();

  // Scored 7 of 9 points (77.8): failed. Back to dirty, a re-clean for the attendant with the failed item, a work order for the fixture.
  const [result] = (await waitForSql(
    `select id, score::text as score, passed from public.inspections where cleaned_job_id = $1`, [clean!.id], 30_000)) as { id: string; score: string; passed: boolean }[];
  expect(result!.score).toBe("77.8");
  expect(result!.passed).toBe(false);
  await waitForSql(`select 1 from public.units where id = $1 and hk_status = 'dirty'`, [clean!.unit_id]);
  const [reclean] = await sql<{ assignee_person_id: string; notes: string }>(
    `select assignee_person_id, notes from public.jobs where parent_job_id = $1 and task_type = 'reclean'`, [clean!.id]);
  expect(reclean!.assignee_person_id).toBe(ATTENDANT);
  expect(reclean!.notes).toBe("Failed: Floors clean");

  // The quality page rolls it up and lists the failure.
  await page.goto(`/hotels/${WARREN}/quality`);
  await expect(page.getByTestId("qc-by-attendant").getByTestId("qc-by-attendant-Test Room Attendant 1")).toBeVisible();
  await expect(page.getByTestId("qc-by-inspector").getByTestId("qc-by-inspector-Sample Owner")).toBeVisible();
  await expect(page.getByTestId("qc-by-room-type")).toContainText((await sql<{ room_type: string }>(`select room_type from public.units where id = $1`, [clean!.unit_id]))[0]!.room_type);
  const failures = page.getByTestId("qc-failures");
  await expect(failures).toContainText("Floors clean; Fixtures and lights working");
  await failures.getByRole("link", { name: "Room 103 · 77.8" }).first().click();

  // The detail: result, re-clean, work order, and the audit trail of every change.
  await expect(page).toHaveURL(new RegExp(`/quality/${result!.id}`));
  await expect(page.getByTestId("inspection-result")).toHaveText("Failed");
  await expect(page.getByTestId("inspection-reclean")).toContainText("Failed: Floors clean");
  await expect(page.getByTestId("inspection-work-orders")).toContainText("Room 103: Fixtures and lights working");
  const trail = page.getByTestId("inspection-trail");
  await expect(trail).toContainText("Inspection insert");
  await expect(trail).toContainText("Re-clean · room 103");
  await expect(trail).toContainText("Work order insert");
});

test("a used checklist is frozen; inspection points are edited in a new version", async ({ page }) => {
  await signInOwner(page);
  // Make sure the general inspection checklist has been used at least once.
  await sql(`insert into public.checklist_runs (job_id, template_id, template_version, is_sample)
    select j.id, t.id, t.version, true from public.jobs j, public.checklist_templates t
    where t.name = 'Hotel room: inspection' and t.property_id is null and t.archived_at is null
      and j.id = (select id from public.jobs where kind = 'other' or kind = 'turnover' order by created_at limit 1)
      and not exists (select 1 from public.checklist_runs r where r.template_id = t.id)
    on conflict do nothing`);
  await page.goto(`/hotels/${WARREN}/checklists`);
  const [tpl] = await sql<{ id: string; version: number }>(
    `select id, version from public.checklist_templates where name = 'Hotel room: inspection' and property_id is null and archived_at is null`);
  const box = page.getByTestId(`version-${tpl!.id}`);
  await expect(box).toContainText("This version has been used");
  await box.getByRole("button", { name: "Start new version" }).click();
  // The new version hasn't been used, so it is editable again.
  await expect(page.getByTestId(`version-${tpl!.id}`)).toHaveCount(0);
  const points = page.getByLabel("Points: Floors clean").first();
  await points.fill("2");
  await points.locator("xpath=ancestor::form").getByRole("button", { name: "Save" }).click();
  await expect(points.locator("xpath=ancestor::form").getByRole("status")).toHaveText("Saved.");
  const [after] = await sql<{ version: number; weight: string }>(
    `select t.version, i.weight::text from public.checklist_templates t join public.checklist_template_items i on i.template_id = t.id
     where t.name = 'Hotel room: inspection' and t.property_id is null and t.archived_at is null and i.label = 'Floors clean'`);
  expect(after!.version).toBe(tpl!.version + 1);
  expect(after!.weight).toBe("2.0");
  // Put the default back so scores in other tests stay as written (this version is unused, so it can change).
  await sql(`update public.checklist_template_items i set weight = 1 from public.checklist_templates t
    where t.id = i.template_id and t.name = 'Hotel room: inspection' and t.property_id is null and t.archived_at is null and i.label = 'Floors clean'`);
});
