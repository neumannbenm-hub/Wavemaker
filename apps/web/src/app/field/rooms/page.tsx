import { getLocale, getTranslations } from "next-intl/server";
import { localDate, localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { setGuestRequestStatus } from "@/app/hotels/requests-actions";
import { typeName } from "@/lib/server/guest-requests";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PrefetchRooms } from "./prefetch";
import { SyncStatus } from "./sync-status";

const TZ = "America/New_York";

/** A room attendant's rooms for today, grouped by floor in route order. */
export default async function MyRoomsPage() {
  const access = await requireAccess();
  const t = await getTranslations("staff");
  const locale = await getLocale();
  const supabase = await createSupabaseServerClient();
  const today = localDate(new Date(), TZ);
  const { data: jobs } = await supabase.from("jobs")
    .select("id, title, task_type, status, priority_rank, window_start, window_end, units(name, sort, room_type, hotel_zones(name, sort)), properties(name, timezone)")
    .eq("assignee_person_id", access.person_id).in("kind", ["hk_room", "inspection"]).not("task_type", "is", null).is("archived_at", null)
    .neq("status", "cancelled").gte("window_start", `${today}T00:00:00Z`).lt("window_start", new Date(Date.parse(`${today}T00:00:00Z`) + 36 * 3600_000).toISOString());
  const { data: asks } = await supabase.from("guest_requests").select("id, property_id, details, due_at, priority, units(name), guest_request_types(name, name_i18n), properties(timezone)")
    .eq("assignee_person_id", access.person_id).in("status", ["open", "in_progress"]).is("archived_at", null).order("due_at");
  const { data: open } = await supabase.from("time_entries").select("job_id").eq("person_id", access.person_id).is("ended_at", null).is("archived_at", null);
  const working = new Set((open ?? []).map((o) => o.job_id));
  const rows = (jobs ?? []).map((j) => {
    const u = Array.isArray(j.units) ? j.units[0] : j.units;
    const z = u ? (Array.isArray(u.hotel_zones) ? u.hotel_zones[0] : u.hotel_zones) : null;
    const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
    return { ...j, room: u?.name ?? "?", roomSort: u?.sort ?? 0, zone: z?.name ?? "", zoneSort: z?.sort ?? 999, hotel: p?.name ?? "", tz: p?.timezone ?? TZ };
  }).filter((j) => localDate(new Date(j.window_start), j.tz) === today)
    .sort((a, b) => a.zoneSort - b.zoneSort || (a.priority_rank ?? 9999) - (b.priority_rank ?? 9999) || a.roomSort - b.roomSort);
  const zones = [...new Set(rows.map((r) => r.zone))];
  const statusOf = (r: (typeof rows)[number]) => (r.status === "in_progress" && !working.has(r.id) ? "paused" : r.status);
  const fmt = (iso: string, tz: string) => localTime(new Date(iso), tz);

  return (
    <AppShell access={access}>
      <PageHeader title={t("myRooms")} description={t("roomsToday")} eyebrow={new Date(`${today}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })} />
      <SyncStatus />
      <PrefetchRooms urls={rows.map((r) => `/field/rooms/${r.id}`)} />
      {(asks ?? []).length ? (
        <Card title={t("requestsTitle")} className="mb-5" testId="my-requests">
          <ul className="space-y-2">
            {(asks ?? []).map((q) => {
              const u = Array.isArray(q.units) ? q.units[0] : q.units;
              const ty = Array.isArray(q.guest_request_types) ? q.guest_request_types[0] : q.guest_request_types;
              const tz = (Array.isArray(q.properties) ? q.properties[0] : q.properties)?.timezone ?? TZ;
              return (
                <li key={q.id} className="flex flex-wrap items-center gap-3 rounded-brand border border-line p-3" data-testid="my-request">
                  <span className="font-display text-2xl leading-none">{u?.name}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{typeName(ty, locale)}{q.priority === "urgent" ? <Badge tone="bad" className="ml-2">!</Badge> : null}</span>
                    {q.details ? <span className="block text-sm text-muted">“{q.details}”</span> : null}
                    <span className="block text-sm text-muted">{t("requestDue", { time: fmt(q.due_at, tz) })}</span>
                  </span>
                  <form action={setGuestRequestStatus}>
                    <input type="hidden" name="id" value={q.id} /><input type="hidden" name="property_id" value={q.property_id} /><input type="hidden" name="status" value="done" />
                    <Button type="submit" size="lg">{t("requestDone")}</Button>
                  </form>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
      {rows.length === 0 ? <EmptyState title={t("noRooms")} /> : null}
      <div className="space-y-5" data-testid="my-rooms">
        {zones.map((z) => (
          <section key={z}>
            <h2 className="mb-2 text-xl">{z}</h2>
            <ol className="space-y-2">
              {rows.filter((r) => r.zone === z).map((r) => {
                const st = statusOf(r);
                return (
                  <li key={r.id}>
                    {/* A plain link (full page load) so it also opens from the offline copy. */}
                    <a href={`/field/rooms/${r.id}`} className="flex items-center gap-4 rounded-brand border border-line bg-card p-4 shadow-[var(--shadow)]" data-testid={`my-room-${r.room}`}>
                      <span className="font-display text-3xl leading-none">{r.room}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{t(`type_${r.task_type}` as "type_departure")}</span>
                        <span className="block text-sm text-muted">{r.task_type === "departure" && (r.priority_rank ?? 9999) < 2000 ? t("arrival", { time: fmt(r.window_end, r.tz) }) : `${fmt(r.window_start, r.tz)}–${fmt(r.window_end, r.tz)}`}</span>
                      </span>
                      <Badge tone={st === "completed" ? "good" : st === "in_progress" ? "violet" : st === "paused" ? "warn" : "neutral"}>{t(`status_${st}` as "status_scheduled")}</Badge>
                    </a>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </AppShell>
  );
}
