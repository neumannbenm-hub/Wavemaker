/**
 * Reservation sync (OwnerRez, Cloudbeds, Mews): READ from the booking system,
 * write only to our own database. Then rebuild turnovers for rentals.
 * Every run is recorded in integration_runs and shown on the health panel.
 */
import { computeTurnovers, localDate, type Logger } from "@bg/core";
import { createReservationSource, type PmsListing, type PmsReservation, type PmsSystem } from "@bg/integrations";
import type { OwnerRezMcpToolMap, StubOverrides } from "@bg/integrations/ownerrez";
import { getSetting, type Sql } from "./db";
import { planHotelTasks, recordPmsEvents } from "./housekeeping";

interface Connection {
  id: string;
  system: PmsSystem;
  mode: "stub" | "api" | "mcp" | "browser";
  credential_id: string | null;
  mcp_server_url: string | null;
  last_success_at: string | null;
}

export interface SyncOutcome {
  ok: boolean;
  read: number;
  changed: number;
  turnovers: { created: number; updated: number; cancelled: number };
  moved: { job_id: string; person_id: string; cancelled?: boolean }[];
  unmatchedListings: { externalId: string; name: string }[];
  /** Hotel rooms linked or added from the booking system on this run. */
  roomsLinked?: number;
  error?: string;
}

