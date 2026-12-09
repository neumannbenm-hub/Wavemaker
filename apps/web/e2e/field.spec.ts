import { expect, test } from "@playwright/test";
import { signIn, signInOwner, sql, waitForSql } from "./helpers";

// A tiny valid PNG (1x1), used as a "photo".
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("a cleaner on a phone completes a turnover with photos, including one taken offline", async ({ page, context }) => {
  const title = `Sample phone turnover ${Date.now()}`;
  const [job] = await sql<{ id: string }>(`
    insert into public.jobs (kind, title, property_id, window_start, window_end, estimated_minutes, assignee_person_id, status, is_sample)
    values ('turnover', $1, 'd0000000-0000-4000-8000-000000000001', now() - interval '1 hour', now() + interval '4 hours', 180,
            'b0000000-0000-4000-8000-000000000004', 'scheduled', true) returning id`, [title]);

  await signIn(page, "cleaner1@sample.test");
  await page.goto("/field");
  await page.getByTestId("my-day").getByText(title).click();
  // On a job day, the cleaner can reveal the closet code.
  await page.getByTestId("access-codes").locator("li", { hasText: "Cleaner closet" }).getByRole("button", { name: "Reveal" }).click();
  await expect(page.getByTestId("code-value-Cleaner closet")).toHaveText("SAMPLE-0000");

  await page.getByRole("button", { name: "Check in" }).click();
  await expect(page.getByTestId("checklist")).toBeVisible();

  // Finishing too early is blocked: required items and photos are missing.
  await page.getByTestId("complete-form").getByRole("button", { name: /Finish job/ }).click();
  await expect(page.getByTestId("complete-form").getByRole("alert")).toContainText("still need a check or a photo");

  // Tick every item.
  for (const box of await page.getByTestId("checklist").getByRole("checkbox").all()) await box.check();

  // Two photos online...
  for (const label of ["Photo of each made bed", "Photo of each bathroom"]) {
    await page.getByLabel(`Add photo for ${label}`).setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByTestId(`check-item-${label}`).locator("img")).toHaveCount(1, { timeout: 15_000 });
  }
  // ...and one offline: it waits on the phone, then uploads when signal returns.
  await context.setOffline(true);
  await page.getByLabel("Add photo for Photo of the main living area").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByTestId("check-item-Photo of the main living area")).toContainText("Waiting to upload (offline)");
  await context.setOffline(false);
  await expect(page.getByTestId("check-item-Photo of the main living area").locator("img")).toHaveCount(1, { timeout: 20_000 });

  // Report an urgent problem: a ticket is created and managers are alerted.
  const problem = page.getByTestId("problem-form");
  await problem.getByLabel("What's wrong?").fill("Sample: dishwasher leaking");
  await problem.getByRole("checkbox").check();
  await problem.getByRole("button", { name: "Send report" }).click();
  await expect(problem.getByRole("status")).toContainText("alerted");
  await waitForSql(`select 1 from public.items where title = 'Sample: dishwasher leaking' and type = 'ticket' and priority = 'urgent'`);
  await waitForSql(`select 1 from public.notifications where alert_type = 'urgent_problem'`);

  await page.getByTestId("complete-form").getByRole("button", { name: /Finish job/ }).click();
  await expect(page.getByText("Job finished. Nice work!")).toBeVisible();
  const [done] = await sql<{ status: string; checked_out_at: string | null }>(`select status, checked_out_at from public.jobs where id = $1`, [job!.id]);
  expect(done!.status).toBe("completed");
  expect(done!.checked_out_at).not.toBeNull();
});

test("a cleaner reports damage with photos and details; the manager sees it on the ticket", async ({ page }) => {
  const title = `Sample damage job ${Date.now()}`;
  const [job] = await sql<{ id: string }>(`
    insert into public.jobs (kind, title, property_id, window_start, window_end, estimated_minutes, assignee_person_id, status, is_sample)
    values ('turnover', $1, 'd0000000-0000-4000-8000-000000000001', now() - interval '1 hour', now() + interval '4 hours', 180,
            'b0000000-0000-4000-8000-000000000004', 'in_progress', true) returning id`, [title]);
  const what = `Sample: coffee table scratched ${Date.now()}`;

  await signIn(page, "cleaner1@sample.test");
  await page.goto(`/field/jobs/${job!.id}`);
  const form = page.getByTestId("problem-form");
  await form.getByRole("radio", { name: "Damaged" }).click();
  await form.getByLabel("What's wrong?").fill(what);
  await form.getByLabel("Details").fill("Deep scratch across the top, about 6 inches. Looks new since last clean.");
  await form.getByLabel("Add photos").setInputFiles([
    { name: "a.png", mimeType: "image/png", buffer: PNG },
    { name: "b.png", mimeType: "image/png", buffer: PNG },
  ]);
  await expect(page.getByTestId("problem-photos").locator("img")).toHaveCount(2);
  // Took one too many: remove it before sending.
  await form.getByLabel("Add photos").setInputFiles({ name: "c.png", mimeType: "image/png", buffer: PNG });
  await form.getByRole("button", { name: "Remove photo 3" }).click();
  await form.getByRole("button", { name: "Send report" }).click();
  await expect(form.getByRole("status")).toContainText("Reported. Thanks! 2 photos are uploading.");

  // The cleaner sees what they reported on this job, with the photos once uploaded.
  const reported = page.getByTestId("problem-reported").filter({ hasText: what });
  await expect(reported).toContainText("Damaged");
  await expect(reported.getByTestId("problem-photo")).toHaveCount(2, { timeout: 20_000 });
  const [item] = await sql<{ id: string; problem_kind: string; source_job_id: string; body: string }>(
    `select id, problem_kind, source_job_id, body from public.items where title = $1`, [what]);
  expect(item).toMatchObject({ problem_kind: "damaged", source_job_id: job!.id });
  expect(item!.body).toContain("Deep scratch");

  // A second, different problem on the same job is listed too.
  await form.getByRole("radio", { name: "Missing" }).click();
  await form.getByLabel("What's wrong?").fill(`${what} (blender missing)`);
  await form.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByTestId("problem-reported")).toHaveCount(2);

  // The manager sees the kind, the photos and the job it came from, and can start a claim.
  await page.context().clearCookies();
  await signInOwner(page);
  await page.goto(`/tickets/${item!.id}`);
  await expect(page.getByTestId("ticket-title")).toHaveText(what);
  await expect(page.locator("main").getByText("Damaged", { exact: true })).toBeVisible();
  await expect(page.getByTestId("ticket-photos").locator("img")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "a job" })).toHaveAttribute("href", `/jobs/${job!.id}`);
  await expect(page.getByRole("link", { name: "Start a claim" })).toBeVisible();
});
