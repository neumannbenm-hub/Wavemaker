/**
 * Always-on worker (Railway). Runs the pg-boss job queue: scheduled agent
 * runs, syncs, reminders, escalations, text alerts and (later) the
 * Playwright browser-login agents.
 */
import { createServer } from "node:http";
import { PgBoss } from "pg-boss";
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
const server = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(healthy ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: healthy }));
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
