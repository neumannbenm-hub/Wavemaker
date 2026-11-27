import { describe, expect, it } from "vitest";
import { redact, REDACTED_SECRET } from "./redact";

describe("log redaction (hard rules 3 and 11)", () => {
  it("removes credentials by field name, at any depth", () => {
    const out = redact({
      system: "turno",
      api_key: "abc",
      nested: { password: "p", accessToken: "t", Authorization: "Bearer x" },
    });
    expect(out).toEqual({
      system: "turno",
      api_key: REDACTED_SECRET,
      nested: { password: REDACTED_SECRET, accessToken: REDACTED_SECRET, Authorization: REDACTED_SECRET },
    });
  });

  it("removes closet codes, wifi passwords and access-code fields", () => {
    const out = redact({ cleaner_closet_code: "SAMPLE-0000", wifi_password: "w", door_code: "1" });
    expect(Object.values(out)).toEqual([REDACTED_SECRET, REDACTED_SECRET, REDACTED_SECRET]);
  });

  it("removes bearer tokens and JWTs inside free text", () => {
    const jwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "abcdefghijklmnop"].join(".");
    const out = redact(`calling with Bearer abc.def.ghi and ${jwt}`);
    expect(out).not.toContain("abc.def.ghi");
    expect(out).not.toContain(jwt);
  });

  it("redacts error messages", () => {
    const out = redact(new Error("door code 4821 failed")) as unknown as { message: string };
    expect(out.message).not.toContain("4821");
  });
});
