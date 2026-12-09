/**
 * Always-on worker (Railway). Runs the pg-boss job queue: scheduled agent
 * runs, syncs, reminders, escalations, text alerts and (later) the
 * Playwright browser-login agents.
 */
import { createServer } from "node:http";
import { PgBoss } from "pg-boss";
import { smsKeyword, verifyTwilioSignature } from "@bg/integrations";
import { makeSql } from "./db";
import { handleInboundSms, handleSmsStatus } from "./notify";
import { createLogger } from "@bg/core";
import { installOwnerRezOutboundGuard } from "@bg/integrations/ownerrez";
import { registerJobs } from "./jobs";

const log = createLogger("worker");

// Hard rule 1: any non-GET request to OwnerRez from this process throws.
installOwnerRezOutboundGuard();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  log.error("DATABASE_URL is not set. See README, section 'Worker (Railway)'.");
  process.exit(1);
}

const boss = new PgBoss({ connectionString: databaseUrl, max: 5 });
boss.on("error", (err) => log.error({ err }, "queue error"));

let healthy = false;
const port = Number(process.env.PORT ?? 8080);
const sql = makeSql(boss);

function readForm(req: import("node:http").IncomingMessage): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 100_000) req.destroy();
    });
    req.on("end", () => resolve(Object.fromEntries(new URLSearchParams(body))));
    req.on("error", reject);
  });
}

/**
 * Twilio webhooks (replies like STOP, and delivery status). Every request
 * must carry a valid Twilio signature, checked with the auth token.
 */
async function twilioWebhook(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, kind: "inbound" | "status") {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const base = process.env.WORKER_PUBLIC_URL?.replace(/\/$/, "");
  const params = await readForm(req);
  if (!token || !base || !verifyTwilioSignature(token, `${base}${req.url}`, params, req.headers["x-twilio-signature"] as string | undefined)) {
    log.warn({ kind }, "rejected unsigned Twilio webhook");
    res.writeHead(403).end();
    return;
  }
  if (kind === "status") {
    await handleSmsStatus(sql, params.MessageSid ?? "", params.MessageStatus ?? "", params.ErrorCode);
    res.writeHead(204).end();
    return;
  }
  const reply = await handleInboundSms(sql, params.From ?? "", smsKeyword(params.Body ?? ""));
  const escaped = reply.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  res.writeHead(200, { "content-type": "text/xml" });
  res.end(`<?xml version="1.0" encoding="UTF-8"?><Response>${reply ? `<Message>${escaped}</Message>` : ""}</Response>`);
}

const server = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(healthy ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: healthy }));
    return;
  }
  if (req.method === "POST" && (req.url === "/twilio/inbound" || req.url === "/twilio/status")) {
    twilioWebhook(req, res, req.url === "/twilio/inbound" ? "inbound" : "status").catch((err) => {
      log.error({ err }, "twilio webhook failed");
      if (!res.headersSent) res.writeHead(500).end();
    });
    return;
  }
  res.writeHead(404).end();
});

async function main() {
  await boss.start();
  await registerJobs(boss, log);
  healthy = true;
  server.listen(port, () => log.info({ port }, "worker started"));
}

async function shutdown(signal: string) {
  log.info({ signal }, "shutting down");
  healthy = false;
  server.close();
  await boss.stop({ graceful: true, timeout: 20_000 });
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

main().catch((err) => {
  log.error({ err }, "worker failed to start");
  process.exit(1);
});
