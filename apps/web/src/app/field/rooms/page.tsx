import { getLocale, getTranslations } from "next-intl/server";
import { localDate, localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, EmptyState, PageHeader } from "@/components/ui";
import { Icon } from "@/components/shell/icons";
import { ProgressBar, RoomNumber, StatePill, TASK_ICON, fmtDuration, type WorkState } from "@/components/staff-ui";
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
    .select("id, title, task_type, status, priority_rank, estimated_minutes, window_start, window_end, units(name, sort, room_type, hotel_zones(name, sort)), properties(name, timezone)")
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
  const stateOf = (r: (typeof rows)[number]): WorkState =>
    r.status === "completed" ? "done" : r.status === "in_progress" ? (working.has(r.id) ? "working" : "paused") : "todo";
  const statusKey = (st: WorkState) => (st === "done" ? "completed" : st === "working" ? "in_progress" : st === "todo" ? "scheduled" : st);
  const fmt = (iso: string, tz: string) => localTime(new Date(iso), tz);
  const doneCount = rows.filter((r) => r.status === "completed").length;
  const minutesLeft = rows.filter((r) => r.status !== "completed").reduce((n, r) => n + (r.estimated_minutes ?? 0), 0);
  // The room to go to next: the one being worked on, else the first one still to do.
  const next = rows.find((r) => stateOf(r) === "working") ?? rows.find((r) => stateOf(r) === "paused") ?? rows.find((r) => stateOf(r) === "todo");

  return (
    <AppShell access={access}>
      <PageHeader title={t("myRooms")} eyebrow={new Date(`${today}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })} />
      <PrefetchRooms urls={rows.map((r) => `/field/rooms/${r.id}`)} />
      {rows.length ? (
        <section className="mb-5 rounded-brand border border-line bg-card p-4 shadow-[var(--shadow)]" data-testid="rooms-summary">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-display text-2xl leading-tight">{t("roomsDone", { done: doneCount, total: rows.length })}</p>
            <p className="text-sm font-semibold text-muted">{Math.round((doneCount / rows.length) * 100)}%</p>
          </div>
          <ProgressBar done={doneCount} total={rows.length} className="mt-3" label={t("roomsDone", { done: doneCount, total: rows.length })} />
          <p className="mt-2 text-sm text-muted">
            {doneCount === rows.length ? t("allDone") : minutesLeft ? t("workLeft", { time: fmtDuration(minutesLeft) }) : null}
          </p>
          <div className="mt-3 space-y-1 border-t border-line pt-3"><SyncStatus className="" /><p className="text-xs text-muted">{t("offlineHint")}</p></div>
        </section>
      ) : <SyncStatus />}
      {(asks ?? []).length ? (
        <section className="mb-5 rounded-brand border border-warn/40 bg-warn-soft/60 p-4" data-testid="my-requests">
          <h2 className="mb-3 flex items-center gap-2 font-body text-base font-semibold text-warn"><Icon name="alert" className="size-5" />{t("requestsTitle")}</h2>
          <ul className="space-y-2">
            {(asks ?? []).map((q) => {
              const u = Array.isArray(q.units) ? q.units[0] : q.units;
              const ty = Array.isArray(q.guest_request_types) ? q.guest_request_types[0] : q.guest_request_types;
              const tz = (Array.isArray(q.properties) ? q.properties[0] : q.properties)?.timezone ?? TZ;
              return (
                <li key={q.id} className="flex flex-wrap items-center gap-3 rounded-brand bg-card p-3 shadow-[var(--shadow)]" data-testid="my-request">
                  <RoomNumber name={u?.name ?? "?"} state="paused" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{typeName(ty, locale)}{q.priority === "urgent" ? <Badge tone="bad" className="ml-2">!</Badge> : null}</span>
                    {q.details ? <span className="block text-sm text-muted">“{q.details}”</span> : null}
                    <span className="flex items-center gap-1 text-sm text-muted"><Icon name="clock" className="size-4" />{t("requestDue", { time: fmt(q.due_at, tz) })}</span>
                  </span>
                  <form action={setGuestRequestStatus} className="w-full sm:w-auto">
                    <input type="hidden" name="id" value={q.id} /><input type="hidden" name="property_id" value={q.property_id} /><input type="hidden" name="status" value="done" />
                    <Button type="submit" size="lg" className="w-full sm:w-auto">{t("requestDone")}</Button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {rows.length === 0 ? <EmptyState title={t("noRooms")} /> : null}
      <div className="space-y-6" data-testid="my-rooms">
        {zones.map((z) => {
          const inZone = rows.filter((r) => r.zone === z);
          return (
            <section key={z}>
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2 className="text-xl">{z}</h2>
                <span className="text-sm text-muted">{t("floorDone", { done: inZone.filter((r) => r.status === "completed").length, total: inZone.length })}</span>
              </div>
              <ol className="space-y-2">
                {inZone.map((r) => {
                  const st = stateOf(r);
                  const isNext = next?.id === r.id;
                  const rush = r.task_type === "departure" && (r.priority_rank ?? 9999) < 2000;
                  return (
                    <li key={r.id}>
                      {/* A plain link (full page load) so it also opens from the offline copy. */}
                      <a href={`/field/rooms/${r.id}`} data-testid={`my-room-${r.room}`}
                        className={`flex items-center gap-4 rounded-brand border bg-card p-3 shadow-[var(--shadow)] transition active:scale-[0.99] ${isNext ? "border-accent ring-2 ring-accent/25" : "border-line"} ${st === "done" ? "opacity-70" : ""}`}>
                        <RoomNumber name={r.room} state={st} />
                        <span className="min-w-0 flex-1">
                          {isNext ? <span className="mb-0.5 block text-xs font-semibold uppercase tracking-[0.14em] text-accent">{t("nextUp")}</span> : null}
                          <span className="flex items-center gap-1.5 font-semibold"><Icon name={TASK_ICON[r.task_type ?? ""] ?? "sparkle"} className="size-4 shrink-0 text-muted" />{t(`type_${r.task_type}` as "type_departure")}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                            {rush ? <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-warn-soft px-2 py-0.5 font-semibold text-warn"><Icon name="alert" className="size-3.5" />{t("arrival", { time: fmt(r.window_end, r.tz) })}</span>
                              : <span className="inline-flex items-center gap-1"><Icon name="clock" className="size-3.5" />{fmt(r.window_start, r.tz)}–{fmt(r.window_end, r.tz)}</span>}
                            {r.estimated_minutes ? <span>{t("minutesShort", { minutes: r.estimated_minutes })}</span> : null}
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-2">
                          <StatePill state={st}>{t(`status_${statusKey(st)}` as "status_scheduled")}</StatePill>
                          <Icon name="chevron" className="size-5 text-muted" />
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </AppShell>
  );
}
