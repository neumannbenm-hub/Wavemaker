import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Input, PageHeader, Segmented, Select, Textarea } from "@/components/ui";
import { isManager, requireMaintenance } from "@/lib/access";
import { maintenancePickers, type Option } from "@/lib/server/maintenance";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { every, fmtDate, one } from "@/lib/maintenance-ui";
import { dateFromNow } from "@/lib/when";
import { runPlansNow, savePlan } from "../maintenance/actions";

type Named = { name: string } | { name: string }[] | null;
type Kind = "all" | "deep_clean" | "job" | "maintenance";
const KIND_LABEL: Record<string, string> = { deep_clean: "Deep clean", job: "Repeating job", maintenance: "Maintenance" };
const KIND_TONE: Record<string, "info" | "good" | "warn"> = { deep_clean: "good", job: "info", maintenance: "warn" };
const PERIOD_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };

interface PlanValues {
  id?: string; property_id?: string; unit?: string; asset?: string; title?: string; body?: string; every_count?: number; every_unit?: string;
  next_due_on?: string; lead_days?: number; priority?: string; assignee_person_id?: string | null; vendor_id?: string | null; blocks_room?: boolean; active?: boolean;
  work_type?: string; category_id?: string | null; rooms_per_run?: number | null; estimated_minutes?: number | null;
}
interface Pick { properties: Option[]; rooms: Option[]; assets: Option[]; people: Option[]; vendors: Option[]; categories: Option[] }

