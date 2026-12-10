import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { signIn, signInOwner, sql } from "./helpers";

const DUNE = "d0000000-0000-4000-8000-000000000002";
const TECH = "b0000000-0000-4000-8000-000000000005";
const openTimers = async () => Number((await sql<{ n: string }>(`select count(*) as n from public.time_entries where person_id = $1 and ended_at is null and archived_at is null`, [TECH]))[0]!.n);

test("a tech clocks in, times a work order and a job (one timer at a time), clocks out; the owner sees the charges and downloads one CSV", async ({ page, browser }) => {
  const tag = Date.now().toString(36);
  const [wo] = await sql<{ id: string }>(
    `insert into public.items (type, title, property_id, category_id, owner_person_id, status, source, is_sample)
     values ('work_order', $1, $2, (select id from public.work_categories where slug = 'maintenance'), $3, 'open', 'manual', true) returning id`,
    [`Sample: fix porch step ${tag}`, DUNE, TECH]);
  const [job] = await sql<{ id: string }>(
    `insert into public.jobs (kind, title, property_id, window_start, window_end, estimated_minutes, assignee_person_id, status, source, is_sample)
     values ('maintenance', $1, $2, now() - interval '1 hour', now() + interval '4 hours', 90, $3, 'scheduled', 'manual', true) returning id`,
    [`Sample: replace smoke detector ${tag}`, DUNE, TECH]);
  await sql(`update public.shifts set ended_at = greatest(started_at, now()) where person_id = $1 and ended_at is null`, [TECH]);
  await sql(`update public.time_entries set ended_at = greatest(started_at, now()) where person_id = $1 and ended_at is null`, [TECH]);

  // The tech's phone.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await ctx.newPage();
  await signIn(phone, "maintenance1@sample.test");
  await phone.goto("/field");
  const clock = phone.getByTestId("day-clock");
  await expect(clock.getByTestId("clock-status")).toHaveText("You're not clocked in.");
  await clock.getByRole("button", { name: "Clock in" }).click();
  await expect(clock.getByTestId("clock-status")).toContainText("Clocked in since");

  await phone.goto(`/maintenance/${wo!.id}`);
  const woClock = phone.getByTestId("project-clock");
  await woClock.getByRole("button", { name: "Start timer" }).click();
  await expect(woClock.getByTestId("project-status")).toContainText("Timer running since");

  await phone.goto(`/field/jobs/${job!.id}`);
  const jobClock = phone.getByTestId("project-clock");
  await expect(jobClock).toContainText("Starting this pauses your other timer.");
  await jobClock.getByRole("button", { name: "Start timer" }).click();
  await expect(jobClock.getByTestId("project-status")).toContainText("Timer running since");
  expect(await openTimers()).toBe(1); // the work order's timer stopped

  // Make the day realistic: clocked in 4 hours ago; the work order took an hour, the job 90 minutes so far.
  await sql(`update public.shifts set started_at = now() - interval '4 hours' where person_id = $1 and ended_at is null`, [TECH]);
  await sql(`update public.time_entries set started_at = now() - interval '3 hours', ended_at = now() - interval '2 hours' where item_id = $1`, [wo!.id]);
  await sql(`update public.time_entries set started_at = now() - interval '90 minutes' where job_id = $1 and ended_at is null`, [job!.id]);

  await phone.goto("/field");
  await phone.getByTestId("day-clock").getByRole("button", { name: "Clock out" }).click();
  await expect(phone.getByTestId("day-clock").getByTestId("clock-status")).toHaveText("You're not clocked in.");
  expect(await openTimers()).toBe(0); // clocking out stopped the job's timer
  // Pin the day to fixed company times (8:00-12:00, work order 9:00-10:00, job 10:30-12:00) so the
  // totals below don't depend on what time of day the test runs (e.g. just after midnight).
  const at = (hhmm: string) => `(date_trunc('day', now() at time zone 'America/New_York') + interval '${hhmm}') at time zone 'America/New_York'`;
  await sql(`update public.shifts set started_at = ${at("8 hours")}, ended_at = ${at("12 hours")}
             where id = (select id from public.shifts where person_id = $1 and archived_at is null order by started_at desc limit 1)`, [TECH]);
  await sql(`update public.time_entries set started_at = ${at("9 hours")}, ended_at = ${at("10 hours")} where item_id = $1`, [wo!.id]);
  await sql(`update public.time_entries set started_at = ${at("10 hours 30 minutes")}, ended_at = ${at("12 hours")} where job_id = $1 and person_id = $2`, [job!.id, TECH]);
  await phone.goto("/workforce/timeclock");
  await expect(phone).not.toHaveURL(/\/workforce\/timeclock/); // staff don't see the manager page
  await ctx.close();

  // The owner: an hour on the work order and 90 minutes on the job at $65/hour; 90 minutes between jobs.
  await signInOwner(page);
  await page.goto("/workforce/timeclock");
  const day = page.getByTestId("timeclock-day").filter({ hasText: "Test Maintenance Tech 1" });
  await expect(day).toContainText("clocked 4 h");
  await expect(day).toContainText("projects 2 h 30 min");
  await expect(day).toContainText("between jobs 1 h 30 min");
  await expect(day).toContainText("$162.50");
  await expect(day.getByTestId("timeclock-entry").filter({ hasText: `fix porch step ${tag}` })).toContainText("$65.00");

  // This property is charged at its own rate.
  const rate = page.getByTestId("bill-rate-form");
  await rate.getByLabel("Type of work").selectOption({ label: "Maintenance" });
  await rate.getByLabel("Property").selectOption({ value: DUNE });
  await rate.getByLabel("Per hour ($)").fill("80");
  await rate.getByRole("button", { name: "Save rate" }).click();
  await expect(rate.getByText("Charge rate saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("timeclock-day").filter({ hasText: "Test Maintenance Tech 1" })).toContainText("$200.00");

  const download = page.waitForEvent("download");
  await page.getByTestId("timeclock-export").getByRole("button", { name: "Download CSV" }).click();
  const csv = await readFile((await (await download).path())!, "utf8");
  const lines = csv.split("\r\n");
  expect(lines[0]).toContain("Type,Date,Person,Property (charge to)");
  expect(lines.some((l) => l.startsWith("Shift,") && l.includes("Test Maintenance Tech 1") && l.includes(",240,"))).toBe(true);
  expect(lines.some((l) => l.startsWith("Project,") && l.includes(`Work order: Sample: fix porch step ${tag}`) && l.includes(",60,60,80,80,"))).toBe(true);
  expect(lines.some((l) => l.startsWith("Project,") && l.includes(`Job: Sample: replace smoke detector ${tag}`) && l.includes(",90,90,80,120,"))).toBe(true);
  expect(lines.some((l) => l.startsWith("Between jobs,") && l.includes(",90,0,"))).toBe(true);

  // Put the shared sample rate back for other tests.
  await sql(`update public.bill_rates set archived_at = now() where property_id = $1 and archived_at is null`, [DUNE]);
});

test("the owner turns the project clock on for another type of work and the tech's day clock off", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/settings/categories");
  const form = page.getByTestId("category-form-landscaping");
  await page.getByText("Edit Landscaping").click();
  await form.getByLabel(/Project clock/).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Saved.")).toBeVisible();
  expect((await sql<{ project_clock: boolean }>(`select project_clock from public.work_categories where slug = 'landscaping'`))[0]!.project_clock).toBe(true);
  await sql(`update public.work_categories set project_clock = false where slug = 'landscaping'`);

  await page.goto(`/people/${TECH}`);
  await expect(page.getByTestId("uses-time-clock")).toContainText("Uses the day clock");
  await page.getByRole("button", { name: "Turn the day clock off" }).click();
  await expect(page.getByTestId("uses-time-clock")).toContainText("Doesn't use the day clock");
  await sql(`update public.people set uses_time_clock = true where id = $1`, [TECH]);
});
