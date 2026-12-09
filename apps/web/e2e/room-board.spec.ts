import { expect, test } from "@playwright/test";
import { runQueue, signIn, signInOwner, sql, waitForSql } from "./helpers";

const WARREN = "d0000000-0000-4000-8000-000000000005"; // "Sample Hotel B" stands in for The Warren (Mews)
const room = async (name: string) => (await sql<{ id: string }>(`select id from public.units where property_id = $1 and name = $2`, [WARREN, name]))[0]!.id;

test("the room board updates live for two people, and nothing is written to Mews with the switch off", async ({ browser }) => {
  await runQueue("sync.tick");
  await waitForSql(`select 1 from public.reservations where property_id = $1 limit 1`, [WARREN]);
  // Other tests may have cleaned these rooms: start from a known state.
  await sql(`update public.units set hk_status = 'dirty' where property_id = $1 and name = '104'`, [WARREN]);
  await sql(`update public.jobs set status = 'cancelled' where property_id = $1 and unit_id = (select id from public.units where property_id = $1 and name = '104') and status in ('unassigned', 'scheduled')`, [WARREN]);

  const owner = await (await browser.newContext()).newPage();
  await signInOwner(owner);
  await owner.goto(`/hotels/${WARREN}`);
  await expect(owner.getByTestId("live-indicator")).toHaveAttribute("data-live", "yes", { timeout: 15_000 });
  await expect(owner.getByTestId("room-104")).toHaveAttribute("data-status", "dirty");

  // The room attendant cleans room 104 on their phone; the Owner's board changes without a reload.
  const attendant = await (await browser.newContext()).newPage();
  await signIn(attendant, "attendant1@sample.test");
  await attendant.goto(`/hotels/${WARREN}/rooms/${await room("104")}`);
  await attendant.getByRole("button", { name: "Start cleaning" }).click();
  await expect(attendant.getByTestId("room-status")).toHaveText("In progress");
  await attendant.getByRole("button", { name: "Mark clean" }).click();
  await expect(attendant.getByTestId("room-status")).toHaveText("Clean");
  await expect(attendant.getByRole("button", { name: "Mark inspected" })).toHaveCount(0); // supervisors only
  await expect(owner.getByTestId("room-104")).toHaveAttribute("data-status", "clean", { timeout: 15_000 });

  // The Owner inspects it. Write-back is off: no decision, nothing written.
  await owner.goto(`/hotels/${WARREN}/rooms/${await room("104")}`);
  await owner.getByRole("button", { name: "Mark inspected" }).click();
  await expect(owner.getByTestId("room-status")).toHaveText("Inspected");
  await expect(owner.getByTestId("room-history")).toContainText("Test Room Attendant 1");
  const [{ n }] = (await sql<{ n: number }>(`select count(*)::int as n from public.integration_writes where entity_type = 'room_status'`)) as [{ n: number }];
  expect(n).toBe(0);

  // Out of order opens a work order on the room.
  await owner.goto(`/hotels/${WARREN}/rooms/${await room("203")}`);
  await owner.locator("summary", { hasText: "Take out of order" }).click();
  const ooo = owner.getByTestId("ooo-form");
  await ooo.getByLabel("Why?").fill("Sample: AC not cooling");
  await ooo.getByRole("button", { name: "Take out of order" }).click();
  await expect(owner.getByTestId("room-status")).toHaveText("Out of order");
  await expect(owner.getByText("Room 203: Sample: AC not cooling")).toBeVisible();
});

test("with the write switch on, each write to Mews needs an approval on the board and is logged", async ({ page }) => {
  await sql(`update public.integration_connections set writes_enabled = true where system = 'mews'`);
  try {
    await signInOwner(page);
    await page.goto(`/hotels/${WARREN}/rooms/${await room("202")}`);
    await page.getByRole("button", { name: "Mark inspected" }).click();
    await expect(page.getByTestId("room-status")).toHaveText("Inspected");
    const [{ n0 }] = (await sql<{ n0: number }>(`select count(*)::int as n0 from public.integration_writes where entity_type = 'room_status'`)) as [{ n0: number }];
    expect(n0).toBe(0); // nothing is written before the approval

    await page.goto(`/hotels/${WARREN}`);
    const card = page.getByTestId("decision-card").filter({ hasText: "Send room 202" }).first();
    await card.getByRole("button", { name: "Send to booking system" }).click();
    const [w] = await waitForSql(`select result, payload from public.integration_writes where entity_type = 'room_status' and result = 'succeeded'`);
    expect((w as { payload: { room: string; status: string; stub: boolean } }).payload).toMatchObject({ room: "B202", status: "inspected", stub: true });
  } finally {
    await sql(`update public.integration_connections set writes_enabled = false where system = 'mews'`);
  }
});
