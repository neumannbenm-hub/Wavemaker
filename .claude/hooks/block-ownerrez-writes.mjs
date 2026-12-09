#!/usr/bin/env node
// Claude Code PreToolUse hook: blocks edits that would add an OwnerRez write.
// Hard rule 1 (CLAUDE.md). Exit code 2 blocks the tool call and shows the reason.
import { findOwnerRezWrites } from "../../scripts/lib/ownerrez-write-detector.mjs";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const t = input.tool_input ?? {};
const filePath = t.file_path ?? t.notebook_path ?? "";
const texts = [t.content, t.new_string, ...(Array.isArray(t.edits) ? t.edits.map((e) => e.new_string) : [])]
  .filter((x) => typeof x === "string");

// Guard files that legitimately contain the patterns as data.
// Prose (docs) and tests describe the rule; only code is checked.
if (/ownerrez-write-detector\.mjs$|block-ownerrez-writes\.mjs$|\.(md|mdx|txt)$|\.test\.(ts|tsx|mjs)$/.test(filePath)) process.exit(0);

const problems = texts.flatMap((text) => findOwnerRezWrites(filePath, text));
if (problems.length > 0) {
  console.error(
    "Blocked by hard rule 1: OwnerRez is strictly read-only (GET only, no webhooks).\n" + problems.join("\n"),
  );
  process.exit(2);
}
process.exit(0);
