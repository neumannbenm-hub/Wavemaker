import { describe, expect, it } from "vitest";
import { quietHoursEnd } from "./quiet-hours";

const tz = "America/New_York";
describe("quiet hours", () => {
  it("holds a late-night alert until morning", () => {
    // 11 PM New York on Dec 4 = 04:00Z Dec 5
    expect(quietHoursEnd(new Date("2026-12-05T04:00:00Z"), tz, "21:00", "07:00")?.toISOString()).toBe("2026-12-05T12:00:00.000Z");
  });
  it("holds an early-morning alert until the end time the same day", () => {
    expect(quietHoursEnd(new Date("2026-12-05T10:00:00Z"), tz, "21:00", "07:00")?.toISOString()).toBe("2026-12-05T12:00:00.000Z");
  });
  it("lets daytime alerts through", () => {
    expect(quietHoursEnd(new Date("2026-12-05T16:00:00Z"), tz, "21:00", "07:00")).toBeNull();
  });
  it("supports same-day ranges and off", () => {
    expect(quietHoursEnd(new Date("2026-12-05T18:00:00Z"), tz, "12:00", "14:00")?.toISOString()).toBe("2026-12-05T19:00:00.000Z");
    expect(quietHoursEnd(new Date("2026-12-05T04:00:00Z"), tz, null, null)).toBeNull();
  });
});
