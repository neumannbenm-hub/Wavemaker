import { describe, expect, it, vi } from "vitest";
import { HttpError, RateLimiter, withRetry } from "./http";

describe("withRetry", () => {
  it("retries retryable errors with growing delays, then succeeds", async () => {
    const delays: number[] = [];
    let calls = 0;
    const out = await withRetry(
      async () => {
        calls++;
        if (calls < 3) throw new HttpError(503, "busy");
        return "ok";
      },
      { sleep: async (ms) => void delays.push(ms), random: () => 1 },
    );
    expect(out).toBe("ok");
    expect(delays).toEqual([500, 1000]);
  });

  it("does not retry a 400", async () => {
    const fn = vi.fn(async () => { throw new HttpError(400, "bad"); });
    await expect(withRetry(fn, { sleep: async () => {} })).rejects.toThrow("bad");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("honors Retry-After and gives up after the limit", async () => {
    const delays: number[] = [];
    await expect(
      withRetry(async () => { throw new HttpError(429, "slow down", 5000); }, { retries: 2, sleep: async (ms) => void delays.push(ms), random: () => 0 }),
    ).rejects.toThrow("slow down");
    expect(delays).toEqual([5000, 5000]);
  });
});

describe("RateLimiter", () => {
  it("waits once the window is full", async () => {
    let t = 0;
    const waits: number[] = [];
    const lim = new RateLimiter(2, 1000, () => t, async (ms) => { waits.push(ms); t += ms; });
    await lim.take();
    await lim.take();
    expect(lim.remaining()).toBe(0);
    await lim.take();
    expect(waits).toEqual([1001]);
  });
});
