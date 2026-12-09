import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Card, Field, Input, LinkButton, PageHeader, Select } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_RULES, type HkEvent } from "@bg/core";
import { saveHotelSettings, saveHotelStandard, saveInspectionSettings, saveTaskRule } from "../../actions";
import { PlanPreview } from "./plan-preview";

const EVENTS: { event: HkEvent; label: string; help: string }[] = [
  { event: "departure", label: "Checkout clean", help: "When a guest checks out. Timed from the checkout (late checkouts move it) to the next arrival." },
  { event: "stayover", label: "Stayover service", help: "Occupied rooms, on the cadence above. Skipped if the guest declines or the room is on Do Not Disturb." },
  { event: "arrival", label: "Pre-arrival check", help: "A quick check before each arrival." },
  { event: "room_move", label: "Room move", help: "Cleans the room a guest moved out of." },
  { event: "inspection", label: "Inspection after a clean", help: "When a clean is finished, an inspection task is created." },
  { event: "block", label: "Booking-system block → work order", help: "Rooms blocked in the booking system get a work order." },
];
const LANG = { en: "English", es: "Spanish" } as Record<string, string>;

export default async function HotelSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: hotel } = await supabase.from("properties").select("id, name, business_unit").eq("id", id).maybeSingle();
  if (!hotel || hotel.business_unit !== "hotel") notFound();
  const [{ data: hs }, { data: rules }, { data: standards }, { data: rooms }] = await Promise.all([
    supabase.from("hotel_settings").select("*").eq("property_id", id).maybeSingle(),
    supabase.from("hotel_task_rules").select("*").eq("property_id", id).is("archived_at", null),
    supabase.from("labor_standards").select("id, room_type, clean_type, minutes, credits").eq("property_id", id).eq("job_kind", "hk_room").is("archived_at", null).order("room_type").order("clean_type"),
    supabase.from("units").select("room_type").eq("property_id", id).is("archived_at", null),
  ]);
  const roomTypes = [...new Set((rooms ?? []).map((r) => r.room_type).filter(Boolean) as string[])].sort();
  const rule = (e: HkEvent) => { const r = (rules ?? []).find((x) => x.event === e); return r ? { enabled: r.enabled, priority: r.priority, minutes: r.minutes_override, title: r.title } : { enabled: DEFAULT_RULES[e].enabled, priority: DEFAULT_RULES[e].priority, minutes: DEFAULT_RULES[e].minutesOverride, title: null }; };
  const measure = hs?.measure ?? "minutes";

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={hotel.name} title="Housekeeping settings"
        description="Everything here is this hotel's own and can be changed any time. Changes apply to tasks on the next sync, or press Apply now."
        actions={<LinkButton href={`/hotels/${id}/checklists`} variant="secondary" size="sm">Room checklists</LinkButton>} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Hotel defaults" tone="cream">
          <ActionForm action={saveHotelSettings} testId="hotel-settings-form">
            <input type="hidden" name="property_id" value={id} />
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="tasks_enabled" defaultChecked={hs?.tasks_enabled ?? false} /> Create room tasks automatically for this hotel</label>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Stayover service" hint="How often occupied rooms are serviced.">
                <Select name="stayover_every_days" defaultValue={String(hs?.stayover_every_days ?? 1)} className="w-full">
                  <option value="1">Every day</option><option value="2">Every other day</option><option value="3">Every 3rd day</option><option value="7">Once a week</option><option value="0">Only on request</option>
                </Select>
              </Field>
              <Field label="Measure work in"><Select name="measure" defaultValue={measure} className="w-full"><option value="minutes">Minutes</option><option value="credits">Credits</option></Select></Field>
              <Field label="Shift starts"><Input name="shift_start" type="time" defaultValue={(hs?.shift_start ?? "09:00").slice(0, 5)} /></Field>
              <Field label="Shift ends"><Input name="shift_end" type="time" defaultValue={(hs?.shift_end ?? "17:00").slice(0, 5)} /></Field>
              <Field label="Staff languages" hint="Two-letter codes, e.g. en, es, pt. English is always on.">
                <Input name="languages" defaultValue={(hs?.languages ?? ["en", "es"]).join(", ")} />
              </Field>
              <Field label="Overload warning after" hint="Minutes over an attendant's hours before it asks you."><Input name="overload_tolerance_minutes" type="number" min={0} max={600} defaultValue={hs?.overload_tolerance_minutes ?? 30} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="stayover_skip_dnd" defaultChecked={hs?.stayover_skip_dnd ?? true} /> Skip stayover service when the room is on Do Not Disturb</label>
            <p className="text-xs text-muted">Languages: {(hs?.languages ?? ["en", "es"]).map((l) => LANG[l] ?? l).join(", ")}.</p>
          </ActionForm>
        </Card>

        <Card title="Inspections" description="How rooms are scored and which cleans are checked. Re-cleans are always inspected." testId="inspection-settings">
          <ActionForm action={saveInspectionSettings} testId="inspection-settings-form">
            <input type="hidden" name="property_id" value={id} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pass mark (out of 100)" hint="A room passes at this score, unless a critical item fails.">
                <Input name="inspection_pass_score" type="number" min={0} max={100} step={0.5} defaultValue={String(hs?.inspection_pass_score ?? 90)} />
              </Field>
              <Field label="Spot-check share (%)" hint="Share of finished cleans that get an inspection. 100 = every room.">
                <Input name="inspection_rate" type="number" min={0} max={100} defaultValue={hs?.inspection_rate ?? 100} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="inspect_arrivals" defaultChecked={hs?.inspect_arrivals ?? true} /> Always inspect rooms with a guest arriving today</label>
          </ActionForm>
          <p className="mt-3 text-sm"><a className="font-semibold text-accent underline" href={`/hotels/${id}/quality`}>Quality scores →</a></p>
        </Card>

        <Card title="Preview and apply" description="See exactly which room tasks today's bookings produce before they're created.">
          <PlanPreview propertyId={id} />
        </Card>

        <Card title="Task rules" description="Turn each rule on or off and set its priority, time and name." className="lg:col-span-2" padded={false}>
          <ul className="divide-y divide-line border-t border-line" data-testid="task-rules">
            {EVENTS.map((e) => {
              const r = rule(e.event);
              return (
                <li key={e.event} className="px-5 py-4">
                  <ActionForm action={saveTaskRule} submitLabel="Save" variant="secondary" testId={`rule-${e.event}`} className="grid items-end gap-3 !space-y-0 sm:grid-cols-[2fr_1fr_1fr_2fr_auto]">
                    <input type="hidden" name="property_id" value={id} /><input type="hidden" name="event" value={e.event} />
                    <label className="text-sm"><span className="flex items-center gap-2 font-semibold"><input type="checkbox" name="enabled" defaultChecked={r.enabled} aria-label={`${e.label} on`} /> {e.label}</span>
                      <span className="mt-0.5 block text-xs text-muted">{e.help}</span></label>
                    <Field label="Priority"><Select name="priority" defaultValue={r.priority} className="w-full"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></Field>
                    <Field label="Minutes" hint="Blank = room-type standard"><Input name="minutes_override" type="number" min={1} max={600} defaultValue={r.minutes ?? ""} /></Field>
                    <Field label="Task name (optional)"><Input name="title" defaultValue={r.title ?? ""} maxLength={120} /></Field>
                  </ActionForm>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title={`Cleaning standards (${measure})`} description="Minutes and credits per room type, for checkouts and stayovers. Used for task times, workload and the labor forecast." className="lg:col-span-2" padded={false}>
          <ul className="divide-y divide-line border-t border-line" data-testid="hotel-standards">
            {(standards ?? []).map((s) => (
              <li key={s.id} className="px-5 py-3">
                <ActionForm action={saveHotelStandard} submitLabel="Save" variant="secondary" className="flex flex-wrap items-end gap-3 !space-y-0">
                  <input type="hidden" name="id" value={s.id} /><input type="hidden" name="property_id" value={id} />
                  <input type="hidden" name="room_type" value={s.room_type ?? ""} /><input type="hidden" name="clean_type" value={s.clean_type ?? "departure"} />
                  <span className="min-w-48 font-semibold">{s.room_type} · {s.clean_type === "stayover" ? "stayover" : "checkout"}</span>
                  <Field label="Minutes"><Input name="minutes" type="number" min={1} max={600} defaultValue={s.minutes} className="w-24" aria-label={`Minutes: ${s.room_type} ${s.clean_type}`} /></Field>
                  <Field label="Credits"><Input name="credits" type="number" min={0} step="0.1" defaultValue={s.credits ?? ""} className="w-24" /></Field>
                </ActionForm>
              </li>
            ))}
          </ul>
          <div className="border-t border-line p-5">
            <ActionForm action={saveHotelStandard} submitLabel="Add standard" testId="add-standard-form" className="flex flex-wrap items-end gap-3 !space-y-0">
              <input type="hidden" name="id" value="" /><input type="hidden" name="property_id" value={id} />
              <Field label="Room type"><Input name="room_type" list="room-types" required maxLength={60} className="w-44" /></Field>
              <datalist id="room-types">{roomTypes.map((t) => <option key={t} value={t} />)}</datalist>
              <Field label="Clean"><Select name="clean_type" defaultValue="departure"><option value="departure">Checkout</option><option value="stayover">Stayover</option></Select></Field>
              <Field label="Minutes"><Input name="minutes" type="number" min={1} max={600} required className="w-24" /></Field>
              <Field label="Credits"><Input name="credits" type="number" min={0} step="0.1" className="w-24" /></Field>
            </ActionForm>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
