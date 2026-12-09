import { expect, test } from "@playwright/test";
import { makeOverlappingJobs, NEXT_WORKDAY_SQL, signIn, signInOwner, sql } from "./helpers";

test("a double-booked cleaner raises a conflict decision on the job, answered there", async ({ browser }) => {
  const [jobA, jobB] = await makeOverlappingJobs();
  const tomorrow = (await sql<{ d: string }>(`select ${NEXT_WORKDAY_SQL}::text as d`))[0]!.d;

  // Housekeeping lead assigns both jobs to the same cleaner by drag and drop.
  const lead = await (await browser.newContext()).newPage();
  await signIn(lead, "hk.lead@sample.test");
  await lead.goto(`/schedule?start=${tomorrow}&view=day&by=person`);
  const cleanerCell = lead.getByTestId("row-Test Cleaner 1").locator("td").first();
  await lead.getByTestId(`job-${jobA}`).dragTo(cleanerCell);
  await expect(lead.getByTestId("row-Test Cleaner 1").getByTestId(`job-${jobA}`)).toBeVisible();

  await lead.getByTestId(`job-${jobB}`).dragTo(cleanerCell);
  const prompt = lead.getByTestId("conflict-prompt");
  await expect(prompt).toContainText("already on");
  await prompt.getByRole("button", { name: /Assign anyway/ }).click();
  await expect(lead.getByTestId("row-Test Cleaner 1").getByTestId(`job-${jobB}`).getByTestId("job-decision-badge")).toBeVisible();

  // The lead sees the decision on the job but it's routed to the Owner.
  await lead.getByTestId(`job-${jobB}`).click();
  await expect(lead.getByTestId("decision-card")).toContainText("Schedule conflict");
  await expect(lead.getByTestId("decision-card")).toContainText("Waiting for an answer");

  // The Owner's home page links straight to it; they answer on the job page.
  const owner = await (await browser.newContext()).newPage();
  await signInOwner(owner);
  await owner.getByTestId("attention-list").getByRole("link", { name: /Schedule conflict/ }).click();
  await expect(owner).toHaveURL(new RegExp(`/jobs/${jobB}`));
  await owner.getByTestId("decision-card").getByRole("button", { name: "Unassign" }).click();
  await expect(owner.getByTestId("decision-answer")).toContainText("Unassign");
  await expect(owner.getByTestId("job-assignee")).toHaveText("Nobody yet");

  // The change is in the audit log, and the attention list is clear of it.
  await owner.goto("/audit?table=decisions");
  await expect(owner.getByTestId("audit-rows")).toContainText("decisions");
  await owner.goto("/");
  await expect(owner.getByTestId("attention-list")).not.toContainText("Test Cleaner 1 on Sample inspection B");
});

test("bulk-creating a seasonal job asks for confirmation of the property list first", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/jobs/new");
  const form = page.getByTestId("new-job-form");
  await form.getByLabel("Category").selectOption({ label: "Seasonal & winterization" });
  await form.getByLabel("Title").fill("Sample winterize plumbing");
  await form.getByLabel("Date").fill("2026-12-15");
  await form.getByLabel("Sample Lakeview Cottage").check();
  await form.getByLabel("Sample Dune House").check();
  await form.getByRole("button", { name: "Create" }).click();
  const confirm = page.getByTestId("bulk-confirm");
  await expect(confirm).toContainText("This will create 2 jobs");
  expect((await sql(`select 1 from public.jobs where title = 'Sample winterize plumbing'`)).length).toBe(0);
  await confirm.getByRole("button", { name: "Confirm and create jobs" }).click();
  await expect(page.getByText("Created 2 jobs.")).toBeVisible();
});
