import { expect, test } from "@playwright/test";
import { signInOwner } from "./helpers";

test("the owner runs a Notion dry run, reviews it, and imports once", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/settings/notion-import");
  await page.getByTestId("dry-run-form").getByRole("button", { name: "Run dry run" }).click();

  // Wait for the worker to finish the dry run.
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("dry-run-report")).toContainText("ready");
  }).toPass({ timeout: 30_000 });

  const report = page.getByTestId("dry-run-report");
  await expect(report).toContainText("4 properties found");
  await expect(report).toContainText("Sample Harbor Loft");
  await expect(report).toContainText("Skipped: Homeowner Info, Owner Info, Compliance & Insurance");
  // Code values are never shown in the report.
  for (const v of ["1234", "4321", "5678", "9876"]) await expect(report).not.toContainText(v);

  const approve = page.getByTestId("approve-import-form");
  await approve.getByLabel("Type IMPORT to confirm").fill("IMPORT");
  await approve.getByRole("button", { name: "Approve and import" }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("import-results")).toContainText("Sample Lake House: created");
  }).toPass({ timeout: 30_000 });

  await page.goto("/properties");
  await page.getByRole("link", { name: "Sample Lake House" }).click();
  await expect(page.getByTestId("basics")).toContainText("400 Sample Rd");
  await expect(page.getByTestId("sections")).toContainText("Upstairs closet");
  const codes = page.getByTestId("access-codes");
  await expect(codes).toContainText("Cleaner Closet");
  await codes.locator("li").filter({ hasText: "Garage Keypad" }).getByRole("button", { name: "Reveal" }).click();
  await expect(page.getByTestId("code-value-Garage Keypad")).toHaveText("5678#");

  await page.goto("/properties");
  await expect(page.getByText("Sample Old Cabin")).toBeVisible();
  await expect(page.locator("li", { hasText: "Sample Old Cabin" })).toContainText("Archived");
});
