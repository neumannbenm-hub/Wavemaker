import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { runQueue, signInOwner, sql, waitForSql } from "./helpers";

const HOTEL_B = "d0000000-0000-4000-8000-000000000005";
const TECH = "b0000000-0000-4000-8000-000000000005"; // on the day clock in the sample data

test("a coverage gap becomes a decision on the schedule; answering it flags a hiring need", async ({ page }) => {
  // Hotel B has bookings but nobody on staff, so it is short-staffed.
  await runQueue("sync.tick");
  await waitForSql(`select 1 from public.reservations where property_id = $1 limit 1`, [HOTEL_B]);
  await runQueue("workforce.sweep");
  await waitForSql(`select 1 from public.coverage_days c join public.property_groups g on g.id = c.property_group_id where g.name = 'Sample Hotel B' and c.is_gap and c.decision_id is not null`);

  await signInOwner(page);
  await page.goto("/workforce");
  const row = page.getByTestId("coverage-row-Sample Hotel B");
  await expect(row.locator('td[data-gap="yes"]').first()).toBeVisible();
  await row.locator('td[data-gap="yes"] a').first().click();

  // The link lands on the schedule, where the decision lives.
  await expect(page).toHaveURL(/\/schedule\?start=/);
  const gaps = page.getByTestId("coverage-gaps");
  await expect(gaps).toContainText("Sample Hotel B");
  await expect(page.getByTestId("day-short").first()).toBeVisible();
  const card = gaps.getByTestId("decision-card").filter({ hasText: "Short-staffed: Sample Hotel B" }).first();
  await card.getByRole("button", { name: "Flag a hiring need" }).click();
  await expect(card.getByTestId("decision-answer")).toContainText("Flag a hiring need");

  await page.goto("/workforce/hiring");
  await expect(page.getByTestId("hiring-needs")).toContainText("Sample Hotel B");
});

test("labor cost per property reconciles with completed jobs × rates, and payroll exports after approval", async ({ page }) => {
  await signInOwner(page);

  // Sample completed jobs: Lakeview turnover by Test Cleaner 1 ($110 per job at Lakeview);
  // Dune House: 2 h maintenance at $32/h = $64, plus a 60-minute contractor job at $45/h = $45.
  const [{ month }] = (await sql<{ month: string }>(`select to_char(current_date - 1, 'YYYY-MM') as month`)) as [{ month: string }];
  await page.goto(`/workforce/costs?month=${month}`);
  await expect(page.getByTestId("cost-Sample Lakeview Cottage")).toContainText("$110.00");
  await expect(page.getByTestId("cost-Sample Dune House")).toContainText("$109.00");

  // The maintenance tech is on the day clock: paid for one 8-hour clocked day yesterday (driving
  // between jobs included) at the $32/h maintenance rate, not for their 2-hour job.
  await sql(`update public.shifts set archived_at = now() where person_id = $1 and archived_at is null`, [TECH]);
  await sql(`insert into public.shifts (person_id, started_at, ended_at, source, is_sample)
    values ($1, (current_date - 1) + time '12:00', (current_date - 1) + time '20:00', 'manager', true)`, [TECH]);

  // Payroll for the current period: one exception (a job without check-in times) is a decision on the period.
  await page.goto("/workforce/payroll");
  const form = page.getByTestId("period-form");
  await form.getByLabel("Starts").fill((await sql<{ d: string }>(`select (current_date - 7)::text as d`))[0]!.d);
  await form.getByLabel("Ends").fill((await sql<{ d: string }>(`select (current_date)::text as d`))[0]!.d);
  await form.getByRole("button", { name: "Create pay period" }).click();
  await expect(form.getByRole("status")).toHaveText("Pay period created.");
  await page.getByTestId("pay-periods").getByRole("link").first().click();

  await expect(page.getByTestId("payroll-exceptions")).toContainText("no check-in/out times");
  await expect(page.getByTestId("payroll-lines").getByRole("row").filter({ hasText: "Test Maintenance Tech 1" }).getByTestId("pay-basis")).toHaveText("Clocked hours");
  // (Other tests may finish more jobs in this period, so check the sample people's lines below, not the grand total.)
  const card = page.getByTestId("decision-card").first();
  await card.getByRole("button", { name: "Approve as is" }).click();
  await expect(card.getByTestId("decision-answer")).toContainText("Approve as is");
  await page.reload();
  await expect(page.getByText("These amounts are frozen.")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByTestId("export-csv").click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv.split("\r\n")[0]).toBe("Period start,Period end,Person,Email,Employment type,Jobs,Hours,Pay (USD)");
  expect(csv).toContain("Test Cleaner 1,cleaner1@sample.test,contractor,1,3.25,110.00");
  expect(csv).toContain("Test Maintenance Tech 1,maintenance1@sample.test,employee,1,8,256.00");

  // Hours by person and day, for a payroll provider's hours import (the same approved jobs and clocked days).
  const hours = page.waitForEvent("download");
  await page.getByTestId("export-hours").click();
  const byDay = await readFile(await (await hours).path(), "utf8");
  expect(byDay.split("\r\n")[0]).toBe("Date,Person,Email,Employment type,Property,Hours,Jobs,Jobs with estimated time");
  expect(byDay).toMatch(/,Test Maintenance Tech 1,maintenance1@sample\.test,employee,Day clock \(all properties\),8,1,0/);
  expect(byDay).not.toContain("Test Maintenance Tech 1,maintenance1@sample.test,employee,Sample Dune House");
});
