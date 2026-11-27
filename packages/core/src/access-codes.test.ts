import { describe, expect, it } from "vitest";
import {
  assertNoAccessCodes,
  findAccessCodes,
  isBlockedFieldName,
  redactAccessCodesInText,
  textContainsAccessCode,
} from "./access-codes";

describe("hard rule 3: access codes are rejected", () => {
  it.each([
    "Door code 4821",
    "front door code: 5521",
    "lockbox combo is #1234",
    "Keypad PIN 009911",
    "gate code is 2580",
    "4821 is the keypad code",
    "Smart lock passcode 7777",
  ])("detects %j", (text) => {
    expect(textContainsAccessCode(text)).toBe(true);
    expect(() => assertNoAccessCodes({ notes: text })).toThrow(/door, lock or keybox code/);
  });

  it.each([
    "Check the door, code red alert, call 2 people",
    "Lock up when done",
    "Checkout 11 AM, 4 guests",
    "Room 204 needs towels",
    "Closet is in the garage",
  ])("allows ordinary text %j", (text) => {
    expect(textContainsAccessCode(text)).toBe(false);
  });

  it("blocks code field names anywhere, even nested", () => {
    expect(isBlockedFieldName("door_code")).toBe(true);
    expect(isBlockedFieldName("keyboxPin")).toBe(true);
    expect(isBlockedFieldName("lockbox_combination")).toBe(true);
    expect(findAccessCodes({ property: { details: { gate_code: "x" } } })).toHaveLength(1);
  });

  it("allows the dedicated closet code and wifi fields", () => {
    expect(isBlockedFieldName("cleaner_closet_code")).toBe(false);
    expect(findAccessCodes({ cleaner_closet_code: "Lock code 1234", wifi_password: "door code 1111" })).toHaveLength(0);
  });

  it("redacts codes in log text", () => {
    const out = redactAccessCodesInText("Guest said the door code 4821 didn't work");
    expect(out).not.toContain("4821");
    expect(out).toContain("[REDACTED-CODE]");
  });
});

describe("wider phrasing", () => {
  it("catches a code a few words after the word code", () => {
    expect(textContainsAccessCode("Lockbox code for supplies is 9876")).toBe(true);
  });
});
