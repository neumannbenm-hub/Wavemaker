import { notFound } from "next/navigation";
import { availableMinutesOn, localDate, localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DecisionCard } from "@/components/decision-card";
import { LiveRefresh } from "@/components/live-refresh";
import { Card, EmptyState, LinkButton, PageHeader, Select } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { decisionsFor } from "@/lib/server/decision-views";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { assignFloor } from "../../actions";
import { AssignBoard, type Attendant, type HkTask } from "./board";

export default async function AssignPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: hotel } = await supabase.from("properties").select("id, name, timezone, group_id, business_unit").eq("id", id).maybeSingle();
  if (!hotel || hotel.business_unit !== "hotel") notFound();
  const today = localDate(new Date(), hotel.timezone);
  const [{ data: jobs }, { data: people }, { data: hs }, { data: standards }, decisions] = await Promise.all([
    supabase.from("jobs").select("id, title, task_type, estimated_minutes, priority_rank, status, assignee_person_id, window_start, window_end, units(name, room_type, hotel_zones(name))")
      .eq("property_id", id).in("kind", ["hk_room", "inspection"]).not("task_type", "is", null).not("status", "in", "(cancelled,completed)").is("archived_at", null)
      .gte("window_start", `${today}T00:00:00Z`).lt("window_start", new Date(Date.parse(`${today}T00:00:00Z`) + 36 * 3600_000).toISOString()),
    supabase.from("people").select("id, full_name, memberships(role, property_id, property_group_id, all_properties), availability_rules(weekday, start_time, end_time, effective_from, effective_to, archived_at), time_off(starts_at, ends_at, status, archived_at)")
      .eq("active", true).is("archived_at", null).order("full_name"),
    supabase.from("hotel_settings").select("measure").eq("property_id", id).maybeSingle(),
    supabase.from("labor_standards").select("room_type, clean_type, credits").eq("property_id", id).eq("job_kind", "hk_room").is("archived_at", null),
    decisionsFor(supabase, access, "hotel_assign", id),
  ]);
  const todays = (jobs ?? []).filter((j) => localDate(new Date(j.window_start), hotel.timezone) === today);
  const credit = (roomType: string | null, type: string | null) =>
    (standards ?? []).find((s) => s.room_type === roomType && s.clean_type === (type === "stayover" ? "stayover" : "departure"))?.credits ?? null;
  const tasks: HkTask[] = todays.map((j) => {
    const u = Array.isArray(j.units) ? j.units[0] : j.units;
    const z = u ? (Array.isArray(u.hotel_zones) ? u.hotel_zones[0] : u.hotel_zones) : null;
    return {
      id: j.id, title: j.title, room: u?.name ?? "?", zone: z?.name ?? "No floor", type: j.task_type ?? "", minutes: j.estimated_minutes,
      credits: j.task_type === "inspection" ? 0 : credit(u?.room_type ?? null, j.task_type), rank: j.priority_rank ?? 9999, status: j.status, assigneeId: j.assignee_person_id,
      time: `${localTime(new Date(j.window_start), hotel.timezone)}–${localTime(new Date(j.window_end), hotel.timezone)}`,
    };
  });
  const attendants: Attendant[] = (people ?? []).filter((p) => (p.memberships ?? []).some((m: { role: string; property_id: string | null; property_group_id: string | null; all_properties: boolean }) =>
    m.role === "hotel_staff" && (m.all_properties || m.property_id === id || (hotel.group_id && m.property_group_id === hotel.group_id))))
    .map((p) => ({
      id: p.id, name: p.full_name,
      available: availableMinutesOn(today, hotel.timezone,
        (p.availability_rules ?? []).filter((r: { archived_at: string | null }) => !r.archived_at).map((r: { weekday: number; start_time: string; end_time: string; effective_from: string | null; effective_to: string | null }) => ({ weekday: r.weekday, start: r.start_time, end: r.end_time, effectiveFrom: r.effective_from, effectiveTo: r.effective_to })),
        (p.time_off ?? []).filter((t: { status: string; archived_at: string | null }) => t.status === "approved" && !t.archived_at).map((t: { starts_at: string; ends_at: string }) => ({ start: new Date(t.starts_at), end: new Date(t.ends_at) }))),
    }));
  const zones = [...new Set(tasks.filter((t) => !t.assigneeId).map((t) => t.zone))];
  const open = decisions.filter((d) => d.status === "open");

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={hotel.name} title="Assign rooms"
        description="Today's room tasks, created from the bookings. Drag rooms onto attendants; the most urgent are on top."
        actions={<><LiveRefresh table="jobs" propertyId={id} /><LinkButton href={`/hotels/${id}/settings`} variant="secondary" size="sm">Settings & rules</LinkButton></>} />
      {open.length ? <div className="mb-5 space-y-3">{open.map((d) => <DecisionCard key={d.id} d={d} />)}</div> : null}
      {zones.length && attendants.length ? (
        <Card title="Give a floor to…" className="mb-4">
          <div className="flex flex-wrap gap-4">
            {zones.map((z) => (
              <ActionForm key={z} action={assignFloor} submitLabel={`Assign ${z}`} variant="secondary" testId={`floor-${z}`} className="flex items-end gap-2 !space-y-0">
                <input type="hidden" name="property_id" value={id} /><input type="hidden" name="zone_id" value={id} />
                {tasks.filter((t) => !t.assigneeId && t.zone === z).map((t) => <input key={t.id} type="hidden" name="job_ids" value={t.id} />)}
                <Select name="person_id" defaultValue={attendants[0]!.id} aria-label={`Attendant for ${z}`} className="!min-h-9 text-sm">
                  {attendants.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </ActionForm>
            ))}
          </div>
        </Card>
      ) : null}
      {tasks.length === 0 ? <EmptyState title="No room tasks today">They&apos;re created from the bookings when automatic tasks are on (Settings &amp; rules).</EmptyState>
        : <AssignBoard propertyId={id} tasks={tasks} attendants={attendants} measure={(hs?.measure as "minutes" | "credits") ?? "minutes"} />}
    </AppShell>
  );
}
