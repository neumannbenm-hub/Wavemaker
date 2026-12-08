import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { localDate, localTime, zonedTimeToUtc } from "@bg/core";
import { DayClockCard } from "@/components/time-clock";
import { AppShell } from "@/components/app-shell";
import { Icon } from "@/components/shell/icons";
import { ProgressBar } from "@/components/staff-ui";
import { Badge, Card, EmptyState, LinkButton, PageHeader, StatTile, StatusBadge } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { attentionItems } from "@/lib/server/attention";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TZ = "America/New_York";
const ROOM_KINDS = ["hk_room", "inspection"];

export default async function HomePage() {
  const access = await requireAccess();
  const t = await getTranslations();
  const locale = await getLocale();
  const supabase = await createSupabaseServerClient();
  const isManager = access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role));
  const hotelStaff = !access.is_owner && access.memberships.some((m) => m.role === "hotel_staff");
  const dayStart = zonedTimeToUtc(localDate(new Date(), TZ), "00:00", TZ);
  const dayEnd = new Date(dayStart.getTime() + 36 * 3600_000);

  const [attention, { data: properties }, { data: todayJobs }, { data: unassigned }, { data: overdue }] = await Promise.all([
    attentionItems(supabase, access),
    supabase.from("properties").select("id, name, business_unit, status").order("business_unit").order("name"),
    supabase.from("jobs").select("id, title, kind, status, window_start, assignee_person_id, property_id, units(name), properties(name, timezone, business_unit)")
      .is("archived_at", null).neq("status", "cancelled").gte("window_start", dayStart.toISOString()).lt("window_start", dayEnd.toISOString()).order("window_start"),
    isManager ? supabase.from("jobs").select("id", { count: "exact" }).eq("status", "unassigned").is("archived_at", null).gte("window_start", new Date().toISOString()) : Promise.resolve({ data: [] }),
    isManager ? supabase.from("items").select("id, title, due_at").is("archived_at", null).not("status", "in", "(done,cancelled)").lt("due_at", new Date().toISOString()).limit(10) : Promise.resolve({ data: [] }),
  ]);
  const prop = (j: { properties: unknown }) => (Array.isArray(j.properties) ? j.properties[0] : j.properties) as { name: string; timezone: string; business_unit: string } | null;
  // Only jobs that start today in their property's own time zone.
  const jobsToday = (todayJobs ?? []).filter((j) => localDate(new Date(j.window_start), prop(j)?.timezone ?? TZ) === localDate(new Date(), prop(j)?.timezone ?? TZ));
  const myJobs = jobsToday.filter((j) => isManager || j.assignee_person_id === access.person_id);
  const isDone = (s: string) => s === "completed";

  // Hotel room tasks roll up into one line per hotel; everything else is listed.
  const roomJobs = myJobs.filter((j) => ROOM_KINDS.includes(j.kind));
  // Room tasks are on My rooms already, so staff only see their other jobs here.
  const otherJobs = myJobs.filter((j) => !ROOM_KINDS.includes(j.kind));
  const hotels = [...new Map(roomJobs.map((j) => [j.property_id, prop(j)?.name ?? ""])).entries()].map(([id, name]) => {
    const list = roomJobs.filter((j) => j.property_id === id);
    return { id, name, total: list.length, done: list.filter((j) => isDone(j.status)).length, working: list.filter((j) => j.status === "in_progress").length };
  });

  const fmtDue = (iso: string) => new Date(iso).toLocaleString(locale, { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: TZ });
  const today = new Date().toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric", timeZone: TZ });
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: TZ }).format(new Date())) % 24;
  const greeting = t(hour < 12 ? "home.morning" : hour < 17 ? "home.afternoon" : "home.evening", { name: access.full_name.split(" ")[0] ?? access.full_name });
  const unassignedCount = (unassigned ?? []).length;
  const overdueCount = (overdue ?? []).length;
  const doneToday = myJobs.filter((j) => isDone(j.status)).length;

  // Staff: one big card with their day and where to go next.
  const mineOpen = myJobs.filter((j) => !isDone(j.status));
  const nextJob = mineOpen.find((j) => j.status === "in_progress") ?? mineOpen[0];
  const nextWhat = nextJob ? (ROOM_KINDS.includes(nextJob.kind) ? `${t("staff.room")} ${(Array.isArray(nextJob.units) ? nextJob.units[0] : nextJob.units)?.name ?? ""}` : prop(nextJob)?.name ?? nextJob.title) : "";

  return (
    <AppShell access={access} attentionCount={attention.length}>
      <PageHeader eyebrow={today} title={greeting}
        actions={isManager ? <><LinkButton href="/schedule" variant="secondary">{t("home.openSchedule")}</LinkButton><LinkButton href="/jobs/new">{t("home.newJob")}</LinkButton></> : null} />

      {!isManager ? <DayClockCard personId={access.person_id} /> : null}
      {!isManager ? (
        <a href={hotelStaff ? "/field/rooms" : "/field"} data-testid="staff-hero"
          className="mb-6 block rounded-brand bg-[var(--sidebar)] p-5 text-[var(--sidebar-fg)] shadow-[var(--shadow)] transition active:scale-[0.99]">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] opacity-70">{hotelStaff ? t("home.roomsHero") : t("home.jobsHero")}</p>
          {myJobs.length ? (
            <>
              <p className="mt-1 font-display text-3xl leading-tight">{t("home.jobsDone", { done: doneToday, total: myJobs.length })}</p>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[#9fd3a8]" style={{ width: `${Math.round((doneToday / myJobs.length) * 100)}%` }} /></div>
              <p className="mt-3 text-sm opacity-90">
                {nextJob ? (ROOM_KINDS.includes(nextJob.kind) ? t("home.nextJob", { what: nextWhat }) : t("home.nextAt", { what: nextWhat, time: localTime(new Date(nextJob.window_start), prop(nextJob)?.timezone ?? TZ) })) : t("staff.allDone")}
              </p>
            </>
          ) : <p className="mt-1 font-display text-2xl">{t("home.nothingToday")}</p>}
          <span className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-brand bg-[var(--cream)] px-4 font-semibold text-[#3e5264]">
            {hotelStaff ? t("home.openRooms") : t("home.openDay")}<Icon name="chevron" className="size-4" />
          </span>
        </a>
      ) : (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={t("home.needsYou")} value={attention.length} tone={attention.length ? "bad" : "good"} href="/decisions" hint={attention.length ? t("home.decisionsWaiting") : t("home.allClear")} />
          <StatTile label={t("home.jobsToday")} value={<>{doneToday}<span className="text-lg text-muted"> / {myJobs.length}</span></>} href="/schedule?view=day"
            hint={<ProgressBar done={doneToday} total={myJobs.length} className="mt-1 h-1.5" label={t("home.jobsToday")} />} />
          <StatTile label={t("home.unassigned")} value={unassignedCount} tone={unassignedCount ? "warn" : "default"} href="/schedule" hint={t("home.upcoming")} />
          <StatTile label={t("home.overdue")} value={overdueCount} tone={overdueCount ? "bad" : "default"} hint={t("home.openItems")} />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          {isManager || attention.length > 0 ? (
            <Card title={<span className="flex items-center gap-2">{t("home.attention")} <Badge tone={attention.length ? "bad" : "good"}>{attention.length}</Badge></span>}
              description={t("home.attentionHint")}>
              <ul className="divide-y divide-line" data-testid="attention-list">
                {attention.map((a) => (
                  <li key={a.id}>
                    <Link href={a.href} className="-mx-2 flex flex-wrap items-center gap-3 rounded-brand px-2 py-3 hover:bg-subtle/60">
                      <span className={`size-2.5 shrink-0 rounded-full ${a.urgency === "urgent" ? "bg-danger" : a.urgency === "high" ? "bg-warn" : "bg-muted/50"}`} aria-hidden />
                      <span className="min-w-0 flex-1 font-semibold">{a.title}</span>
                      {a.dueAt ? <span className="text-xs text-muted">{t("home.dueAt", { time: fmtDue(a.dueAt) })}</span> : null}
                      <Badge tone={a.urgency === "urgent" ? "bad" : a.urgency === "high" ? "warn" : "neutral"}>{a.urgency}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
              {attention.length === 0 ? <EmptyState title={t("home.nothingWaiting")}>{t("home.nothingWaitingHint")}</EmptyState> : null}
            </Card>
          ) : null}
          {isManager || otherJobs.length ? <Card title={isManager ? t("home.todaySchedule") : t("home.myJobsToday")} action={isManager ? <Link className="link text-sm font-semibold" href="/schedule">{t("home.fullSchedule")}</Link> : null}>
            <ul className="divide-y divide-line" data-testid="today-jobs">
              {isManager ? hotels.map((h) => (
                <li key={h.id} data-testid="today-hotel">
                  <Link href={`/hotels/${h.id}/today`} className="-mx-2 flex items-center gap-4 rounded-brand px-2 py-3 hover:bg-subtle/60">
                    <span className="grid size-10 shrink-0 place-items-center rounded-brand bg-violet-soft text-violet"><Icon name="bed" className="size-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold">{h.name}</span>
                        <span className="shrink-0 text-sm text-muted">{t("home.roomTasksDone", { done: h.done, total: h.total })}</span>
                      </span>
                      <ProgressBar done={h.done} total={h.total} className="mt-1.5 h-1.5" label={`${h.name}: ${t("home.roomTasks")}`} />
                    </span>
                    <Icon name="chevron" className="size-4 shrink-0 text-muted" />
                  </Link>
                </li>
              )) : null}
              {otherJobs.map((j) => {
                const p = prop(j);
                const room = ROOM_KINDS.includes(j.kind) ? (Array.isArray(j.units) ? j.units[0] : j.units)?.name : null;
                return (
                  <li key={j.id}>
                    <Link href={!isManager && room ? `/field/rooms/${j.id}` : !isManager ? `/field/jobs/${j.id}` : `/jobs/${j.id}`}
                      className={`-mx-2 flex items-center gap-4 rounded-brand px-2 py-3 hover:bg-subtle/60 ${isDone(j.status) ? "opacity-60" : ""}`}>
                      <span className="w-20 shrink-0 whitespace-nowrap font-display text-lg">{localTime(new Date(j.window_start), p?.timezone ?? TZ)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{room ? `${t("staff.room")} ${room}` : p?.name}</span>
                        <span className="block truncate text-sm text-muted">{room ? p?.name : j.title}</span>
                      </span>
                      <StatusBadge status={j.status} />
                    </Link>
                  </li>
                );
              })}
            </ul>
            {myJobs.length === 0 ? <EmptyState title={t("home.nothingToday")} /> : null}
          </Card> : null}
          {isManager && overdueCount > 0 ? (
            <Card title={t("home.overdue")} tone="warn">
              <ul className="space-y-1 text-sm">{(overdue ?? []).map((i) => <li key={i.id}>{i.title}</li>)}</ul>
            </Card>
          ) : null}
        </div>

        <div className="space-y-5 lg:col-span-2">
          <Card title={t("home.properties")} action={<Link className="link text-sm font-semibold" href="/properties">{t("home.all")}</Link>}>
            {properties && properties.length > 0 ? (
              <ul className="divide-y divide-line" data-testid="properties">
                {properties.map((p) => (
                  <li key={p.id}>
                    <Link href={`/properties/${p.id}`} className="-mx-2 flex items-center gap-3 rounded-brand px-2 py-2.5 hover:bg-subtle/60">
                      <span className={`grid size-8 shrink-0 place-items-center rounded-brand ${p.business_unit === "hotel" ? "bg-violet-soft text-violet" : "bg-info-soft text-info"}`}>
                        <Icon name={p.business_unit === "hotel" ? "bed" : "door"} className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      {p.status === "archived" ? <Badge tone="warn">{t("home.archived")}</Badge> : <span className="text-xs text-muted">{p.business_unit === "hotel" ? t("home.hotel") : t("home.rental")}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={t("home.noProperties")} />
            )}
          </Card>
          {isManager ? (
            <Card title={t("home.yourAccess")} tone="cream">
              <ul className="space-y-2 text-sm" data-testid="memberships">
                {access.memberships.map((m, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2">
                    <Badge tone="brand">{t(`roles.${m.role}`)}</Badge>
                    <span>{m.all_properties ? t("home.allProperties") : (m.property ?? m.property_group)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
