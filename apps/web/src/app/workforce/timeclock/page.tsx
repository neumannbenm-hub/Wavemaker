import { chargeFor, daySummaries, localDate, localTime, minutesBetween, type ClockEntry, type ClockShift } from "@bg/core";
import { ActionForm } from "@/components/action-form";
import { CategoryBadge } from "@/components/category-badge";
import { fmtDuration } from "@/components/staff-ui";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, StatTile } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { loadCategories } from "@/lib/server/categories";
import { CLOCK_TZ, loadTimeClock } from "@/lib/server/timeclock";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { archiveBillRate, fixClockTime, saveBillRate, saveRounding } from "../actions";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const hhmm = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const isDay = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function FixForm({ kind, id, startedAt, endedAt, tz }: { kind: "shift" | "entry"; id: string; startedAt: Date; endedAt: Date | null; tz: string }) {
  return (
    <details className="panel mt-1">
      <summary>Fix this time</summary>
      <ActionForm action={fixClockTime} submitLabel="Save correction" testId={`fix-${kind}`}>
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="tz" value={tz} />
        <input type="hidden" name="ended_day" value="" />
        <div className="grid grid-cols-3 gap-2">
          <Field label="Day"><Input name="day" type="date" defaultValue={localDate(startedAt, tz)} required /></Field>
          <Field label="Start"><Input name="started" type="time" defaultValue={hhmm(startedAt, tz)} required /></Field>
          <Field label="End" hint="Blank = still going"><Input name="ended" type="time" defaultValue={endedAt ? hhmm(endedAt, tz) : ""} /></Field>
        </div>
        <Field label="Why"><Input name="reason" required minLength={3} maxLength={300} placeholder="e.g. Forgot to clock out" /></Field>
      </ActionForm>
    </details>
  );
}

