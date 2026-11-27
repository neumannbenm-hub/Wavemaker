/**
 * Hard rule 3: no door, lock or keybox codes in stored records.
 *
 * This detector is used by form validation, importers and log redaction.
 * The database has a matching check (app.contains_access_code) so the rule
 * holds even if application code is bypassed. Keep the two in sync: the
 * shared test cases live in access-codes.test.ts and supabase/tests.
 *
 * Allowed exceptions (each in its own dedicated, restricted field only):
 *   - cleaner closet codes  -> property_access_info.cleaner_closet_code
 *   - wifi passwords        -> property_access_info.wifi_password
 */

/** Field names that may never hold a value anywhere in the system. */
export const BLOCKED_FIELD_PATTERN =
  /(door|lock|keybox|key_box|lockbox|lock_box|keypad|gate|entry|garage|smartlock|smart_lock|access)[_\s-]?(code|pin|combo|combination|passcode)/i;

/** The only fields where a code-like value is allowed. */
export const ALLOWED_CODE_FIELDS = new Set(["cleaner_closet_code", "wifi_password"]);

/**
 * Free text that mentions a door/lock/keybox code followed by a number,
 * e.g. "door code 4821", "lockbox: 1234#", "keypad combo is 0099".
 */
const TEXT_PATTERN =
  /\b(door|front\s*door|back\s*door|lock|keybox|key\s*box|lockbox|lock\s*box|keypad|key\s*pad|gate|entry|garage|smart\s*lock|access)\b[^\n\d]{0,25}?\b(code|pin|combo|combination|passcode)\b[^\n\d]{0,15}?#?\d{3,8}\b/i;

/** "code 1234" style text near a lock word in the other order: "4821 is the door code". */
const REVERSED_TEXT_PATTERN =
  /\b#?\d{3,8}\b[^\n\d]{0,20}?\b(door|lock|keybox|lockbox|keypad|gate|entry|garage)\s*(code|pin|combo|combination)\b/i;

export interface AccessCodeFinding {
  field?: string;
  reason: "blocked_field_name" | "code_in_text";
}

export function textContainsAccessCode(text: string): boolean {
  return TEXT_PATTERN.test(text) || REVERSED_TEXT_PATTERN.test(text);
}

export function isBlockedFieldName(field: string): boolean {
  if (ALLOWED_CODE_FIELDS.has(field.toLowerCase())) return false;
  return BLOCKED_FIELD_PATTERN.test(field);
}

/**
 * Walk any value (object, array, string) and report anything that looks like
 * an access code. Values inside the allowed dedicated fields are skipped.
 */
export function findAccessCodes(value: unknown, field?: string): AccessCodeFinding[] {
  const findings: AccessCodeFinding[] = [];
  const visit = (v: unknown, key?: string) => {
    if (key && ALLOWED_CODE_FIELDS.has(key.toLowerCase())) return;
    if (key && isBlockedFieldName(key) && v !== null && v !== undefined && v !== "") {
      findings.push({ field: key, reason: "blocked_field_name" });
      return;
    }
    if (typeof v === "string") {
      if (textContainsAccessCode(v)) findings.push({ field: key, reason: "code_in_text" });
    } else if (Array.isArray(v)) {
      v.forEach((item) => visit(item, key));
    } else if (v && typeof v === "object") {
      for (const [k, child] of Object.entries(v)) visit(child, k);
    }
  };
  visit(value, field);
  return findings;
}

export class AccessCodeRejectedError extends Error {
  constructor(public findings: AccessCodeFinding[]) {
    super(
      "This looks like a door, lock or keybox code. Access codes can't be stored in the app. " +
        "Cleaner closet codes go only in the property's closet code field.",
    );
    this.name = "AccessCodeRejectedError";
  }
}

/** Throw if the value contains anything that looks like an access code. */
export function assertNoAccessCodes(value: unknown): void {
  const findings = findAccessCodes(value);
  if (findings.length > 0) throw new AccessCodeRejectedError(findings);
}

const REDACTED = "[REDACTED-CODE]";

/** Replace any access code in free text with a placeholder (used for logs). */
export function redactAccessCodesInText(text: string): string {
  return text
    .replace(new RegExp(TEXT_PATTERN.source, "gi"), (m) => m.replace(/#?\d{3,8}(?!.*\d)/, REDACTED))
    .replace(new RegExp(REVERSED_TEXT_PATTERN.source, "gi"), (m) => m.replace(/#?\d{3,8}/, REDACTED));
}