export default async function RecurringPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const access = await requireMaintenance();
  const manager = isManager(access);
  const { kind: k } = await searchParams;
  const kind: Kind = k === "deep_clean" || k === "job" || k === "maintenance" ? k : "all";
  const supabase = await createSupabaseServerClient();
  let q = supabase.from("maintenance_plans")
    .select("*, properties(name, business_unit), units(name), assets(name), people:assignee_person_id(full_name), vendors(name), work_categories(name)")
    .is("archived_at", null).order("next_due_on");
  if (kind !== "all") q = q.eq("work_type", kind);
  const [{ data: plans }, pick, { data: cats }] = await Promise.all([
    q,
    maintenancePickers(supabase, { people: manager }),
    supabase.from("work_categories").select("id, name, slug").is("archived_at", null).order("sort"),
  ]);
  const categories = (cats ?? []).filter((c) => c.slug !== "maintenance").map((c) => ({ value: c.id, label: c.name }));

  // How far each hotel's deep-clean rotation has got: every room's last deep clean.
  const rotations = (plans ?? []).filter((p) => p.work_type === "deep_clean" && !p.unit_id && one(p.properties as { business_unit: string } | null)?.business_unit === "hotel");
  const rotationProps = [...new Set(rotations.map((p) => p.property_id))];
  const [{ data: rooms }, { data: done }] = rotationProps.length ? await Promise.all([
    supabase.from("units").select("id, name, property_id").in("property_id", rotationProps).is("archived_at", null),
    supabase.from("jobs").select("unit_id, checked_out_at").in("property_id", rotationProps).eq("task_type", "deep_clean").eq("status", "completed").is("archived_at", null)
      .order("checked_out_at", { ascending: false }).limit(5000),
  ]) : [{ data: [] }, { data: [] }];
  const lastDeep = new Map<string, string>();
  for (const d of done ?? []) if (d.unit_id && d.checked_out_at && !lastDeep.has(d.unit_id)) lastDeep.set(d.unit_id, d.checked_out_at);

  return (
    <AppShell access={access}>
      <PageHeader title="Recurring work" testId="recurring-title"
        description="Every repeating job in one place: deep cleans, other repeating jobs (landscaping, pool, smoke alarms…) and planned maintenance. Each due date becomes jobs or work orders, made the set number of days ahead (every morning, or now)."
        actions={<Segmented label="Kind of work" items={[
          { href: "/recurring", label: "All", active: kind === "all" },
          { href: "/recurring?kind=deep_clean", label: "Deep cleans", active: kind === "deep_clean" },
          { href: "/recurring?kind=job", label: "Repeating jobs", active: kind === "job" },
          { href: "/recurring?kind=maintenance", label: "Maintenance", active: kind === "maintenance" },
        ]} />} />
      {manager && pick.properties.length ? (
        <Card title="Make what's due now" className="mb-5">
          <ActionForm action={runPlansNow} submitLabel="Make them now" variant="secondary" testId="run-plans" className="flex flex-wrap items-end gap-3 !space-y-0">
            <Field label="Property"><Select name="property_id" defaultValue={pick.properties[0]!.value}>{pick.properties.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
          </ActionForm>
        </Card>
      ) : null}
      <div className="space-y-4" data-testid="plans">
        {(plans ?? []).map((p) => {
          const room = one(p.units as Named)?.name;
          const isRotation = rotations.includes(p);
          const propRooms = isRotation ? (rooms ?? []).filter((r) => r.property_id === p.property_id) : [];
          const never = propRooms.filter((r) => !lastDeep.has(r.id)).length;
          const perRun = p.rooms_per_run ?? propRooms.length;
          const cycleDays = perRun ? Math.ceil(propRooms.length / perRun) * p.every_count * (PERIOD_DAYS[p.every_unit] ?? 30) : 0;
          const oldest = [...propRooms].sort((a, b) => (lastDeep.get(a.id) ?? "").localeCompare(lastDeep.get(b.id) ?? "") || a.name.localeCompare(b.name, undefined, { numeric: true })).slice(0, 5);
          const what = p.work_type === "deep_clean"
            ? (room ? "" : isRotation ? ` · ${p.rooms_per_run ? `${p.rooms_per_run} room${p.rooms_per_run === 1 ? "" : "s"} each time` : "every room"}` : "")
            : p.work_type === "job" ? ` · ${one(p.work_categories as Named)?.name ?? ""}` : "";
          return (
            <Card key={p.id} testId="plan"
              title={<span className="flex flex-wrap items-center gap-2">{p.title}<Badge tone={KIND_TONE[p.work_type]}>{KIND_LABEL[p.work_type] ?? p.work_type}</Badge><Badge tone="info">{every(p.every_count, p.every_unit)}</Badge>{p.active ? null : <Badge>paused</Badge>}{p.blocks_room ? <Badge tone="warn">takes the room out</Badge> : null}</span>}
              description={`${one(p.properties as Named)?.name ?? ""}${room ? ` · ${/^\d/.test(room) ? `Room ${room}` : room}` : ""}${what}${one(p.assets as Named)?.name ? ` · ${one(p.assets as Named)?.name}` : ""} · next due ${fmtDate(p.next_due_on)}, made ${p.lead_days} day${p.lead_days === 1 ? "" : "s"} ahead${one(p.people as { full_name: string } | null)?.full_name ? ` · ${one(p.people as { full_name: string } | null)?.full_name}` : ""}${one(p.vendors as Named)?.name ? ` · ${one(p.vendors as Named)?.name}` : ""}`}>
              {isRotation && propRooms.length ? (
                <div className="mb-3 rounded-brand bg-subtle p-3 text-sm" data-testid="rotation">
                  <p><span className="font-semibold">Rotation:</span> {propRooms.length} rooms, all done about every {cycleDays >= 60 ? `${Math.round(cycleDays / 30)} months` : cycleDays >= 14 ? `${Math.round(cycleDays / 7)} weeks` : `${cycleDays} days`}.
                    {never ? <> <span className="font-semibold text-warn">{never} never deep-cleaned.</span></> : null}</p>
                  <p className="mt-1 text-muted">Longest since a deep clean: {oldest.map((r) => `${/^\d/.test(r.name) ? `Room ${r.name}` : r.name} (${lastDeep.get(r.id) ? fmtDate(lastDeep.get(r.id)) : "never"})`).join(", ")}.</p>
                </div>
              ) : null}
              {manager ? (
                <details><summary className="cursor-pointer text-sm font-semibold text-accent">Edit</summary>
                  <div className="mt-3"><PlanForm pick={{ ...pick, categories }} values={{ ...p, unit: p.unit_id ? `${p.property_id}:${p.unit_id}` : "", asset: p.asset_id ? `${p.property_id}:${p.asset_id}` : "" }} /></div>
                </details>
              ) : null}
            </Card>
          );
        })}
        {!(plans ?? []).length ? (
          <EmptyState title="Nothing scheduled yet">For example: deep clean 3 hotel rooms every week, deep clean each rental every 3 months, mow every 2 weeks, change heating and air filters every 3 months.</EmptyState>
        ) : null}
        {manager ? (
          <Card title="Add a schedule" tone="cream">
            <PlanForm pick={{ ...pick, categories }} values={{ next_due_on: dateFromNow(7), active: true, work_type: kind === "all" ? "deep_clean" : kind }} testId="add-plan" />
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}

function PlanForm({ pick, values, testId }: { pick: Pick; values: PlanValues; testId?: string }) {
  return (
    <ActionForm action={savePlan} submitLabel={values.id ? "Save" : "Add schedule"} testId={testId}>
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kind of work" hint="Maintenance makes work orders; the others make jobs on the schedule.">
          <Select name="work_type" defaultValue={values.work_type ?? "deep_clean"} className="w-full">
            <option value="deep_clean">Deep clean</option><option value="job">Other repeating job</option><option value="maintenance">Maintenance (work order)</option>
          </Select>
        </Field>
        <Field label="What to do"><Input name="title" required maxLength={200} defaultValue={values.title ?? ""} placeholder="e.g. Deep clean" /></Field>
        <Field label="Property"><Select name="property_id" defaultValue={values.property_id ?? ""} className="w-full" required><option value="">Pick a property</option>{pick.properties.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
        <Field label="Room (optional)" hint="Leave blank for the whole property, or to rotate through a hotel's rooms."><Select name="unit" defaultValue={values.unit ?? ""} className="w-full"><option value="">No particular room</option>{pick.rooms.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Every"><Input name="every_count" type="number" min={1} max={365} defaultValue={values.every_count ?? 1} /></Field>
          <Field label="Unit"><Select name="every_unit" defaultValue={values.every_unit ?? "week"} className="w-full"><option value="day">days</option><option value="week">weeks</option><option value="month">months</option><option value="year">years</option></Select></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Next due"><Input name="next_due_on" type="date" required defaultValue={values.next_due_on ?? ""} /></Field>
          <Field label="Days ahead"><Input name="lead_days" type="number" min={0} max={90} defaultValue={values.lead_days ?? 7} /></Field>
        </div>
        <Field label="Assign to"><Select name="assignee_person_id" defaultValue={values.assignee_person_id ?? ""} className="w-full"><option value="">Nobody yet</option>{pick.people.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
        <Field label="Minutes each (optional)"><Input name="estimated_minutes" type="number" min={1} max={10080} defaultValue={values.estimated_minutes ?? ""} /></Field>
      </div>
      <fieldset className="grid gap-3 rounded-brand border border-line p-3 sm:grid-cols-2">
        <legend className="px-1 text-xs font-semibold text-muted">Deep clean</legend>
        <Field label="Rooms each time (hotels)" hint="Picks the rooms longest since a deep clean, empty rooms first. Blank: every room."><Input name="rooms_per_run" type="number" min={1} max={500} defaultValue={values.rooms_per_run ?? ""} /></Field>
      </fieldset>
      <fieldset className="grid gap-3 rounded-brand border border-line p-3 sm:grid-cols-2">
        <legend className="px-1 text-xs font-semibold text-muted">Other repeating job</legend>
        <Field label="Category"><Select name="category_id" defaultValue={values.category_id ?? ""} className="w-full"><option value="">Pick one</option>{pick.categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
      </fieldset>
      <fieldset className="grid gap-3 rounded-brand border border-line p-3 sm:grid-cols-2">
        <legend className="px-1 text-xs font-semibold text-muted">Maintenance</legend>
        <Field label="Equipment (optional)"><Select name="asset" defaultValue={values.asset ?? ""} className="w-full"><option value="">None</option>{pick.assets.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></Field>
        <Field label="Vendor (optional)"><Select name="vendor_id" defaultValue={values.vendor_id ?? ""} className="w-full"><option value="">None</option>{pick.vendors.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</Select></Field>
        <Field label="Priority"><Select name="priority" defaultValue={values.priority ?? "normal"} className="w-full"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></Field>
        <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="blocks_room" defaultChecked={values.blocks_room ?? false} /> Takes the room out of order while the work is being done</label>
      </fieldset>
      <Field label="Instructions"><Textarea name="body" rows={2} maxLength={4000} defaultValue={values.body ?? ""} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={values.active ?? true} /> On</label>
    </ActionForm>
  );
}
