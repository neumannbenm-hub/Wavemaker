import { isBlockedFieldName, redactAccessCodesInText } from "./access-codes";

/**
 * Log redaction (hard rules 3 and 11). Anything that is logged goes through
 * redact() first: credentials, tokens, closet codes, wifi passwords and
 * anything that looks like an access code are replaced with placeholders.
 */

const SECRET_FIELD_PATTERN =
  /(pass(word)?|secret|token|api[_-]?key|apikey|authorization|cookie|session|credential|private[_-]?key|otp|totp|cleaner_closet_code|wifi_password|service[_-]?role)/i;

export const REDACTED_SECRET = "[REDACTED]";

export function isSecretFieldName(field: string): boolean {
  return SECRET_FIELD_PATTERN.test(field);
}

/** Bearer tokens, JWTs and long key-like strings inside free text. */
const SECRET_TEXT_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, // JWT
  /\b(sk|pk|rk|xai|sb_secret|sb_publishable)[-_][A-Za-z0-9_-]{16,}\b/g,
];

export function redactText(text: string): string {
  let out = redactAccessCodesInText(text);
  for (const p of SECRET_TEXT_PATTERNS) out = out.replace(p, REDACTED_SECRET);
  return out;
}

export function redact<T>(value: T, depth = 0): T {
  if (depth > 12) return "[TRUNCATED]" as T;
  if (typeof value === "string") return redactText(value) as T;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as T;
  if (value instanceof Error) {
    return { name: value.name, message: redactText(value.message) } as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSecretFieldName(k) || isBlockedFieldName(k)) out[k] = REDACTED_SECRET;
      else out[k] = redact(v, depth + 1);
    }
    return out as T;
  }
  return value;
}