export async function syncConnection(sql: Sql, log: Logger, connectionId: string): Promise<SyncOutcome> {
  const [conn] = await sql<Connection>(
    `select id, system, mode, credential_id, mcp_server_url, last_success_at from public.integration_connections
     where id = $1 and archived_at is null and system in ('ownerrez', 'cloudbeds', 'mews')`,
    [connectionId],
  );
  if (!conn) throw new Error("Connection not found or not a booking system.");

  const [run] = await sql<{ id: string }>(
    `insert into public.integration_runs (connection_id, system, kind) values ($1, $2, 'poll') returning id`,
    [conn.id, conn.system],
  );
  const outcome: SyncOutcome = { ok: false, read: 0, changed: 0, turnovers: { created: 0, updated: 0, cancelled: 0 }, moved: [], unmatchedListings: [] };

  try {
    // Stub bookings are laid out around a fixed "anchor" day so they don't shift every midnight.
    let anchor = await getSetting<string>(sql, "stub.anchor_date", "");
    if (conn.mode === "stub" && !anchor) {
      // The company's calendar day (Eastern), not UTC: in the evening UTC is already tomorrow.
      anchor = localDate(new Date(), "America/New_York");
      await sql(
        `insert into public.settings (key, value, description) values ('stub.anchor_date', $1::jsonb, 'Stub mode only: the day fake bookings are laid out around.')
         on conflict (key) do nothing`,
        [JSON.stringify(anchor)],
      );
    }
    const horizonDays = Number(await getSetting(sql, "scheduling.sync_horizon_days", 60));
    const source = createReservationSource(conn.system, conn.mode, {
      horizonDays,
      today: anchor ? new Date(`${anchor}T12:00:00Z`) : undefined,
      getCredential: async () => {
        if (!conn.credential_id) return null;
        const [c] = await sql<{ v: string | null }>(`select app.read_integration_credential($1) as v`, [conn.credential_id]);
        return c?.v ?? null;
      },
      mcpServerUrl: conn.mcp_server_url,
      ownerRezMcpTools: await getSetting<OwnerRezMcpToolMap | null>(sql, "ownerrez.mcp_tools", null),
      stubOverrides: conn.system === "ownerrez" ? await getSetting<StubOverrides>(sql, "stub.ownerrez.overrides", {}) : undefined,
    });

    const listings = await source.listProperties();
    const props = await sql<{ id: string; pms_property_id: string; status: string; business_unit: string; archived_at: string | null }>(
      `select id, pms_property_id, status, business_unit, archived_at from public.properties where pms_system = $1 and pms_property_id is not null`,
      [conn.system],
    );
    const propByExt = new Map(props.map((p) => [p.pms_property_id, p]));
    outcome.unmatchedListings = listings.filter((l) => l.active && !propByExt.has(l.externalId)).map((l) => ({ externalId: l.externalId, name: l.name }));

    // First sync reads the whole horizon; later syncs read only what changed.
    const since = conn.last_success_at ?? new Date(Date.now() - 30 * 86400_000).toISOString();
    const reservations = await source.listReservationsChangedSince(since);
    outcome.read = reservations.length;

    // Hotels: link each booking-system room to its room in the app, so nobody copies room codes by hand.
    for (const l of listings) {
      const p = propByExt.get(l.externalId);
      if (!p || p.business_unit !== "hotel" || p.archived_at || !l.rooms?.length) continue;
      outcome.roomsLinked = (outcome.roomsLinked ?? 0) + (await linkRooms(sql, p.id, l.rooms));
    }

    const units = await sql<{ id: string; property_id: string; pms_unit_id: string | null; name: string }>(
      `select id, property_id, pms_unit_id, name from public.units where archived_at is null and property_id = any($1::uuid[])`,
      [props.map((p) => p.id)],
    );
    const unitFor = (propertyId: string, r: PmsReservation) => {
      const list = units.filter((u) => u.property_id === propertyId);
      if (r.roomExternalId) return list.find((u) => u.pms_unit_id === r.roomExternalId)?.id ?? null;
      return list.length === 1 ? list[0]!.id : null;
    };

    const rows: Record<string, unknown>[] = [];
    const deadLetters: { payload: unknown; error: string }[] = [];
    for (const r of reservations) {
      const p = propByExt.get(r.propertyExternalId);
      if (!p) continue; // listing not linked to a property yet (shown as a suggestion)
      if (!(r.checkOut > r.checkIn)) {
        deadLetters.push({ payload: { externalId: r.externalId }, error: "check-out is not after check-in" });
        continue;
      }
      rows.push({
        external_id: r.externalId, property_id: p.id, unit_id: unitFor(p.id, r),
        check_in: r.checkIn, check_out: r.checkOut, check_in_time: r.checkInTime ?? null, check_out_time: r.checkOutTime ?? null,
        status: r.status, guest_name: r.guestName, guest_count: r.guestCount, source_updated_at: r.updatedAt,
      });
    }
    // Hotels: record what changed as booking-system events (idempotent) before saving.
    if (conn.system !== "ownerrez") await recordPmsEvents(sql, conn.id, conn.system, rows, localDate(new Date(), "America/New_York"));
    for (const d of deadLetters) {
      await sql(`insert into public.dead_letters (connection_id, system, payload, error) values ($1, $2, $3::jsonb, $4)`, [
        conn.id, conn.system, JSON.stringify(d.payload), d.error,
      ]);
    }
    const [up] = await sql<{ r: { inserted: number; changed: number } }>(`select app.upsert_reservations($1, $2::jsonb) as r`, [conn.system, JSON.stringify(rows)]);
    outcome.changed = (up?.r.inserted ?? 0) + (up?.r.changed ?? 0);

    // Rebuild turnovers for active rentals on this booking system.
    const openHours = Number(await getSetting(sql, "scheduling.open_window_hours", 72));
    const defaultMinutes = Number(await getSetting(sql, "scheduling.default_turnover_minutes", 180));
    const rentals = await sql<{ id: string; timezone: string; default_checkin_time: string | null; default_checkout_time: string | null; turnover_minutes: number | null }>(
      `select id, timezone, default_checkin_time::text, default_checkout_time::text, turnover_minutes from public.properties
       where pms_system = $1 and business_unit = 'rental' and status = 'active' and archived_at is null and pms_property_id is not null`,
      [conn.system],
    );
    for (const prop of rentals) {
      const from = localDate(new Date(Date.now() - 86400_000), prop.timezone);
      const to = localDate(new Date(Date.now() + horizonDays * 86400_000), prop.timezone);
      const res = await sql<{ id: string; unit_id: string | null; check_in: string; check_out: string; check_in_time: string | null; check_out_time: string | null; status: string }>(
        `select id, unit_id, check_in::text, check_out::text, check_in_time::text, check_out_time::text, status
         from public.reservations where property_id = $1 and archived_at is null and check_out >= $2::date - 1`,
        [prop.id, from],
      );
      const desired = computeTurnovers(
        { timezone: prop.timezone, defaultCheckinTime: prop.default_checkin_time, defaultCheckoutTime: prop.default_checkout_time, turnoverMinutes: prop.turnover_minutes },
        res.map((r) => ({ id: r.id, unitId: r.unit_id, checkIn: r.check_in, checkOut: r.check_out, checkInTime: r.check_in_time, checkOutTime: r.check_out_time, status: r.status as "booked" })),
        { defaultTurnoverMinutes: defaultMinutes, openWindowHours: openHours, fromDate: from, toDate: to },
      );
      const [applied] = await sql<{ r: { created: number; updated: number; cancelled: number; moved: SyncOutcome["moved"] } }>(
        `select app.apply_turnovers($1, $2::jsonb, $3::date) as r`,
        [prop.id, JSON.stringify(desired.map((d) => ({
          reservation_out_id: d.reservationOutId, reservation_in_id: d.reservationInId, unit_id: d.unitId,
          window_start: d.windowStart, window_end: d.windowEnd, estimated_minutes: d.estimatedMinutes,
        }))), from],
      );
      if (applied) {
        outcome.turnovers.created += applied.r.created;
        outcome.turnovers.updated += applied.r.updated;
        outcome.turnovers.cancelled += applied.r.cancelled;
        outcome.moved.push(...applied.r.moved);
      }
    }

    // Hotels: mirror the booking system's own room status next to ours (read-only).
    if (conn.system !== "ownerrez" && source.listRoomStatuses) {
      const statuses = await source.listRoomStatuses();
      const hotelIds = props.map((p) => p.id);
      for (const st of statuses) {
        await sql(`update public.units set pms_room_status = $1, pms_status_at = now()
                   where pms_unit_id = $2 and property_id = any($3::uuid[]) and pms_room_status is distinct from $1`, [st.status, st.roomExternalId, hotelIds]);
      }
    }

    // Hotels: plan and apply today's and tomorrow's room tasks.
    if (conn.system !== "ownerrez") {
      const hotels = await sql<{ id: string }>(`select id from public.properties where pms_system = $1 and business_unit = 'hotel' and status = 'active' and archived_at is null`, [conn.system]);
      for (const h of hotels) await planHotelTasks(sql, log, h.id);
    }

    const remaining = (source as { rateLimitRemaining?: () => number }).rateLimitRemaining?.() ?? null;
    await sql(
      `update public.integration_runs set status = $2, finished_at = now(), records_read = $3, records_changed = $4,
         error_count = $5, summary = $6::jsonb where id = $1`,
      [run!.id, deadLetters.length ? "partial" : "succeeded", outcome.read, outcome.changed, deadLetters.length,
       JSON.stringify({ turnovers: outcome.turnovers, unmatched_listings: outcome.unmatchedListings })],
    );
    await sql(
      `update public.integration_connections set health_status = 'healthy', last_success_at = now(), last_run_at = now(),
         last_error = null, rate_limit_remaining = $2,
         error_rate = (select avg(case when status = 'failed' then 1 else 0 end) from
           (select status from public.integration_runs where connection_id = $1 order by started_at desc limit 20) r)
       where id = $1`,
      [conn.id, remaining],
    );
    outcome.ok = true;
    log.info({ system: conn.system, mode: conn.mode, read: outcome.read, changed: outcome.changed, turnovers: outcome.turnovers }, "sync finished");
    return outcome;
  } catch (e) {
    const message = e instanceof Error ? e.message : "sync failed";
    outcome.error = message;
    await sql(`update public.integration_runs set status = 'failed', finished_at = now(), error_count = 1, summary = $2::jsonb where id = $1`, [
      run!.id, JSON.stringify({ error: message }),
    ]);
    const needsLogin = /401|403|login|credential/i.test(message);
    await sql(
      `update public.integration_connections set health_status = $2, last_run_at = now(), last_error = $3,
         error_rate = (select avg(case when status = 'failed' then 1 else 0 end) from
           (select status from public.integration_runs where connection_id = $1 order by started_at desc limit 20) r)
       where id = $1`,
      [conn.id, needsLogin ? "needs_login" : conn.mode === "stub" ? "failing" : "failing", message.slice(0, 500)],
    );
    log.error({ system: conn.system, err: message }, "sync failed");
    return outcome;
  }
}

