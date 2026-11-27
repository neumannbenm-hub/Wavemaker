import Link from "next/link";
import { Badge, Button, Select } from "@/components/ui";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { simulateStubChange, syncNow } from "../actions";

const PMS = new Set(["ownerrez", "cloudbeds", "mews"]);

/** Health details for one connection: last sync, error rate, rate-limit headroom, recent runs and writes. */
export async function ConnectionHealth({ connection }: {
  connection: { id: string; system: string; mode: string; last_success_at: string | null; last_run_at: string | null; last_error: string | null; error_rate: number | null; rate_limit_remaining: number | null };
}) {
  const supabase = await createSupabaseServerClient();
  const [{ data: runs }, { data: writes }] = await Promise.all([
    supabase.from("integration_runs").select("id, kind, status, started_at, records_read, records_changed, summary").eq("connection_id", connection.id).order("started_at", { ascending: false }).limit(5),
    supabase.from("integration_writes").select("id, entity_type, result, created_at").eq("connection_id", connection.id).order("created_at", { ascending: false }).limit(5),
  ]);
  const latest = runs?.[0];
  const unmatched = ((latest?.summary as { unmatched_listings?: { externalId: string; name: string }[] } | null)?.unmatched_listings) ?? [];
  const isPms = PMS.has(connection.system);
  const { data: bookings } = connection.system === "ownerrez" && connection.mode === "stub"
    ? await supabase.from("reservations").select("external_id, check_out, status").eq("system", "ownerrez").gte("check_out", new Date().toISOString().slice(0, 10)).order("check_out").limit(15)
    : { data: null };

  return (
    <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-3 text-sm" data-testid={`health-${connection.system}`}>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <span>Last successful sync: <strong>{connection.last_success_at ? new Date(connection.last_success_at).toLocaleString() : "never"}</strong></span>
        <span>Error rate (last 20): <strong>{connection.error_rate === null ? "—" : `${Math.round(Number(connection.error_rate) * 100)}%`}</strong></span>
        <span>Rate-limit headroom: <strong>{connection.rate_limit_remaining ?? "—"}</strong></span>
      </div>
      {connection.last_error ? <p className="text-[var(--danger)]">Last error: {connection.last_error}</p> : null}
      {isPms ? (
        <form action={syncNow}>
          <input type="hidden" name="id" value={connection.id} />
          <Button variant="secondary" type="submit">Sync now</Button>
        </form>
      ) : null}
      {runs && runs.length > 0 ? (
        <details>
          <summary className="cursor-pointer underline">Recent runs</summary>
          <ul className="mt-2 space-y-1">
            {runs.map((r) => (
              <li key={r.id}>
                <Badge tone={r.status === "succeeded" ? "good" : r.status === "failed" ? "bad" : "warn"}>{r.status}</Badge>{" "}
                {r.kind} · {new Date(r.started_at).toLocaleString()} · read {r.records_read}, changed {r.records_changed}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {writes && writes.length > 0 ? (
        <details>
          <summary className="cursor-pointer underline">Recent writes to {connection.system}</summary>
          <ul className="mt-2 space-y-1">{writes.map((w) => <li key={w.id}>{w.entity_type}: {w.result} · {new Date(w.created_at).toLocaleString()}</li>)}</ul>
        </details>
      ) : null}
      {unmatched.length > 0 ? (
        <div data-testid="unmatched-listings">
          <p className="font-medium">Listings with no property in the app yet:</p>
          <ul className="mt-1 space-y-1">
            {unmatched.map((l) => (
              <li key={l.externalId}>
                {l.name} ({l.externalId}){" "}
                <Link className="underline" href={`/properties/new?pms=${connection.system}&ext=${encodeURIComponent(l.externalId)}&name=${encodeURIComponent(l.name)}`}>
                  Create property
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {bookings && bookings.length > 0 ? (
        <form action={simulateStubChange} className="flex flex-wrap items-center gap-2" data-testid="stub-simulator">
          <span className="text-[var(--muted)]">Stub only: simulate a booking change</span>
          <Select name="external_id" aria-label="Booking">
            {bookings.map((b) => <option key={b.external_id} value={b.external_id}>{b.external_id} (out {b.check_out}{b.status === "canceled" ? ", cancelled" : ""})</option>)}
          </Select>
          <Select name="change" aria-label="Change">
            <option value="extend">Check out a day later</option>
            <option value="cancel">Cancel the booking</option>
            <option value="reset">Undo simulated change</option>
          </Select>
          <Button variant="secondary" type="submit">Simulate</Button>
        </form>
      ) : null}
    </div>
  );
}