export default async function TimeClockPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const access = await requireManager();
  const sp = await searchParams;
  const today = localDate(new Date(), CLOCK_TZ);
  const from = isDay(sp.from) ?? today;
  const to = isDay(sp.to) && sp.to! >= from ? sp.to! : from;
  const supabase = await createSupabaseServerClient();
  const now = new Date();
  const [data, categories, { data: properties }, { data: rateRows }] = await Promise.all([
    loadTimeClock(supabase, from, to),
    loadCategories(supabase),
    access.is_owner ? supabase.from("properties").select("id, name").eq("status", "active").order("name") : Promise.resolve({ data: [] }),
    access.is_owner ? supabase.from("bill_rates").select("id, category_id, property_id, hourly_rate").is("archived_at", null) : Promise.resolve({ data: [] }),
  ]);
  const { shifts, entries, rates, roundUpMinutes } = data;
  const summaries = daySummaries(shifts, entries, CLOCK_TZ, now);
  const charge = (list: ClockEntry[]) => list.reduce((n, e) => n + chargeFor(e, rates, roundUpMinutes, now).charge, 0);
  const total = {
    clocked: summaries.reduce((n, s) => n + s.clockedMinutes, 0),
    projects: summaries.reduce((n, s) => n + s.projectMinutes, 0),
    between: summaries.reduce((n, s) => n + s.betweenMinutes, 0),
    charge: charge(entries),
  };
  const catById = new Map(categories.map((c) => [c.id, c]));
  const propName = new Map((properties ?? []).map((p) => [p.id, p.name]));
  const clockOn = categories.filter((c) => c.project_clock);
  const dayOf = (s: ClockShift) => localDate(s.startedAt, CLOCK_TZ);

  return (
    <>
      <PageHeader title="Time clock" eyebrow="Workforce"
        description="The day clock is paid time. Project time inside it is charged to each property; the rest is time between jobs (driving, pickups), which is company time." />

      <div className="mb-5 flex flex-wrap items-end gap-3">
        <form className="flex flex-wrap items-end gap-2" data-testid="timeclock-range">
          <Field label="From"><Input name="from" type="date" defaultValue={from} /></Field>
          <Field label="To"><Input name="to" type="date" defaultValue={to} /></Field>
          <Button type="submit" variant="secondary">Show</Button>
        </form>
        <form method="post" action="/workforce/timeclock/export" data-testid="timeclock-export">
          <input type="hidden" name="from" value={from} />
          <input type="hidden" name="to" value={to} />
          <Button type="submit">Download CSV</Button>
        </form>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="timeclock-totals">
        <StatTile label="Clocked (paid)" value={fmtDuration(total.clocked)} />
        <StatTile label="On projects" value={fmtDuration(total.projects)} />
        <StatTile label="Between jobs" value={fmtDuration(total.between)} hint="company time" />
        <StatTile label="To charge" value={money(total.charge)} tone="good" />
      </div>

      <Card title="By person and day" padded={false} className="mb-5">
        {summaries.length ? (
          <ul className="divide-y divide-line border-t border-line" data-testid="timeclock-days">
            {summaries.map((s) => {
              const myShifts = shifts.filter((x) => x.personId === s.personId && dayOf(x) === s.day);
              const myEntries = entries.filter((e) => e.personId === s.personId && localDate(e.startedAt, e.timezone) === s.day);
              return (
                <li key={`${s.personId}|${s.day}`} className="px-5 py-4" data-testid="timeclock-day">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{s.personName} <span className="font-normal text-muted">· {new Date(`${s.day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}</span></p>
                    <div className="flex flex-wrap gap-2 text-sm">
                      {s.stillClockedIn ? <Badge tone="warn">still clocked in</Badge> : null}
                      {s.outsideMinutes ? <Badge tone="bad">{fmtDuration(s.outsideMinutes)} outside the day clock</Badge> : null}
                      <Badge>clocked {fmtDuration(s.clockedMinutes)}</Badge>
                      <Badge tone="info">projects {fmtDuration(s.projectMinutes)}</Badge>
                      <Badge>between jobs {fmtDuration(s.betweenMinutes)}</Badge>
                      <Badge tone="good">{money(charge(myEntries))}</Badge>
                    </div>
                  </div>
                  <ul className="mt-3 space-y-2 text-sm">
                    {myShifts.map((x) => (
                      <li key={x.id} className="rounded-brand bg-subtle p-3" data-testid="timeclock-shift">
                        <span className="font-semibold">Day clock</span> {localTime(x.startedAt, CLOCK_TZ)} – {x.endedAt ? localTime(x.endedAt, CLOCK_TZ) : "now"}
                        <span className="text-muted"> · {fmtDuration(minutesBetween(x.startedAt, x.endedAt ?? now))}</span>
                        {x.source === "auto" ? <span className="text-muted"> · clocked in automatically</span> : null}
                        {x.source === "manager" ? <span className="text-muted"> · corrected: {x.note}</span> : null}
                        <FixForm kind="shift" id={x.id} startedAt={x.startedAt} endedAt={x.endedAt} tz={CLOCK_TZ} />
                      </li>
                    ))}
                    {myEntries.map((e) => {
                      const c = chargeFor(e, rates, roundUpMinutes, now);
                      return (
                        <li key={e.id} className="rounded-brand border border-line p-3" data-testid="timeclock-entry">
                          <span className="font-semibold">{e.propertyName}</span> · {e.workType === "work_order" ? "Work order" : "Job"}: {e.workTitle}{" "}
                          <span className="text-muted">{localTime(e.startedAt, e.timezone)} – {e.endedAt ? localTime(e.endedAt, e.timezone) : "running"} · {fmtDuration(c.minutes)}</span>
                          <span className="ml-2">{!e.billable ? <Badge>not billable</Badge> : c.rate === null ? <Badge tone="warn">no charge rate</Badge> : <Badge tone="good">{money(c.charge)}</Badge>}</span>
                          {e.source === "manager" ? <span className="text-muted"> · corrected: {e.note}</span> : null}
                          <FixForm kind="entry" id={e.id} startedAt={e.startedAt} endedAt={e.endedAt} tz={e.timezone} />
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
        ) : <div className="p-5"><EmptyState title="No clocked time">Nobody clocked in on these days.</EmptyState></div>}
      </Card>

      {access.is_owner ? (
        <div className="grid gap-5 lg:grid-cols-5">
          <Card title="Charge rates" description="Per hour, per type of work. A property can have its own rate; otherwise the rate for every property is used." className="lg:col-span-3" padded={false}>
            {rateRows?.length ? (
              <table className="data border-t border-line" data-testid="bill-rates">
                <thead><tr><th>Type of work</th><th>Property</th><th className="text-right">Per hour</th><th /></tr></thead>
                <tbody>
                  {rateRows.map((r) => (
                    <tr key={r.id}>
                      <td>{catById.get(r.category_id) ? <CategoryBadge name={catById.get(r.category_id)!.name} color={catById.get(r.category_id)!.color} /> : "—"}</td>
                      <td>{r.property_id ? propName.get(r.property_id) ?? "—" : <span className="text-muted">Every property</span>}</td>
                      <td className="text-right font-semibold">{money(Number(r.hourly_rate))}</td>
                      <td className="text-right"><form action={archiveBillRate}><input type="hidden" name="id" value={r.id} /><Button variant="ghost" size="sm" type="submit">Retire</Button></form></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="p-5"><EmptyState title="No charge rates yet">Add one for each type of work you charge for.</EmptyState></div>}
            <p className="px-5 py-3 text-xs text-muted">
              Project clock is on for: {clockOn.length ? clockOn.map((c) => c.name).join(", ") : "nothing yet"}. Turn it on or off for a type of work in Settings → Categories.
            </p>
          </Card>
          <div className="space-y-5 lg:col-span-2">
            <Card title="Add or change a rate" tone="cream">
              <ActionForm action={saveBillRate} submitLabel="Save rate" testId="bill-rate-form">
                <Field label="Type of work"><Select name="category_id" defaultValue={clockOn[0]?.id ?? ""} className="w-full" required>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
                <Field label="Property"><Select name="property_id" defaultValue="" className="w-full"><option value="">Every property</option>{(properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
                <Field label="Per hour ($)"><Input name="hourly_rate" type="number" min={0} max={10000} step="0.01" required /></Field>
              </ActionForm>
            </Card>
            <Card title="Rounding">
              <ActionForm action={saveRounding} submitLabel="Save" testId="rounding-form">
                <Field label="Round each block of project time up to (minutes)" hint="1 = exact minutes; 15 = quarter hours. Only affects charges, not pay.">
                  <Input name="round_up_minutes" type="number" min={1} max={60} defaultValue={roundUpMinutes} required />
                </Field>
              </ActionForm>
            </Card>
          </div>
        </div>
      ) : null}
    </>
  );
}
