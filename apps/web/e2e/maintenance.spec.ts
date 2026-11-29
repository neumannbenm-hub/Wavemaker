import { expect, test } from "@playwright/test";
import { signIn, signInOwner, sql, waitForSql } from "./helpers";

const WARREN = "d0000000-0000-4000-8000-000000000005"; // stands in for The Warren (Mews)
const DUNE = "d0000000-0000-4000-8000-000000000002";
const PTAC_PLAN = "f3000000-0000-4000-8000-000000000001";

test("a repair takes a hotel room out of order and returns it dirty when done; the vendor request is a draft", async ({ page }) => {
  await sql(`update public.units set hk_status = 'clean' where property_id = $1 and name = '102'`, [WARREN]);
  await signInOwner(page);
  await page.goto("/maintenance/new");
  const form = page.getByTestId("new-work-order");
  await form.getByLabel("Property").selectOption({ label: "Sample Hotel B" });
  await form.getByLabel("Room (optional)").selectOption({ label: "Sample Hotel B · Room 102" });
  await form.getByLabel("What needs doing").fill("Sample: bathroom fan rattles");
  await form.getByLabel("Vendor (optional)").selectOption({ label: "Sample Heating & Air" });
  await form.getByLabel(/Take the room out of order/).check();
  await form.getByRole("button", { name: "Create work order" }).click();
  await expect(page).toHaveURL(/\/maintenance\/[0-9a-f-]{36}\?created=1/);
  const id = page.url().split("/maintenance/")[1]!.split("?")[0]!;
  await expect(page.getByTestId("wo-badges")).toContainText("room out of order");
  await waitForSql(`select 1 from public.units where property_id = $1 and name = '102' and hk_status = 'out_of_order'`, [WARREN]);

  // The vendor email is a draft in the person's own email app; the app only records that they sent it.
  const vendor = page.getByTestId("wo-vendor");
  await expect(vendor).toContainText("No insurance certificate on file.");
  const href = (await page.getByTestId("wo-vendor-email").getAttribute("href"))!;
  expect(href.startsWith("mailto:sam%40hvac.sample.test") || href.startsWith("mailto:sam@hvac.sample.test")).toBe(true);
  expect(decodeURIComponent(href)).toContain("Location: Room 102");
  await vendor.getByRole("button", { name: /I sent it/ }).click();
  await expect(page.getByTestId("wo-badges")).toContainText("Waiting");

  // Closing needs a note of what was done; then the room needs a clean.
  const update = page.getByTestId("wo-update");
  await update.getByLabel("Status").selectOption("done");
  await update.getByRole("button", { name: "Save" }).click();
  await expect(update.getByRole("alert")).toContainText("Say what was done");
  await update.getByLabel("What was done").fill("Replaced the fan motor.");
  await update.getByLabel("Labor (minutes)").fill("45");
  await update.getByLabel("Cost ($)").fill("120");
  await update.getByRole("button", { name: "Save" }).click();
  await expect(update.getByRole("status")).toContainText("Closed");
  await waitForSql(`select 1 from public.units where property_id = $1 and name = '102' and hk_status = 'dirty'`, [WARREN]);
  const [h] = await sql<{ note: string }>(
    `select note from public.room_status_history where unit_id = (select id from public.units where property_id = $1 and name = '102') and source = 'rule' order by created_at desc limit 1`, [WARREN]);
  expect(h!.note).toContain("needs a clean");
  await page.reload();
  await expect(page.getByTestId("wo-completion")).toContainText("Replaced the fan motor.");
  await expect(page.getByTestId("wo-history")).toContainText("Done");
  const [{ vendor_requested_at }] = (await sql<{ vendor_requested_at: string | null }>(`select vendor_requested_at from public.items where id = $1`, [id])) as [{ vendor_requested_at: string | null }];
  expect(vendor_requested_at).not.toBeNull();
});

test("a maintenance schedule makes one work order per due date, and equipment keeps its repair history", async ({ page }) => {
  await sql(`update public.maintenance_plans set next_due_on = current_date + 1 where id = $1`, [PTAC_PLAN]);
  await signInOwner(page);
  await page.goto("/maintenance/schedules");
  await expect(page.getByTestId("plans")).toContainText("Clean PTAC filter");
  const run = page.getByTestId("run-plans");
  await run.getByLabel("Property").selectOption({ label: "Sample Hotel B" });
  await run.getByRole("button", { name: "Make them now" }).click();
  await expect(run.getByRole("status")).toHaveText("1 work order made.");
  await run.getByRole("button", { name: "Make them now" }).click();
  await expect(run.getByRole("status")).toHaveText("Nothing is due yet.");

  await page.goto("/maintenance");
  const row = page.getByTestId("work-order-row").filter({ hasText: "Clean PTAC filter · room 101" }).first();
  await expect(row).toContainText("planned");

  // The equipment page lists it; reporting a problem from there links the repair to the equipment.
  await page.goto("/maintenance/equipment");
  await page.getByTestId("equipment-list").getByRole("link", { name: /Room 101 PTAC unit/ }).click();
  await expect(page.getByTestId("asset-orders")).toContainText("Clean PTAC filter");
  await page.getByRole("link", { name: "Report a problem" }).click();
  const form = page.getByTestId("new-work-order");
  await form.getByLabel("What needs doing").fill("Room 101 PTAC unit: blowing warm");
  await form.getByRole("button", { name: "Create work order" }).click();
  await expect(page).toHaveURL(/\/maintenance\/[0-9a-f-]{36}\?created=1/);
  await page.getByRole("link", { name: "Room 101 PTAC unit" }).click();
  await expect(page.getByTestId("asset-status")).toContainText("Needs repair");

  // New equipment is added from the list.
  await page.goto("/maintenance/equipment");
  const add = page.getByTestId("add-equipment");
  await add.getByLabel("Name").fill("Sample: lobby ice machine");
  await add.getByLabel("Type").selectOption({ label: "Appliance" });
  await add.getByLabel("Property").selectOption({ label: "Sample Hotel B" });
  await add.getByRole("button", { name: "Add equipment" }).click();
  await expect(page.getByTestId("asset-title")).toHaveText("Sample: lobby ice machine");
});

test("maintenance staff see their own property's work orders only", async ({ page }) => {
  await sql(`insert into public.items (type, title, property_id, is_sample) values ('work_order', 'Sample: Dune House deck board loose ' || gen_random_uuid(), $1, true)`, [DUNE]);
  await signIn(page, "maintenance1@sample.test");
  await page.goto("/maintenance");
  const list = page.getByTestId("work-orders");
  await expect(list).toContainText("Sample: Dune House deck board loose");
  await expect(list).not.toContainText("Sample Hotel B");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Maintenance" })).toBeVisible();
});
