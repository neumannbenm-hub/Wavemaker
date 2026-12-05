/**
 * Approved writes to a hotel booking system (room status). Each one was queued by
 * queue_room_status_write after a person approved it in context, and is checked again
 * here: the connection's write switch must still be on. OwnerRez is never written to.
 */
import type { Logger } from "@bg/core";
import { createHotelStubWriter, createMewsRoomStatusWriter, parseMewsCredential } from "@bg/integrations";
import type { Sql } from "./db";

export async function runPmsWrite(sql: Sql, log: Logger, writeId: string) {
  const [w] = await sql<{ id: string; system: string; payload: { room: string | null; status: string }; result: string; mode: string | null; writes_enabled: boolean | null; credential_id: string | null }>(
    `select w.id, w.system, w.payload, w.result, c.mode, c.writes_enabled, c.credential_id
     from public.integration_writes w left join public.integration_connections c on c.id = w.connection_id where w.id = $1`, [writeId]);
  if (!w || w.result !== "pending") return { skipped: true };
  const finish = (result: "succeeded" | "failed" | "blocked", error: string | null, extra: Record<string, unknown> = {}) =>
    sql(`update public.integration_writes set result = $2, error = $3, payload = payload || $4::jsonb where id = $1`, [w.id, result, error, JSON.stringify(extra)]);

  if (w.system === "ownerrez") return finish("blocked", "OwnerRez is read-only.");
  if (!w.writes_enabled) return finish("blocked", "The write switch for this connection was turned off.");
  if (!w.payload.room) return finish("failed", "This room isn't linked to a booking-system room.");
  let writer;
  if (w.mode === "stub") writer = createHotelStubWriter(w.system as "mews" | "cloudbeds");
  else if (w.system === "mews" && w.mode === "api") {
    writer = createMewsRoomStatusWriter({
      getCredentials: async () => {
        const [c] = w.credential_id ? await sql<{ v: string | null }>(`select app.read_integration_credential($1) as v`, [w.credential_id]) : [];
        return parseMewsCredential(c?.v ?? null);
      },
    });
  } else return finish("failed", "Live write-back isn't built for this booking system yet; nothing was sent.");
  let res;
  try {
    res = await writer.writeRoomStatus(w.payload.room, w.payload.status);
  } catch (err) {
    await finish("failed", err instanceof Error ? err.message.slice(0, 300) : "Write failed");
    log.warn({ writeId: w.id, system: w.system }, "pms room status write failed");
    return { ok: false };
  }
  await finish(res.ok ? "succeeded" : "failed", res.ok ? null : "Write failed", { reference: res.reference, stub: res.stub });
  log.info({ writeId: w.id, system: w.system, stub: res.stub }, "pms room status write");
  return { ok: res.ok };
}
