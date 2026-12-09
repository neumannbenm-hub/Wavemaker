import { expect, test } from "@playwright/test";
import { signIn, signInOwner } from "./helpers";

test("signed-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/settings/integrations");
  await expect(page).toHaveURL(/\/login$/);
});

test("an unknown email gets the same answer and no account", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill("nobody@sample.test");
  await page.getByRole("button", { name: /sign-in link/i }).click();
  await expect(page.getByTestId("login-sent")).toBeVisible();
});

test("a cleaner sees only their assigned property and no settings", async ({ page }) => {
  await signIn(page, "cleaner1@sample.test");
  await expect(page.getByTestId("properties")).toHaveText(/Sample Lakeview Cottage/);
  await expect(page.getByTestId("properties").locator("li")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await page.goto("/settings/integrations");
  await expect(page).toHaveURL("/");
});

test("a hotel GM sees only their hotel", async ({ page }) => {
  await signIn(page, "gm.hotel@sample.test");
  await expect(page.getByTestId("properties").locator("li")).toHaveCount(1);
  await expect(page.getByTestId("properties")).toHaveText(/Sample Hotel A/);
});

test("the housekeeping lead sees the rentals, with the archived one marked read-only", async ({ page }) => {
  await signIn(page, "hk.lead@sample.test");
  await expect(page.getByTestId("properties").locator("li")).toHaveCount(3);
  await expect(page.getByText(/Archived \(read-only\)/)).toBeVisible();
});

test("the owner must pass MFA, then manages integrations and runs a worker job", async ({ page }) => {
  await signInOwner(page);
  await expect(page.getByTestId("properties").locator("li")).toHaveCount(5);

  await page.goto("/settings/integrations");
  await expect(page.getByTestId("ownerrez-readonly")).toBeVisible();

  const turno = page.getByTestId("integration-turno");
  await turno.getByPlaceholder(/Paste the value/).fill("sample-not-a-real-key");
  await turno.getByRole("button", { name: "Save", exact: true }).click();
  await expect(turno.getByText("Saved and encrypted.")).toBeVisible();
  // The saved value is never shown again.
  await page.reload();
  await expect(page.getByText("sample-not-a-real-key")).toHaveCount(0);
  await expect(page.getByTestId("integration-turno").getByPlaceholder(/replace/)).toBeVisible();

  // Mews takes two tokens and live-or-demo; both are saved together, encrypted, and never shown again.
  const mews = page.getByTestId("mews-credential-form");
  await mews.getByLabel("Mews client token").fill("sample-client-token");
  await mews.getByLabel("Mews access token").fill("sample-access-token");
  await mews.getByLabel("Mews environment").selectOption("demo");
  await mews.getByRole("button", { name: "Save", exact: true }).click();
  await expect(mews.getByText("Saved and encrypted.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("sample-access-token")).toHaveCount(0);
  await expect(page.getByTestId("mews-credential-form").getByPlaceholder("New access token")).toBeVisible();

  await page.goto("/settings/system");
  await page.getByRole("button", { name: "Run test job" }).click();
  await expect(page.getByTestId("job-state")).toHaveText(/completed/, { timeout: 30_000 });

  await page.goto("/audit?table=integration_credentials");
  await expect(page.getByTestId("audit-rows").locator("li").first()).toContainText("integration_credentials");
});
