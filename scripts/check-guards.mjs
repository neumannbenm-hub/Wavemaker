#!/usr/bin/env node
// CI guard for hard rule 1 (and a few related checks). Fails the build if any
// source file could send a non-GET request to OwnerRez or create a webhook.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { findOwnerRezWrites } from "./lib/ownerrez-write-detector.mjs";

const root = new URL("..", import.meta.url).pathname;
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "coverage", "playwright-report", "test-results", ".turbo"]);
const EXTS = /\.(ts|tsx|js|mjs|cjs|sql)$/;
const SKIP_FILES = /ownerrez-write-detector\.mjs$|check-guards\.mjs$|block-ownerrez-writes\.mjs$|\.test\.(ts|tsx|mjs)$|database\.types\.ts$/;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (EXTS.test(name)) yield p;
  }
}

const problems = [];
for (const file of walk(root)) {
  const rel = relative(root, file);
  if (SKIP_FILES.test(rel)) continue;
  problems.push(...findOwnerRezWrites(rel, readFileSync(file, "utf8")));
}

if (problems.length) {
  console.error("Hard rule 1 violation: OwnerRez must stay read-only.\n" + problems.join("\n"));
  process.exit(1);
}
console.log("Guard check passed: no OwnerRez writes or webhooks found.");
