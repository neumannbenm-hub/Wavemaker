// Shared by the CI guard (scripts/check-guards.mjs) and the Claude Code
// PreToolUse hook (.claude/hooks/block-ownerrez-writes.mjs).
// Hard rule 1: OwnerRez is strictly read-only. This flags code that could
// send a write to OwnerRez or register an OwnerRez webhook.

const WRITE_VERB = /(['"`])(POST|PUT|PATCH|DELETE)\1|\.(post|put|patch|delete)\s*\(|method\s*:\s*(?!['"`]GET['"`]|string\b)['"`]?[A-Za-z]/;
const WEBHOOK = /webhook/i;
const OWNERREZ = /owner\s*rez/i;

/** Returns a list of human-readable problems for one file's content. */
export function findOwnerRezWrites(filePath, content) {
  const problems = [];
  const inOwnerRezCode = OWNERREZ.test(filePath) && !/\.test\.|__tests__|fixtures/.test(filePath);
  const lines = content.split(/\r?\n/);
  lines.forEach((line, i) => {
    const mentionsOwnerRez = OWNERREZ.test(line);
    if ((inOwnerRezCode || mentionsOwnerRez) && WRITE_VERB.test(line) && !/ownerrez-guard-ok/.test(line)) {
      problems.push(`${filePath}:${i + 1}: possible OwnerRez write: ${line.trim()}`);
    }
    if ((inOwnerRezCode || mentionsOwnerRez) && WEBHOOK.test(line) && /(create|register|subscribe|set)/i.test(line) && !/ownerrez-guard-ok/.test(line)) {
      problems.push(`${filePath}:${i + 1}: OwnerRez webhooks must never be created: ${line.trim()}`);
    }
  });
  return problems;
}
