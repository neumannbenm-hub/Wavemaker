import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

/** Find the newest magic-link email for this address in Mailpit (local only). */
export async function latestMagicLink(email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=5`);
    const body = (await res.json()) as { messages?: { ID: string; Created: string }[] };
    const msg = (body.messages ?? []).find((m) => new Date(m.Created).getTime() >= after - 2000);
    if (msg) {
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as { HTML: string; Text: string };
      const match = (full.HTML || full.Text).match(/https?:\/\/[^"'\s<>]+\/auth\/v1\/verify[^"'\s<>]+/);
      if (match) return match[0].replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No magic link email found for ${email}`);
}

export async function signIn(page: Page, email: string) {
  await page.goto("/login");
  const started = Date.now();
  await page.getByLabel(/email/i).fill(email);
  await page.getByRole("button", { name: /sign-in link/i }).click();
  await expect(page.getByTestId("login-sent")).toBeVisible();
  const link = await latestMagicLink(email, started);
  await page.goto(link);
}

/** RFC 6238 TOTP, for completing MFA in tests. */
export function totp(base32Secret: string, now = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of base32Secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const offset = h[h.length - 1]! & 0xf;
  const code = (h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

const STATE_DIR = ".e2e-state";
const SECRET_FILE = `${STATE_DIR}/owner-totp-secret`;

/** Sign in as the sample Owner, enrolling MFA the first time and verifying after. */
export async function signInOwner(page: Page) {
  await signIn(page, "owner@sample.test");
  await expect(page).toHaveURL(/\/mfa$/);
  const enroll = page.getByTestId("totp-secret");
  let secret: string;
  // Wait until the page knows whether this is first-time setup (QR + secret) or a normal verify.
  await expect(page.getByRole("button", { name: "Verify" })).toBeEnabled({ timeout: 15_000 });
  if (await enroll.isVisible()) {
    secret = (await enroll.textContent())!.trim();
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(SECRET_FILE, secret);
  } else {
    if (!existsSync(SECRET_FILE)) throw new Error("Owner MFA is enrolled but the test secret is missing. Run pnpm db:reset.");
    secret = readFileSync(SECRET_FILE, "utf8").trim();
  }
  // Avoid reusing a code from the same 30-second window.
  await page.getByLabel(/6-digit code/i).fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/$/);
}

import { PgBoss } from "pg-boss";

const DB_URL = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

/** Run SQL against the LOCAL test database (setup only). */
export async function sql<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const boss = new PgBoss({ connectionString: DB_URL, supervise: false, schedule: false, migrate: false, createSchema: false, registerInstance: false });
  await boss.start();
  try {
    return (await boss.getDb().executeSql(text, values)).rows as T[];
  } finally {
    await boss.stop({ graceful: false });
  }
}

/** The next day the sample cleaner works (tomorrow, or Monday if tomorrow is Sunday), as a SQL date expression. */
export const NEXT_WORKDAY_SQL = `((now() at time zone 'America/Detroit')::date + case when extract(dow from (now() at time zone 'America/Detroit')::date + 1) = 0 then 2 else 1 end)`;

/** Two overlapping inspection jobs on the next workday, at the two sample rentals. */
export async function makeOverlappingJobs(): Promise<[string, string]> {
  const rows = await sql<{ id: string }>(`
    insert into public.jobs (kind, title, property_id, window_start, window_end, estimated_minutes, is_sample)
    select 'inspection', t.title, t.pid,
           (${NEXT_WORKDAY_SQL} + time '10:00') at time zone 'America/Detroit',
           (${NEXT_WORKDAY_SQL} + time '14:00') at time zone 'America/Detroit', 120, true
    from (values ('Sample inspection A', 'd0000000-0000-4000-8000-000000000001'::uuid),
                 ('Sample inspection B', 'd0000000-0000-4000-8000-000000000002'::uuid)) t(title, pid)
    returning id`);
  return [rows[0]!.id, rows[1]!.id];
}

/** Ask the worker to run a queue now (e.g. the decision sweep) and wait for it to finish. */
export async function runQueue(name: string, data: object = {}): Promise<void> {
  const boss = new PgBoss({ connectionString: DB_URL, supervise: false, schedule: false, migrate: false, createSchema: false, registerInstance: false });
  await boss.start();
  try {
    const id = await boss.send(name, data);
    for (let i = 0; i < 60; i++) {
      const job = id ? await boss.getJobById(name, id) : null;
      if (job && ["completed", "failed"].includes(job.state)) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`Queue ${name} did not finish`);
  } finally {
    await boss.stop({ graceful: false });
  }
}

/** Wait for a condition checked with SQL. */
export async function waitForSql(text: string, values: unknown[] = [], timeoutMs = 20_000): Promise<Record<string, unknown>[]> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const rows = await sql(text, values);
    if (rows.length > 0) return rows;
    if (Date.now() > until) throw new Error(`Timed out waiting for: ${text}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
