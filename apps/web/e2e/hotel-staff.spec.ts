import { expect, test } from "@playwright/test";
import { runQueue, signIn, sql, waitForSql } from "./helpers";

const WARREN = "d0000000-0000-4000-8000-000000000005";
const ATTENDANT = "b0000000-0000-4000-8000-000000000008";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/** Give the attendant one checkout room for today (whatever day the test runs). */
async function assignRoom(roomName: string, key: string) {
  const [j] = await sql<{ id: string }>(
    `insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, priority_rank, assignee_person_id, status, source, is_sample)
     values ('hk_room', 'departure', $3, 'Checkout clean · room ' || $2, $1, (select id from public.units where property_id = $1 and name = $2),
       ((now() at time zone 'America/New_York')::date + time '11:00') at time zone 'America/New_York',
       ((now() at time zone 'America/New_York')::date + time '15:00') at time zone 'America/New_York', 35, 900, $4, 'scheduled', 'generated', true)
     on conflict (property_id, task_key) where task_key is not null and archived_at is null do update set status = 'scheduled', assignee_person_id = $4
     returning id`, [WARREN, roomName, key, ATTENDANT]);
  await sql(`update public.units set hk_status = 'dirty' where property_id = $1 and name = $2`, [WARREN, roomName]);
  return j!.id;
}

test("an attendant finishes a room in airplane mode and it syncs correctly afterwards", async ({ page, context }, info) => {
  const room = info.project.name === "iphone" ? "203" : "204";
  const jobId = await assignRoom(room, `test:offline:${info.project.name}:${Date.now()}`);
  await signIn(page, "attendant1@sample.test");
  await page.goto("/field/rooms");
  await expect(page.getByTestId(`my-room-${room}`)).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 15_000 }).catch(() => {});
  await page.reload(); // now the service worker controls the page and downloads the day's rooms
  await page.waitForTimeout(3000);

  await context.setOffline(true);
  await page.getByTestId(`my-room-${room}`).click(); // opens from the copy on the phone
  await expect(page.getByTestId("room-task-title")).toContainText(room);
  await expect(page.getByTestId("sync-status")).toContainText("No signal");

  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("room-task-status")).toHaveText("Working");
  await expect(page.getByRole("button", { name: "Finish room" })).toBeDisabled(); // checklist first
  const list = page.getByTestId("room-checklist");
  for (const box of await list.getByRole("checkbox").all()) await box.check();
  for (const input of await list.locator('input[type="file"]').all()) await input.setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
  await expect(list.getByText("Saved on this phone, uploads with signal").first()).toBeVisible();

  await page.getByTestId("room-problem").getByText("Report a problem").click();
  await page.getByTestId("room-problem").getByLabel("What's wrong?").fill("Sample: lamp flickers");
  await page.getByTestId("room-problem").getByRole("button", { name: "Send" }).click();
  await page.getByTestId("room-lost").getByText("Lost & found").click();
  await page.getByTestId("room-lost").getByLabel("What did you find?").fill("Sample: phone charger");
  await page.getByTestId("room-lost").getByLabel("Where did you put it?").fill("Housekeeping closet, floor 2");
  await page.getByTestId("room-lost").getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Finish room" }).click();
  await expect(page.getByTestId("room-task-status")).toHaveText("Done");
  await expect(page.getByTestId("sync-count")).not.toHaveAttribute("data-waiting", "0");
  const [{ status }] = (await sql<{ status: string }>(`select status from public.jobs where id = $1`, [jobId])) as [{ status: string }];
  expect(status).toBe("scheduled"); // nothing reached the server while offline

  // Back online: photos upload, then the actions are applied in order.
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await waitForSql(`select 1 from public.jobs where id = $1 and status = 'completed'`, [jobId], 30_000);
  await expect(page.getByTestId("sync-count")).toHaveAttribute("data-waiting", "0", { timeout: 15_000 });
  await waitForSql(`select 1 from public.units where property_id = $1 and name = $2 and hk_status = 'clean'`, [WARREN, room]);
  await waitForSql(`select 1 from public.time_entries where job_id = $1 and ended_at is not null and source = 'offline'`, [jobId]);
  await waitForSql(`select 1 from public.items where job_id is null and type = 'work_order' and title = $1`, [`Room ${room}: Sample: lamp flickers`]).catch(async () =>
    waitForSql(`select 1 from public.items where type = 'work_order' and title = $1`, [`Room ${room}: Sample: lamp flickers`]));
  await waitForSql(`select 1 from public.lost_found_items where job_id = $1 and description = 'Sample: phone charger'`, [jobId]);
});

test("Spanish changes the staff screens and the checklist; a reassigned room shows a clear conflict", async ({ page, context }, info) => {
  const room = info.project.name === "iphone" ? "201" : "202";
  const jobId = await assignRoom(room, `test:es:${info.project.name}:${Date.now()}`);
  await sql(`update public.user_preferences set language = 'es' where person_id = $1`, [ATTENDANT]);
  try {
    await signIn(page, "attendant1@sample.test");
    await context.addCookies([{ name: "locale", value: "es", url: "http://127.0.0.1:3000" }]);
    await page.goto("/field/rooms");
    await expect(page.getByRole("heading", { name: "Mis habitaciones" })).toBeVisible();
    await page.getByTestId(`my-room-${room}`).click();
    await expect(page.getByRole("button", { name: "Empezar" })).toBeVisible();
    await expect(page.getByTestId("room-checklist")).toContainText("Cama deshecha y hecha con sábanas limpias");

    // Offline: start the room; meanwhile a supervisor gives it to someone else.
    await context.setOffline(true);
    await page.getByRole("button", { name: "Empezar" }).click();
    await sql(`update public.jobs set assignee_person_id = 'b0000000-0000-4000-8000-000000000004' where id = $1`, [jobId]);
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByTestId("sync-conflicts")).toContainText("someone else", { timeout: 20_000 });
  } finally {
    await sql(`update public.user_preferences set language = 'en' where person_id = $1`, [ATTENDANT]);
  }
});

void runQueue;
