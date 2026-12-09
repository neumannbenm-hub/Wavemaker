import Link from "next/link";
import { notFound } from "next/navigation";
import { findStandard, readiness, type LaborStandard } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, Field, Input, Notice, PageHeader } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { setGoLiveDate, setRolloutStep } from "../../requests-actions";

// Where to fix each automatic step.
const FIX: Record<string, string> = {
  rooms: "setup", standards: "settings", checklists: "checklists", staff: "/people", supervisors: "/people",
  supplies: "supplies", equipment: "/maintenance/equipment", booking_system: "/settings/integrations", writes_off: "/settings/integrations", no_sample: "setup",
};

export default async function RolloutPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: hotel } = await supabase.from("properties").select("id, name, business_unit, group_id, pms_system").eq("id", id).maybeSingle();
  if (!hotel || hotel.business_unit !== "hotel") notFound();
  const [{ data: units }, { data: stds }, { count: checklists }, { data: members }, { count: supplies }, { count: assets }, { data: conn }, { data: steps }, { data: hs }] = await Promise.all([
    supabase.from("units").select("room_type, zone_id, is_sample").eq("property_id", id).is("archived_at", null),
    supabase.from("labor_standards").select("property_id, job_kind, room_type, clean_type, minutes").is("archived_at", null).or(`property_id.eq.${id},property_id.is.null`),
    supabase.from("checklist_templates").select("id", { count: "exact", head: true }).eq("property_id", id).is("archived_at", null),
    supabase.from("memberships").select("role, people(user_id, active)").or(`property_id.eq.${id},property_group_id.eq.${hotel.group_id}`).in("role", ["hotel_staff", "gm", "hk_lead"]).is("archived_at", null),
    supabase.from("supply_items").select("id", { count: "exact", head: true }).eq("property_id", id).is("archived_at", null).or("per_departure.gt.0,per_stayover.gt.0"),
    supabase.from("assets").select("id", { count: "exact", head: true }).eq("property_id", id).is("archived_at", null),
    access.is_owner && hotel.pms_system ? supabase.from("integration_connections").select("mode, writes_enabled").eq("system", hotel.pms_system).is("archived_at", null).limit(1) : Promise.resolve({ data: null }),
    supabase.from("rollout_steps").select("step_key, done_at, done_by, people:done_by(full_name)").eq("property_id", id).is("archived_at", null),
    supabase.from("hotel_settings").select("go_live_on").eq("property_id", id).maybeSingle(),
  ]);
  const rooms = units ?? [];
  const types = [...new Set(rooms.map((u) => u.room_type).filter(Boolean) as string[])].sort();
  const standards: LaborStandard[] = (stds ?? []).map((s) => ({ propertyId: s.property_id, jobKind: s.job_kind, roomType: s.room_type, cleanType: s.clean_type as LaborStandard["cleanType"], minutes: s.minutes }));
  const person = (m: { people: unknown }) => (Array.isArray(m.people) ? m.people[0] : m.people) as { user_id: string | null; active: boolean } | null;
  const staff = (members ?? []).filter((m) => m.role === "hotel_staff" && person(m)?.active !== false);
  const c = (conn ?? [])[0];
  const manual = Object.fromEntries((steps ?? []).map((s) => [s.step_key, Boolean(s.done_at)]));
  const who = new Map((steps ?? []).map((s) => [s.step_key, { at: s.done_at, by: (Array.isArray(s.people) ? s.people[0] : s.people)?.full_name }]));
  const r = readiness({
    rooms: rooms.length, roomsWithType: rooms.filter((u) => u.room_type).length, roomsWithZone: rooms.filter((u) => u.zone_id).length, roomTypes: types,
    roomTypesWithStandards: types.filter((t) => findStandard(standards, { propertyId: id, jobKind: "hk_room", roomType: t, cleanType: "departure" })?.roomType === t),
    hotelChecklists: checklists ?? 0, attendants: staff.length, attendantsWithLogin: staff.filter((m) => person(m)?.user_id).length,
    supervisors: (members ?? []).filter((m) => m.role !== "hotel_staff").length,
    suppliesWithUsage: supplies ?? 0, assets: assets ?? 0, pmsMode: c?.mode ?? null, writesEnabled: Boolean(c?.writes_enabled), sampleRooms: rooms.filter((u) => u.is_sample).length,
  }, manual);
  // Booking-system connections are visible to the Owner only.
  const steps2 = r.steps.map((s) => (!access.is_owner && ["booking_system", "writes_off"].includes(s.key) ? { ...s, detail: "Only the Owner can see the connection. Ask them to check it." } : s));
  const link = (k: string) => (FIX[k] ? (FIX[k]!.startsWith("/") ? FIX[k]! : `/hotels/${id}/${FIX[k]}`) : null);

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={hotel.name} title="Go-live checklist"
        description="What has to be true before this hotel runs on the app. Most steps are checked automatically from the setup; the rest a supervisor confirms." />
      <div className="mb-5" data-testid="rollout-summary">
        {r.ready ? <Notice>Ready to go live: every required step is done ({r.done} of {r.total} steps).</Notice>
          : <Notice tone="warn">Not ready yet: {steps2.filter((s) => s.required && !s.done).length} required step(s) left ({r.done} of {r.total} done).</Notice>}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Steps" padded={false} className="lg:col-span-2" testId="rollout-steps">
          <ul className="divide-y divide-line border-t border-line">
            {steps2.map((s) => {
              const fix = link(s.key);
              const w = who.get(s.key);
              return (
                <li key={s.key} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm" data-testid={`step-${s.key}`} data-done={s.done ? "yes" : "no"}>
                  <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.done ? "bg-good text-white" : "bg-subtle text-muted"}`}>{s.done ? "✓" : ""}</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{s.label}</span>{s.required ? null : <span className="ml-2"><Badge>optional</Badge></span>}
                    <span className="block text-muted">{s.kind === "manual" ? (s.done && w?.at ? `Confirmed ${new Date(w.at).toLocaleDateString("en-US")}${w.by ? ` by ${w.by}` : ""}` : "Confirm when done.") : s.detail}</span>
                  </span>
                  {s.kind === "manual" ? (
                    <form action={setRolloutStep}>
                      <input type="hidden" name="property_id" value={id} /><input type="hidden" name="step_key" value={s.key} /><input type="hidden" name="done" value={s.done ? "0" : "1"} />
                      <Button type="submit" size="sm" variant={s.done ? "ghost" : "secondary"}>{s.done ? "Undo" : "Mark done"}</Button>
                    </form>
                  ) : !s.done && fix ? <Link className="link" href={fix}>Fix</Link> : null}
                </li>
              );
            })}
          </ul>
        </Card>
        <div className="space-y-5">
          <Card title="Go-live date" tone="cream">
            <ActionForm action={setGoLiveDate} testId="go-live-date">
              <input type="hidden" name="property_id" value={id} />
              <Field label="First day on the app" hint="Run one trial day alongside the current process before this."><Input name="go_live_on" type="date" defaultValue={hs?.go_live_on ?? ""} /></Field>
            </ActionForm>
          </Card>
          <Card title="First week" description="Suggested, once live.">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>Keep writing back to the booking system off; check the room board matches it each morning.</li>
              <li>Read the Today page at 10 AM and 2 PM; fix any room an arriving guest is waiting for.</li>
              <li>Look at the weekly report with the GM at the end of the week.</li>
            </ul>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
