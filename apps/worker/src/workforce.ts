/**
 * Workforce sweep (hourly, after each booking sync, and on "Recalculate now"):
 * forecast the next N days, compare with available staff hours per area,
 * store every day in coverage_days, raise a coverage-gap decision on the
 * schedule for each new gap (and withdraw it if the gap closes), and suggest
 * hiring where gaps keep repeating. Suggestions only: nothing is posted.
 */
import {
  availableMinutesOn, coverage, dayRange, forecastDemand, localDate, persistentGaps,
  type AlertJob, type KindSkills, type LaborStandard, type Logger, type SupplyPerson,
} from "@bg/core";
import { getSetting, type Sql } from "./db";

const FIELD_ROLES = ["cleaner", "maintenance", "contractor", "hotel_staff", "hk_lead"];
const DISPLAY_TZ = "America/New_York";

export async function sweepWorkforce(sql: Sql, log: Logger, alert: (a: AlertJob) => Promise<void>, now = new Date()) {
  const horizon = Number(await getSetting(sql, "workforce.horizon_days", 14));
  const settings = {
    targetUtilization: Number(await getSetting(sql, "workforce.target_utilization", 0.85)),
    gapThresholdMinutes: Number(await getSetting(sql, "workforce.gap_threshold_minutes", 60)),
  };
  const minGapDays = Number(await getSetting(sql, "workforce.hiring_min_gap_days", 3));
  const kindSkills = await getSetting<KindSkills>(sql, "workforce.kind_skills", {});
  const [cleaning] = await sql<{ skill: string | null }>(`select skill from public.work_categories where slug = 'cleaning' and archived_at is null`);
  if (cleaning?.skill) kindSkills.hk_room = cleaning.skill;
  const days = dayRange(localDate(now, DISPLAY_TZ), horizon);
  const first = days[0]!;
  const last = days[days.length - 1]!;

  const properties = await sql<{ id: string; name: string; group_id: string | null; timezone: string; business_unit: string }>(
    `select id, name, group_id, timezone, business_unit from public.properties where status = 'active' and archived_at is null and group_id is not null`);
  const groupOf = Object.fromEntries(properties.map((p) => [p.id, p.group_id!]));
  const tzOf = Object.fromEntries(properties.map((p) => [p.id, p.timezone]));
  const groups = [...new Set(properties.map((p) => p.group_id!))];
  const hotelIds = properties.filter((p) => p.business_unit === "hotel").map((p) => p.id);

  const jobs = await sql<{ property_id: string; start: string; estimated_minutes: number; kind: string; required_skills: string[]; status: string; skill: string | null }>(
    `select j.property_id, coalesce(j.scheduled_start, j.window_start) as start, j.estimated_minutes, j.kind, j.required_skills, j.status, c.skill
     from public.jobs j left join public.work_categories c on c.id = j.category_id where j.archived_at is null and j.property_id = any($1::uuid[])
       and coalesce(j.scheduled_start, j.window_start) >= $2::date - 1 and coalesce(j.scheduled_start, j.window_start) < $3::date + 2`,
    [properties.map((p) => p.id), first, last]);
  const stays = await sql<{ property_id: string; room_type: string | null; check_in: string; check_out: string; status: string }>(
    `select r.property_id, u.room_type, r.check_in::text, r.check_out::text, r.status from public.reservations r
     left join public.units u on u.id = r.unit_id
     where r.archived_at is null and r.property_id = any($1::uuid[]) and r.check_out >= $2::date and r.check_in <= $3::date`,
    [hotelIds, first, last]);
  const standards = await sql<{ property_id: string | null; job_kind: string; room_type: string | null; clean_type: "departure" | "stayover" | null; minutes: number }>(
    `select property_id, job_kind, room_type, clean_type, minutes from public.labor_standards where archived_at is null`);

  const demand = forecastDemand({
    days,
    jobs: jobs.map((j) => ({
      propertyId: j.property_id, day: localDate(new Date(j.start), tzOf[j.property_id] ?? DISPLAY_TZ),
      minutes: j.estimated_minutes, kind: j.kind, requiredSkills: j.required_skills ?? [], status: j.status, skill: j.skill,
    })),
    stays: stays.map((s) => ({ propertyId: s.property_id, roomType: s.room_type, checkIn: s.check_in, checkOut: s.check_out, status: s.status })),
    standards: standards.map((s): LaborStandard => ({ propertyId: s.property_id, jobKind: s.job_kind, roomType: s.room_type, cleanType: s.clean_type, minutes: s.minutes })),
    kindSkills,
  });

  // Field staff, the areas they can work in, and their available minutes per day.
  const people = await sql<{ id: string; skills: string[]; timezone: string | null }>(
    `select p.id, p.skills, up.timezone from public.people p left join public.user_preferences up on up.person_id = p.id
     where p.active and p.archived_at is null and p.kind = 'human'
       and exists (select 1 from public.memberships m where m.person_id = p.id and m.archived_at is null and m.role = any($1::public.app_role[]))`,
    [FIELD_ROLES]);
  const memberships = await sql<{ person_id: string; all_properties: boolean; property_id: string | null; property_group_id: string | null }>(
    `select person_id, all_properties, property_id, property_group_id from public.memberships
     where archived_at is null and role = any($1::public.app_role[])`, [FIELD_ROLES]);
  const rules = await sql<{ person_id: string; weekday: number; start_time: string; end_time: string; effective_from: string | null; effective_to: string | null }>(
    `select person_id, weekday, start_time::text, end_time::text, effective_from::text, effective_to::text from public.availability_rules where archived_at is null`);
  const timeOff = await sql<{ person_id: string; starts_at: string; ends_at: string }>(
    `select person_id, starts_at, ends_at from public.time_off where archived_at is null and status = 'approved'
       and ends_at >= $1::date - 1 and starts_at < $2::date + 2`, [first, last]);

  const supply: SupplyPerson[] = people.map((p) => {
    const g = new Set<string>();
    for (const m of memberships.filter((x) => x.person_id === p.id)) {
      if (m.all_properties) groups.forEach((x) => g.add(x));
      else if (m.property_group_id) g.add(m.property_group_id);
      else if (m.property_id && groupOf[m.property_id]) g.add(groupOf[m.property_id]!);
    }
    const tz = p.timezone ?? DISPLAY_TZ;
    const myRules = rules.filter((r) => r.person_id === p.id).map((r) => ({ weekday: r.weekday, start: r.start_time, end: r.end_time, effectiveFrom: r.effective_from, effectiveTo: r.effective_to }));
    const myOff = timeOff.filter((t) => t.person_id === p.id).map((t) => ({ start: new Date(t.starts_at), end: new Date(t.ends_at) }));
    return { id: p.id, skills: p.skills ?? [], groups: [...g], minutesByDay: Object.fromEntries(days.map((d) => [d, availableMinutesOn(d, tz, myRules, myOff)])) };
  }).filter((p) => p.groups.length > 0);

  const rows = coverage({ days, groups, demand, groupOf, people: supply, settings });

  const groupNames = Object.fromEntries((await sql<{ id: string; name: string }>(`select id, name from public.property_groups`)).map((g) => [g.id, g.name]));
  const propName = Object.fromEntries(properties.map((p) => [p.id, p.name]));
  // 1) Store every day.
  const stored: { id: string; decisionId: string | null; row: (typeof rows)[number]; byProperty: { property_id: string; name: string | undefined; minutes: number }[] }[] = [];
  for (const r of rows) {
    const byProperty = demand.filter((d) => d.day === r.day && groupOf[d.propertyId] === r.groupId)
      .map((d) => ({ property_id: d.propertyId, name: propName[d.propertyId], minutes: d.minutes, jobs: d.jobs, departures: d.departures, stayovers: d.stayovers }))
      .sort((a, b) => b.minutes - a.minutes);
    const [row] = await sql<{ id: string; decision_id: string | null }>(
      `insert into public.coverage_days (property_group_id, day, demand_minutes, available_minutes, capacity_minutes, gap_minutes, is_gap, skills, by_property, computed_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, now())
       on conflict (property_group_id, day) do update set demand_minutes = excluded.demand_minutes, available_minutes = excluded.available_minutes,
         capacity_minutes = excluded.capacity_minutes, gap_minutes = excluded.gap_minutes, is_gap = excluded.is_gap,
         skills = excluded.skills, by_property = excluded.by_property, computed_at = now()
       returning id, decision_id`,
      [r.groupId, r.day, r.demandMinutes, r.availableMinutes, r.capacityMinutes, r.gapMinutes, r.isGap, JSON.stringify(r.skills), JSON.stringify(byProperty)]);
    if (row) stored.push({ id: row.id, decisionId: row.decision_id, row: r, byProperty });
  }

  // 2) One decision per area per week (Monday–Sunday), shown on each short day of that week.
  let raised = 0;
  let withdrawn = 0;
  const weeks = new Map<string, typeof stored>();
  for (const s of stored) {
    const k = `${s.row.groupId}|${weekStart(s.row.day)}`;
    weeks.set(k, [...(weeks.get(k) ?? []), s]);
  }
  for (const [key, list] of weeks) {
    const [groupId, week] = key.split("|") as [string, string];
    const dedupe = `coverage_gap:${groupId}:${week}`;
    const gaps = list.filter((s) => s.row.isGap);
    const [existing] = await sql<{ id: string }>(`select id from public.decisions where dedupe_key = $1 and status = 'open'`, [dedupe]);
    if (gaps.length === 0) {
      if (existing) {
        await sql(`select public.cancel_decision($1, 'The gap closed: enough staff hours are now available.')`, [existing.id]);
        withdrawn++;
      }
      continue;
    }
    let decisionId = existing?.id ?? null;
    if (!decisionId) {
      const area = groupNames[groupId] ?? "this area";
      const short = gaps.reduce((a, g) => a + g.row.gapMinutes, 0);
      const lines = gaps.map((g) => `${label(g.row.day)}: needs ${h(g.row.demandMinutes)}, ${h(g.row.capacityMinutes)} schedulable, short ${h(g.row.gapMinutes)}`).join("\n");
      const busiest = [...gaps].sort((a, b) => b.row.gapMinutes - a.row.gapMinutes)[0]!;
      const linked = [...new Map(gaps.flatMap((g) => g.byProperty).map((p) => [p.property_id, p])).values()].slice(0, 4)
        .map((p) => ({ type: "property", id: p.property_id, label: p.name }));
      const [d] = await sql<{ id: string }>(
        `select public.request_decision($1, $2, $3, $4, $5::jsonb, 'coverage_day', $6, $7, $8, $9::timestamptz, $10::jsonb, $11) as id`,
        ["coverage_gap",
         `Short-staffed: ${area}, ${gaps.length} ${gaps.length === 1 ? "day" : "days"} (${label(week)} – ${label(plusDays(week, 6))})`,
         `${lines}\nShort by ${h(short)} in total.`,
         "Ask someone to pick up extra hours, move flexible jobs to a lighter day, approve overtime, or flag a hiring need.",
         JSON.stringify([
           { id: "cover", label: "I'll arrange cover", type: "approve" },
           { id: "overtime", label: "Approve overtime" },
           { id: "hiring", label: "Flag a hiring need" },
           { id: "ignore", label: "Not a real gap", type: "reject" },
         ]),
         gaps[0]!.id, busiest.byProperty[0]?.property_id ?? null,
         short >= 480 ? "high" : "normal",
         dueFor(gaps[0]!.row.day, now).toISOString(),
         JSON.stringify(linked), dedupe]);
      decisionId = d?.id ?? null;
      if (decisionId) {
        raised++;
        const [dec] = await sql<{ assigned_person: string | null }>(`select assigned_person from public.decisions where id = $1`, [decisionId]);
        if (dec?.assigned_person) {
          await alert({ personId: dec.assigned_person, alertType: "decision_new", title: `Decision needed: ${groupNames[groupId] ?? "an area"} is short-staffed`,
            linkPath: `/workforce/gap/${gaps[0]!.id}#decision-${decisionId}`, decisionId });
        }
      }
    }
    if (decisionId) {
      await sql(`update public.coverage_days set decision_id = $2 where id = any($1::uuid[])`, [gaps.map((g) => g.id), decisionId]);
    }
  }

  // Hiring-need suggestions where gaps keep repeating (suggestions only).
  let suggested = 0;
  for (const g of persistentGaps(rows, minGapDays)) {
    await sql(
      `insert into public.hiring_needs (property_group_id, skill, gap_days, short_minutes, window_start, window_end, reason, source)
       values ($1, $2, $3, $4, $5, $6, $7, 'coverage')
       on conflict (property_group_id, skill) where status = 'suggested' and archived_at is null
       do update set gap_days = excluded.gap_days, short_minutes = excluded.short_minutes, window_start = excluded.window_start,
         window_end = excluded.window_end, reason = excluded.reason`,
      [g.groupId, g.skill, g.gapDays, g.shortMinutes, g.days[0], g.days[g.days.length - 1],
       `Short on ${g.gapDays} of the next ${horizon} days (${h(g.shortMinutes)} in total), mostly ${g.skill}.`]);
    suggested++;
  }

  log.info({ days: days.length, groups: groups.length, gaps: rows.filter((r) => r.isGap).length, raised, withdrawn, suggested }, "workforce sweep finished");
  return { days: days.length, gaps: rows.filter((r) => r.isGap).length, raised, withdrawn, suggested };
}

/** Answer by the day before (noon UTC), within 48 hours, but never sooner than 4 hours from now. */
function dueFor(day: string, now: Date) {
  const dayBefore = new Date(`${day}T12:00:00Z`).getTime() - 24 * 3600_000;
  return new Date(Math.max(now.getTime() + 4 * 3600_000, Math.min(dayBefore, now.getTime() + 48 * 3600_000)));
}

/** Monday of the week containing this day. */
function weekStart(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function plusDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function label(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

function h(minutes: number) {
  const hrs = Math.round((minutes / 60) * 10) / 10;
  return `${hrs} h`;
}
