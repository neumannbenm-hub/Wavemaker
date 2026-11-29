import { expect, test } from "@playwright/test";
import { signIn, signInOwner } from "./helpers";

test("the owner adds a property, fills a section and stores an encrypted code", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/properties");
  await page.getByTestId("add-property").click();
  const form = page.getByTestId("new-property-form");
  await form.getByLabel("Name", { exact: true }).fill("Sample Pinecone Cabin");
  await form.getByLabel("…or new group name").fill("Sample Pine Group");
  await form.getByLabel("Address").fill("300 Sample Pine Rd, Sampletown, MI");
  await form.getByRole("button", { name: "Create property" }).click();

  await expect(page.getByTestId("property-name")).toHaveText("Sample Pinecone Cabin");
  await expect(page.getByTestId("missing-info")).toContainText("Bedrooms");
  await expect(page.getByTestId("sections")).toContainText("Cleaning");
  await expect(page.getByTestId("no-codes")).toBeVisible();

  // A code typed into a normal section is refused.
  await page.getByText("Edit Cleaning").click();
  const cleaning = page.getByTestId("section-form-cleaning");
  await cleaning.getByLabel("Notes").fill("Front door code 4521");
  await cleaning.getByRole("button", { name: "Save" }).click();
  await expect(cleaning.getByRole("alert")).toContainText(/access code/i);

  // The right place: the encrypted codes section.
  await page.getByText("Add or change a code").click();
  const codeForm = page.getByTestId("code-form");
  await codeForm.getByLabel("Name", { exact: true }).fill("Front door");
  await codeForm.getByLabel("Code", { exact: true }).fill("4521");
  await codeForm.getByRole("button", { name: "Save" }).click();
  await expect(codeForm.getByRole("status")).toHaveText("Saved and encrypted.");
  await page.reload();
  await expect(page.getByTestId("code-value-Front door")).toHaveText("••••••");
  await page.getByTestId("access-codes").getByRole("button", { name: "Reveal" }).click();
  await expect(page.getByTestId("code-value-Front door")).toHaveText("4521");

  // The code never reaches the audit log. (Match it as a standalone value: random ids and
  // timestamps can contain the same digits, e.g. "b54521c8-…".)
  await page.goto("/audit");
  await expect(page.getByTestId("audit-rows")).not.toContainText(/(?<![0-9a-f.:-])4521(?![0-9a-f])/i);
});

test("a cleaner sees field sections but no codes without a job today or tomorrow", async ({ page }) => {
  await signIn(page, "cleaner1@sample.test");
  await page.goto("/properties");
  await page.getByRole("link", { name: "Sample Lakeview Cottage" }).click();
  await expect(page.getByTestId("sections")).toContainText("Cleaning");
  await expect(page.getByTestId("sections")).not.toContainText("Security");
  await expect(page.getByTestId("no-codes")).toContainText("on days you have a job");
  await expect(page.getByText("Edit basics")).toHaveCount(0);
});
