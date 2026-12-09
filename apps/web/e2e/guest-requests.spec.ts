import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { signIn, signInOwner, sql, waitForSql } from "./helpers";

const WARREN = "d0000000-0000-4000-8000-000000000005"; // stands in for The Warren (Mews)
const ATTENDANT = "b0000000-0000-4000-8000-000000000008";

// This test's room task and requests are closed afterwards so other tests' boards aren't affected.
test.afterEach(async () => {
  await sql(`update public.jobs set status = 'cancelled' where task_key like 'test:req:%' and status <> 'completed'`);
  await sql(`update public.guest_requests set status = 'cancelled' where status in ('open', 'in_progress') and details like 'Sample:%'`);
});

test("a guest request goes to the right person: towels to the room's attendant, a repair to a work order", async ({ browser }) => {
  // The attendant has room 104 today.
  await sql(`insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, assignee_person_id, status, source, is_sample)
    values ('hk_room', 'stayover', 'test:req:' || gen_random_uuid(), 'Stayover · room 104', $1, (select id from public.units where property_id = $1 and name = '104'),
      now(), now() + interval '3 hours', 15, $2, 'scheduled', 'generated', true)`, [WARREN, ATTENDANT]);

  const owner = await (await browser.newContext()).newPage();
  await signInOwner(owner);
  await owner.goto(`/hotels/${WARREN}`);
  await owner.getByRole("link", { name: "Guest requests" }).click();
  const log = owner.getByTestId("log-request");
  await log.locator("select[name=unit_id]").selectOption({ label: "Room 104" });
  await log.getByLabel("Asked for").selectOption({ label: "Extra towels" });
  await log.getByLabel("Details (optional)").fill("Sample: two bath towels please");
  await log.getByLabel("How they asked").selectOption({ label: "By phone" });
  await log.getByRole("button", { name: "Log request" }).click();
  await expect(log.getByRole("status")).toContainText("Logged");
  const open = owner.getByTestId("open-requests");
  const towels = open.getByTestId("open-request").filter({ hasText: "Extra towels" }).first();
  await expect(towels).toContainText("Room 104");
  await expect(towels).toContainText("Test Room Attendant 1");

  // A repair request becomes a work order.
  await log.locator("select[name=unit_id]").selectOption({ label: "Room 104" });
  await log.getByLabel("Asked for").selectOption({ label: "Room too hot or cold" });
  await log.getByLabel("Details (optional)").fill("Sample: heater not working");
  await log.getByLabel(/Urgent/).check();
  await log.getByRole("button", { name: "Log request" }).click();
  await expect(log.getByRole("status")).toContainText("Logged");
  const heat = open.getByTestId("open-request").filter({ hasText: "Room too hot or cold" }).first();
  await expect(heat).toContainText("urgent");
  await expect(heat).toContainText("Maintenance");

  // The attendant sees the towels on their phone and marks them done.
  const att = await (await browser.newContext()).newPage();
  await signIn(att, "attendant1@sample.test");
  await att.goto("/field/rooms");
  const mine = att.getByTestId("my-requests").getByTestId("my-request").filter({ hasText: "Extra towels" }).first();
  await expect(mine).toContainText("two bath towels");
  await mine.getByRole("button", { name: "Done" }).click();
  await expect(att.getByTestId("my-requests").getByTestId("my-request").filter({ hasText: "two bath towels" })).toHaveCount(0);

  // Closing the work order closes the guest request.
  await owner.reload();
  await expect(owner.getByTestId("done-requests")).toContainText("Extra towels");
  await owner.getByTestId("open-request").filter({ hasText: "heater not working" }).first().getByRole("link", { name: "Work order" }).click();
  const update = owner.getByTestId("wo-update");
  await update.getByLabel("Status").selectOption("done");
  await update.getByLabel("What was done").fill("Reset the heater.");
  await update.getByRole("button", { name: "Save" }).click();
  await expect(update.getByRole("status")).toContainText("Closed");
  await waitForSql(`select 1 from public.guest_requests where details = 'Sample: heater not working' and status = 'done'`);

  await owner.goto(`/hotels/${WARREN}/today`);
  await expect(owner.getByTestId("today-stats")).toContainText("Guest requests open");
});

test("the hotel report adds up the period and downloads as a spreadsheet", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/hotels/${WARREN}/reports`);
  await expect(page.getByRole("heading", { name: "Weekly report" })).toBeVisible();
  for (const s of ["report-housekeeping", "report-quality", "report-maintenance", "report-requests"]) await expect(page.getByTestId(s)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByTestId("report-csv").click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv.split("\r\n")[0]).toBe("Section,Measure,Value");
  expect(csv).toContain("Housekeeping,Minutes per occupied room,");
  expect(csv).toMatch(/Guest requests,Requests,\d+/);
});

test("the go-live checklist checks the setup and records what a supervisor confirms", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/hotels/${WARREN}/rollout`);
  // The pilot still runs on sample rooms and the sample booking system, so it isn't ready.
  await expect(page.getByTestId("rollout-summary")).toContainText("Not ready yet");
  await expect(page.getByTestId("step-no_sample")).toHaveAttribute("data-done", "no");
  await expect(page.getByTestId("step-booking_system")).toContainText("Still on sample data");
  await expect(page.getByTestId("step-rooms")).toHaveAttribute("data-done", "yes");
  const trained = page.getByTestId("step-staff_trained");
  if ((await trained.getAttribute("data-done")) === "yes") await trained.getByRole("button", { name: "Undo" }).click();
  await page.getByTestId("step-staff_trained").getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByTestId("step-staff_trained")).toHaveAttribute("data-done", "yes");
  await expect(page.getByTestId("step-staff_trained")).toContainText("Confirmed");
  const date = page.getByTestId("go-live-date");
  await date.getByLabel("First day on the app").fill("2027-01-15");
  await date.getByRole("button", { name: "Save" }).click();
  await expect(date.getByRole("status")).toHaveText("Saved.");
});
