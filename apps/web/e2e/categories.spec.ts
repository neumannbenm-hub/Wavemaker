import { expect, test } from "@playwright/test";
import { signInOwner, sql } from "./helpers";

test("the owner adds a work category, uses it on a new job, and filters the schedule by it", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/settings/categories");
  const add = page.getByTestId("new-category-form");
  await add.getByLabel("Name").fill("Snow removal");
  await add.getByLabel("Skill needed").fill("snow");
  await add.getByLabel("Usual length (minutes)").fill("90");
  await add.getByRole("button", { name: "Add category" }).click();
  await expect(add.getByRole("status")).toHaveText("Category added.");
  await expect(page.getByTestId("categories")).toContainText("Snow removal");

  await page.goto("/jobs/new");
  const form = page.getByTestId("new-job-form");
  await form.getByLabel("Category").selectOption({ label: "Snow removal" });
  await expect(form.getByLabel("Length (minutes)")).toHaveValue("90");
  await expect(form).toContainText("snow");
  await form.getByLabel("Title").fill("Sample clear the driveway");
  const [{ d }] = (await sql<{ d: string }>(`select (current_date + 3)::text as d`)) as [{ d: string }];
  await form.getByLabel("Date").fill(d);
  await form.getByLabel("Sample Lakeview Cottage").check();
  await form.getByRole("button", { name: "Create" }).click();

  // One property: straight to the job, filed under the new category.
  await expect(page.getByTestId("job-title")).toHaveText("Sample clear the driveway");
  await expect(page.getByTestId("category-badge").first()).toHaveText("Snow removal");

  await page.goto(`/schedule?start=${d}&view=list`);
  await page.getByLabel("Category").selectOption({ label: "Snow removal" });
  await page.getByRole("button", { name: "Filter" }).click();
  const list = page.getByTestId("schedule-list");
  await expect(list).toContainText("Sample clear the driveway");
  await expect(list.getByTestId("category-badge").first()).toHaveText("Snow removal");
});
