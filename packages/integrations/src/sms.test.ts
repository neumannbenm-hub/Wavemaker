import { describe, expect, it } from "vitest";
import { smsKeyword, toE164, twilioSignature, verifyTwilioSignature } from "./sms";

describe("Twilio webhooks", () => {
  it("verifies Twilio's signature and rejects tampering", () => {
    const token = "test-token-not-real";
    const url = "https://worker.example/twilio/inbound";
    const params = { From: "+15550100001", Body: "STOP", MessageSid: "SM1" };
    const sig = twilioSignature(token, url, params);
    expect(verifyTwilioSignature(token, url, params, sig)).toBe(true);
    expect(verifyTwilioSignature(token, url, { ...params, Body: "START" }, sig)).toBe(false);
    expect(verifyTwilioSignature(token, url, params, null)).toBe(false);
  });
  it("understands STOP, START and HELP", () => {
    expect(smsKeyword(" stop ")).toBe("stop");
    expect(smsKeyword("Unsubscribe")).toBe("stop");
    expect(smsKeyword("START")).toBe("start");
    expect(smsKeyword("help")).toBe("help");
    expect(smsKeyword("thanks")).toBeNull();
  });
  it("normalizes US numbers", () => {
    expect(toE164("(555) 010-0001")).toBe("+15550100001");
    expect(toE164("+44 20 7946 0000")).toBe("+442079460000");
    expect(toE164("123")).toBeNull();
  });
});
