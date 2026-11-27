#!/usr/bin/env node
// Hard rule 11: no credential may appear in the browser bundle.
// Run after `pnpm build`. Fails if any server-only secret value or name leaks
// into apps/web/.next/static (what browsers download).
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = new URL("../apps/web/.next/static", import.meta.url).pathname;
if (!existsSync(dir)) {
  console.error("Build the web app first (pnpm build).");
  process.exit(1);
}

const SECRET_ENV = ["DATABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "XAI_API_KEY", "TWILIO_AUTH_TOKEN", "RESEND_API_KEY"];
const needles = [
  /sb_secret_[A-Za-z0-9_-]{8,}/,
  /postgres(ql)?:\/\/[^"'\s]+:[^"'\s]+@/,
  /"role"\s*:\s*"service_role"/,
  ...SECRET_ENV.filter((k) => process.env[k] && process.env[k].length > 8).map(
    (k) => new RegExp(process.env[k].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  ),
];

function* walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}
const leaks = [];
for (const file of walk(dir)) {
  const text = readFileSync(file, "utf8");
  for (const n of needles) if (n.test(text)) leaks.push(`${file}: matches ${n}`);
}
if (leaks.length) {
  console.error("Secret found in the browser bundle:\n" + leaks.join("\n"));
  process.exit(1);
}
console.log("Client bundle check passed: no secrets in browser files.");
