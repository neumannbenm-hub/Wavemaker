import { expect, test } from "@playwright/test";
import { latestMagicLink, signIn, signInOwner, sql } from "./helpers";

test("the Owner adds a cleaner, who accepts the emailed invitation and signs in", async ({ page, browser }) => {
  const email = `invited.${Date.now()}@sample.test`;
  await signInOwner(page);
  await page.goto("/people");
  await page.getByRole("link", { name: "Add person" }).click();
  await expect(page).toHaveURL(/\/people\/new$/);

  const form = page.getByTestId("add-person-form");
  await form.getByLabel("Full name").fill("Sample Invited Cleaner");
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Role").selectOption("cleaner");
  await form.getByLabel("Where they work").selectOption({ label: "Sample Lakeview Cottage" });
  await form.getByLabel("Language for their screens").selectOption("es");
  const sentAt = Date.now();
  await form.getByRole("button", { name: "Add and send invite" }).click();
  await expect(form.getByRole("status")).toContainText(`A sign-in invitation is on its way to ${email}`);

  // Listed, waiting for their first sign-in.
  await page.goto("/people");
  const row = page.getByTestId("people-list").getByRole("listitem").filter({ hasText: "Sample Invited Cleaner" });
  await expect(row).toContainText("Not signed in yet");

  // They open the invitation on their own phone (a fresh browser with no session).
  const theirs = await browser.newContext();
  const phone = await theirs.newPage();
  await phone.goto(await latestMagicLink(email, sentAt));
  await expect(phone).toHaveURL(/127\.0\.0\.1:3000\/(field)?$/, { timeout: 20_000 });
  await expect(phone.getByText("Sample Invited Cleaner").first()).toBeVisible();
  const cookies = await theirs.cookies();
  expect(cookies.find((c) => c.name === "locale")?.value).toBe("es");
  await theirs.close();

  const [person] = await sql<{ linked: boolean }>("select user_id is not null as linked from public.people where email = $1", [email]);
  expect(person?.linked).toBe(true);
  await page.reload();
  await expect(row).not.toContainText("Not signed in yet");
});

test("only the Owner sees Add person", async ({ page }) => {
  await signIn(page, "gm.hotel@sample.test");
  await page.goto("/people");
  await expect(page.getByRole("link", { name: "Add person" })).toHaveCount(0);
  await page.goto("/people/new");
  await expect(page).not.toHaveURL(/\/people\/new$/);
});
