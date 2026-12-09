import { expect, test } from "@playwright/test";
import { runQueue, signIn, signInOwner, sql, waitForSql } from "./helpers";

const LAKEVIEW = "d0000000-0000-4000-8000-000000000001";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("a ticket is created, assigned to a vendor, drafts an email and becomes a job", async ({ page }) => {
  await signInOwner(page);
  await page.goto(`/tickets/new?property=${LAKEVIEW}`);
  const form = page.getByTestId("new-ticket-form");
  await form.getByLabel("What needs doing?").fill("Sample: bathroom fan rattles");
  await form.getByLabel("Priority").selectOption("high");
  await form.getByLabel("Vendor (optional)").selectOption({ label: "Sample Plumbing Co" });
  await form.getByRole("button", { name: "Create ticket" }).click();
  await expect(page.getByTestId("ticket-title")).toHaveText("Sample: bathroom fan rattles");

  // A vendor email is a draft in the person's own email app: a mailto link, nothing sent by the app.
  await expect(page.getByTestId("vendor-email")).toHaveAttribute("href", /^mailto:pat%40plumbing\.sample\.test\?subject=/);

  const photo = page.getByTestId("ticket-photo-form");
  await photo.getByLabel("Photo or PDF").setInputFiles({ name: "fan.png", mimeType: "image/png", buffer: PNG });
  await photo.getByRole("button", { name: "Add photo" }).click();
  await expect(photo.getByRole("status")).toHaveText("Photo added.");
  await expect(page.getByTestId("ticket-photos").locator("img")).toHaveCount(1);

  await page.getByRole("button", { name: "Make a job" }).click();
  await expect(page.getByTestId("job-title")).toHaveText("Sample: bathroom fan rattles");
  await expect(page.getByTestId("category-badge").first()).toHaveText("Maintenance");
});

test("a low supply count drafts an order for that property only, approved on its supply page", async ({ browser }) => {
  // A cleaner counts toilet paper during a turnover.
  const cleaner = await (await browser.newContext()).newPage();
  await signIn(cleaner, "cleaner1@sample.test");
  await cleaner.goto(`/properties/${LAKEVIEW}/supplies`);
  const row = cleaner.getByTestId("supply-Toilet paper");
  await row.getByLabel("On hand: Toilet paper").fill("3");
  await row.getByRole("button", { name: "Count" }).click();
  await expect(row.getByRole("status")).toHaveText("Counted.");
  await expect(cleaner.getByTestId("order-draft")).toHaveCount(0); // staff don't see orders

  // The Owner approves the draft on Lakeview's supply page; Dune House has no order.
  const owner = await (await browser.newContext()).newPage();
  await signInOwner(owner);
  await owner.goto(`/properties/${LAKEVIEW}/supplies`);
  await expect(owner.getByTestId("order-draft")).toContainText("21 rolls · Toilet paper");
  const card = owner.getByTestId("decision-card").filter({ hasText: "Approve supply order" }).first();
  await card.getByRole("button", { name: "Approve order" }).click();
  await expect(card.getByTestId("decision-answer")).toContainText("Approve order");
  await owner.reload();
  await expect(owner.getByTestId("order-copy")).toHaveValue(/21 rolls Toilet paper/);
  const [{ n }] = (await sql<{ n: number }>(`select count(*)::int as n from public.supply_orders where property_id <> $1 and status <> 'cancelled'`, [LAKEVIEW])) as [{ n: number }];
  expect(n).toBe(0);

  await owner.getByRole("button", { name: "Mark ordered" }).click();
  await owner.getByRole("button", { name: "Mark received (adds to stock)" }).click();
  await expect(owner.getByTestId("supply-Toilet paper").getByLabel("On hand: Toilet paper")).toHaveValue("24");
});

test("a claim can't be filed until it is approved on the claim page", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/claims");
  await page.getByTestId("claims").getByRole("link", { name: /Sample: stained sofa cushion/ }).click();
  await expect(page.getByTestId("claim-title")).toHaveText("Sample: stained sofa cushion");
  await expect(page.getByTestId("outcome-card")).toHaveCount(0); // nothing to file yet

  const ev = page.getByTestId("evidence-form");
  await ev.getByLabel("Or upload a photo, receipt or PDF").setInputFiles({ name: "sofa.png", mimeType: "image/png", buffer: PNG });
  await ev.getByLabel("Note (optional)").fill("Sample: cleaning quote $180");
  await ev.getByRole("button", { name: "Add evidence" }).click();
  await expect(ev.getByRole("status")).toContainText("Added 1 item");

  await page.getByTestId("send-approval-form").getByRole("button", { name: "Send for approval" }).click();
  const card = page.getByTestId("decision-card").filter({ hasText: "Approve airbnb claim" }).first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Approve claim" }).click();
  await expect(card.getByTestId("decision-answer")).toContainText("Approve claim");
  await page.reload();
  await expect(page.getByTestId("claim-status")).toContainText("approved");

  const outcome = page.getByTestId("outcome-form");
  await outcome.getByLabel("Platform reference (optional)").fill("SAMPLE-REF-1");
  await outcome.getByRole("button", { name: "Record" }).click();
  await expect(page.getByTestId("claim-status")).toContainText("filed");
  const [{ approved }] = (await sql<{ approved: boolean }>(`select approved_at is not null as approved from public.claims where title = 'Sample: stained sofa cushion'`)) as [{ approved: boolean }];
  expect(approved).toBe(true);
});

test("a vendor document close to expiry reminds the Owner", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/vendors");
  await page.getByTestId("vendors").getByRole("link", { name: /Sample Plumbing Co/ }).click();
  await expect(page.getByTestId("vendor-docs")).toContainText("General liability certificate");
  await expect(page.getByTestId("vendor-tickets")).toContainText("Sample: kitchen faucet drips");

  await runQueue("ops.reminders");
  await waitForSql(`select 1 from public.notifications where alert_type = 'vendor_document_expiring' and title like 'Sample Plumbing Co:%'`);
});