/** Which connections a scheduled tick should sync. */
export async function connectionsToSync(sql: Sql): Promise<string[]> {
  const rows = await sql<{ id: string }>(
    `select id from public.integration_connections where archived_at is null and system in ('ownerrez', 'cloudbeds', 'mews')`,
  );
  return rows.map((r) => r.id);
}

/**
 * Links booking-system rooms to the app's rooms for one hotel:
 * 1. already linked by the booking system's room id → keep (room type and floor filled in if empty);
 * 2. otherwise a room with the same name (e.g. "101") that isn't linked yet → link it;
 * 3. otherwise add the room, but only guest rooms (not parking spots or meeting rooms).
 * Never unlinks, renames or archives a room: people stay in charge of that.
 */
export async function linkRooms(
  sql: Sql,
  propertyId: string,
  rooms: NonNullable<PmsListing["rooms"]>,
): Promise<number> {
  const existing = await sql<{ id: string; name: string; pms_unit_id: string | null }>(
    `select id, name, pms_unit_id from public.units where property_id = $1 and archived_at is null`, [propertyId]);
  const byExt = new Map(existing.filter((u) => u.pms_unit_id).map((u) => [u.pms_unit_id!, u]));
  const byName = new Map(existing.map((u) => [u.name.trim().toLowerCase(), u]));
  let n = 0;
  for (const r of rooms) {
    const name = r.name.trim();
    if (!name) continue;
    const linked = byExt.get(r.externalId);
    if (linked) {
      await sql(`update public.units set room_type = coalesce(room_type, $2), floor = coalesce(floor, $3) where id = $1 and (room_type is null or floor is null)`,
        [linked.id, r.roomType ?? null, r.floor ?? null]);
      continue;
    }
    const same = byName.get(name.toLowerCase());
    if (same) {
      if (same.pms_unit_id) continue; // that room is linked to a different booking-system room; leave it for a person
      await sql(`update public.units set pms_unit_id = $2, room_type = coalesce(room_type, $3), floor = coalesce(floor, $4) where id = $1`,
        [same.id, r.externalId, r.roomType ?? null, r.floor ?? null]);
      same.pms_unit_id = r.externalId;
      n++;
      continue;
    }
    if (r.kind !== "room") continue; // unknown or not a guest room: don't add it
    const [added] = await sql<{ id: string }>(
      `insert into public.units (property_id, name, room_type, floor, pms_unit_id) values ($1, $2, $3, $4, $5)
       on conflict do nothing returning id`, [propertyId, name, r.roomType ?? null, r.floor ?? null, r.externalId]);
    if (added) { byName.set(name.toLowerCase(), { id: added.id, name, pms_unit_id: r.externalId }); n++; }
  }
  return n;
}
