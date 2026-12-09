/**
 * Text messages (staff alerts only, never guests: hard rule 2). One small
 * interface so the provider can be swapped. Twilio is called over HTTPS with
 * no SDK. Stub mode records the text instead of sending it.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError, withRetry } from "./http";

export interface SmsProvider {
  readonly name: string;
  send(to: string, body: string, statusCallbackUrl?: string): Promise<{ id: string; stub: boolean }>;
}

export function createStubSms(): SmsProvider {
  let n = 0;
  return { name: "stub", async send() { return { id: `stub-${Date.now()}-${n++}`, stub: true }; } };
}

export function createTwilioSms(opts: { accountSid: string; authToken: string; from: string; fetchImpl?: typeof fetch }): SmsProvider {
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    name: "twilio",
    async send(to, body, statusCallbackUrl) {
      const form = new URLSearchParams({ To: to, From: opts.from, Body: body });
      if (statusCallbackUrl) form.set("StatusCallback", statusCallbackUrl);
      return withRetry(async () => {
        const res = await doFetch(`https://api.twilio.com/2010-04-01/Accounts/${opts.accountSid}/Messages.json`, {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${opts.accountSid}:${opts.authToken}`).toString("base64")}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form,
        });
        if (!res.ok) throw new HttpError(res.status, `Twilio send failed (${res.status})`);
        const json = (await res.json()) as { sid: string };
        return { id: json.sid, stub: false };
      });
    },
  };
}

/**
 * Twilio signs every webhook: HMAC-SHA1 of the full URL plus the POST
 * parameters sorted by name, base64 encoded, in X-Twilio-Signature.
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

export function verifyTwilioSignature(authToken: string, url: string, params: Record<string, string>, signature: string | null | undefined): boolean {
  if (!signature) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const got = Buffer.from(signature);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export type SmsKeyword = "stop" | "start" | "help" | null;

/** Carrier-standard keywords. STOP-type words opt out immediately. */
export function smsKeyword(body: string): SmsKeyword {
  const w = body.trim().toUpperCase();
  if (["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"].includes(w)) return "stop";
  if (["START", "YES", "UNSTOP"].includes(w)) return "start";
  if (["HELP", "INFO"].includes(w)) return "help";
  return null;
}

/** Normalize US phone numbers to E.164 (+1XXXXXXXXXX). Returns null if it doesn't look valid. */
export function toE164(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "");
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits;
  const d = digits.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
}
