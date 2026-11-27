import Link from "next/link";
import { localDate, localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { Badge, Card } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function windowBounds() {
  const now = Date.now();
  return { from: new Date(now - 12 * 3600_000).toISOString(), to: new Date(now + 48 * 3600_000).toISOString() };
}

/** Field home: my jobs today and tomorrow, in order, with directions. */
export default async function MyDayPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const access = await requireAccess();
  const { done } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const bounds = windowBounds();
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, title, kind, status, window_start, window_end, scheduled_start, properties(id, name, address, timezone)")
    .eq("assignee_person_id", access.person_id)
    .is("archived_at", null)
    .not("status", "in", "(cancelled)")
    .gte("window_end", bounds.from)
    .lt("window_start", bounds.to)
    .order("window_start");

  const byDay = new Map<string, NonNullable<typeof jobs>>();
  for (const j of jobs ?? []) {
    const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
    const day = localDate(new Date(j.scheduled_start ?? j.window_start), p?.timezone ?? "America/New_York");
    byDay.set(day, [...(byDay.get(day) ?? []), j]);
  }

  return (
    <AppShell access={access}>
      <h1 className="mb-3 text-2xl font-semibold">My day</h1>
      {done ? <p role="status" className="mb-3 rounded-lg bg-green-600/15 p-3 text-sm">Job finished. Nice work!</p> : null}
      <div className="space-y-4" data-testid="my-day">
        {[...byDay.entries()].map(([day, list]) => (
          <Card key={day} title={new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })}>
            <ol className="space-y-3">
              {list.map((j) => {
                const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
                const tz = p?.timezone ?? "America/New_York";
                return (
                  <li key={j.id} className="rounded-lg border border-[var(--border)] p-3">
                    <Link href={`/field/jobs/${j.id}`} className="block">
                      <p className="text-lg font-semibold">{p?.name}</p>
                      <p className="text-sm text-[var(--muted)]">{j.title || j.kind} · {localTime(new Date(j.window_start), tz)}–{localTime(new Date(j.window_end), tz)}</p>
                    </Link>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                      <Badge tone={j.status === "completed" ? "good" : j.status === "in_progress" ? "warn" : "neutral"}>{j.status.replace("_", " ")}</Badge>
                      {p?.address ? (
                        <a className="underline" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address)}`}>Directions</a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>
        ))}
        {byDay.size === 0 ? <p className="text-sm text-[var(--muted)]">No jobs today or tomorrow.</p> : null}
      </div>
    </AppShell>
  );
}
