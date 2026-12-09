import { expect, test } from "@playwright/test";
import { signIn, signInOwner, sql } from "./helpers";

const WARREN = "d0000000-0000-4000-8000-000000000005"; // stands in for The Warren (Mews)
const TITLE = "Sample: deep clean rotation";

test.afterEach(async () => {
  await sql(`update public.jobs set status = 'cancelled' where plan_id in (select id from public.maintenance_plans where title = $1)`, [TITLE]);
  await sql(`update public.maintenance_plans set active = false, archived_at = now() where title = $1 and archived_at is null`, [TITLE]);
});

test("a deep-clean rotation lives on Recurring work, picks rooms, and lands on the attendant's room list", async ({ page }) => {
  const [{ d }] = (await sql<{ d: string }>(`select to_char(current_date, 'YYYY-MM-DD') as d`)) as [{ d: string }];
  await signInOwner(page);
  await page.goto("/recurring");
  await expect(page.getByTestId("recurring-title")).toHaveText("Recurring work");

  // Another repeating job needs its kind of work.
  const add = page.getByTestId("add-plan");
  await add.locator("select[name=work_type]").selectOption("job");
  await add.getByLabel("What to do").fill("Sample: mow");
  await add.locator("select[name=property_id]").selectOption({ label: "Sample Hotel B" });
  await add.getByLabel("Next due").fill(d);
  await add.getByRole("button", { name: "Add schedule" }).click();
  await expect(add.getByRole("alert")).toContainText("Pick the kind of work");

  // A deep clean of 2 rooms a week at the hotel.
  await add.locator("select[name=work_type]").selectOption("deep_clean");
  await add.getByLabel("What to do").fill(TITLE);
  await add.locator("input[name=every_count]").fill("1");
  await add.locator("select[name=every_unit]").selectOption("week");
  await add.getByLabel(/Rooms each time/).fill("2");
  await add.getByRole("button", { name: "Add schedule" }).click();
  await expect(add.getByRole("status")).toContainText("Schedule added");

  await page.goto("/recurring?kind=deep_clean");
  const plan = page.getByTestId("plan").filter({ hasText: TITLE });
  await expect(plan).toContainText("2 rooms each time");
  await expect(plan.getByTestId("rotation")).toContainText("never deep-cleaned");

  const run = page.getByTestId("run-plans");
  await run.getByLabel("Property").selectOption({ label: "Sample Hotel B" });
  await run.getByRole("button", { name: "Make them now" }).click();
  await expect(run.getByRole("status")).toContainText(/^\d+ work orders? or jobs? made\.$/);
  const jobs = await sql<{ id: string; kind: string; task_type: string }>(
    `select j.id, j.kind, j.task_type from public.jobs j join public.maintenance_plans p on p.id = j.plan_id where p.title = $1 and p.property_id = $2`, [TITLE, WARREN]);
  expect(jobs).toHaveLength(2);
  expect(jobs.every((j) => j.kind === "hk_room" && j.task_type === "deep_clean")).toBe(true);

  // Assigned to an attendant, it opens as a deep clean with the deep-clean checklist.
  await sql(`update public.jobs set assignee_person_id = 'b0000000-0000-4000-8000-000000000008', status = 'scheduled' where id = $1`, [jobs[0]!.id]);
  await page.context().clearCookies();
  await signIn(page, "attendant1@sample.test");
  await page.goto(`/field/rooms/${jobs[0]!.id}`);
  await expect(page.getByText("Deep clean", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("Move furniture and vacuum underneath")).toBeVisible();
});

test("maintenance schedules moved to Recurring work", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/maintenance/schedules");
  await expect(page).toHaveURL(/\/recurring\?kind=maintenance/);
  await expect(page.getByTestId("plans")).toContainText("Clean PTAC filter");
});
