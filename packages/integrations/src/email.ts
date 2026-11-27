/** Email alerts through Resend's HTTPS API (no SDK). Stub mode records instead of sending. */
import { HttpError, withRetry } from "./http";

export interface EmailProvider {
  readonly name: string;
  send(to: string, subject: string, text: string): Promise<{ id: string; stub: boolean }>;
}

export function createStubEmail(): EmailProvider {
  return { name: "stub", async send() { return { id: `stub-email-${Date.now()}`, stub: true }; } };
}

export function createResendEmail(opts: { apiKey: string; from: string; fetchImpl?: typeof fetch }): EmailProvider {
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    name: "resend",
    async send(to, subject, text) {
      return withRetry(async () => {
        const res = await doFetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: opts.from, to: [to], subject, text }),
        });
        if (!res.ok) throw new HttpError(res.status, `Resend send failed (${res.status})`);
        const json = (await res.json()) as { id: string };
        return { id: json.id, stub: false };
      });
    },
  };
}
