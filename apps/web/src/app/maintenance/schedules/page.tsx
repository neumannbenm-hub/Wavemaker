import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { isManager, requireMaintenance } from "@/lib/access";
import { maintenancePickers, type Option } from "@/lib/server/maintenance";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { every, fmtDate, one } from "@/lib/maintenance-ui";
import { dateFromNow } from "@/lib/when";
import { runPlansNow, savePlan } from "../actions";
import { MaintenanceTabs } from "../tabs";

type Named = { name: string } | { name: string }[] | null;
interface PlanValues { id?: string; property_id?: string; unit?: string; asset?: string; title?: string; body?: string; every_count?: number; every_unit?: string;
  next_due_on?: string; lead_days?: number; priority?: string; assignee_person_id?: string | null; vendor_id?: string | null; blocks_room?: boolean; active?: boolean }

export default async function SchedulesPage() {
  const access = await requireMaintenance();
  const manager = isManager(access);
  const supabase = await createSupabaseServerClient();
  const [{ data: plans }, pick] = await Promise.all([
    supabase.from("maintenance_plans").select("*, properties(name), units(name), assets(name), people:assignee_person_id(full_name), vendors(name)").is("archived_at", null).order("next_due_on"),
    maintenancePickers(supabase, { people: manager }),
  ]);

  return (
    <AppShell access={access}>
      <PageHeader title="Maintenance schedules" description="Planned upkeep. Each due date becomes one work order, made the set number of days ahead (every morning, or now)."
        actions={<MaintenanceTabs active="schedules" />} />
      {manager && pick.properties.length ? (
        <Card title="Make due work orders now" className="mb-5">
          <ActionForm action={runPlansNow} submitLabel="Make them now" variant="secondary" testId="run-plans" className="flex flex-wrap items-end gap-3 !space-y-0">
            <Field label="Property"><Select name="property_id" defaultValue={pick.properties[0]!.value}>{pick.properties.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
          </ActionForm>
        </Card>
      ) : null}
      <div className="space-y-4" data-testid="plans">
        {(plans ?? []).map((p) => {
          const room = one(p.units as Named)?.name;
          return (
            <Card key={p.id} title={<span className="flex flex-wrap items-center gap-2">{p.title}<Badge tone="info">{every(p.every_count, p.every_unit)}</Badge>{p.active ? null : <Badge>paused</Badge>}{p.blocks_room ? <Badge tone="warn">takes the room out</Badge> : null}</span>}
              description={`${one(p.properties as Named)?.name ?? ""}${room ? ` · ${/^\d/.test(room) ? `Room ${room}` : room}` : ""}${one(p.assets as Named)?.name ? ` · ${one(p.assets as Named)?.name}` : ""} · next due ${fmtDate(p.next_due_on)}, made ${p.lead_days} day${p.lead_days === 1 ? "" : "s"} ahead${one(p.people as { full_name: string } | null)?.full_name ? ` · ${one(p.people as { full_name: string } | null)?.full_name}` : ""}${one(p.vendors as Named)?.name ? ` · ${one(p.vendors as Named)?.name}` : ""}`}>
              {manager ? (
                <details><summary className="cursor-pointer text-sm font-semibold text-accent">Edit</summary>
                  <div className="mt-3"><PlanForm pick={pick} values={{ ...p, unit: p.unit_id ? `${p.property_id}:${p.unit_id}` : "", asset: p.asset_id ? `${p.property_id}:${p.asset_id}` : "" }} /></div>
                </details>
              ) : null}
            </Card>
          );
        })}
        {!(plans ?? []).length ? <EmptyState title="No schedules yet">For example: clean every room&apos;s heating and air filter every 3 months, test smoke alarms every 6 months.</EmptyState> : null}
        {manager ? <Card title="Add a schedule" tone="cream"><PlanForm pick={pick} values={{ next_due_on: dateFromNow(30), active: true }} testId="add-plan" /></Card> : null}
      </div>
    </AppShell>
  );
}

function PlanForm({ pick, values, testId }: { pick: { properties: Option[]; rooms: Option[]; assets: Option[]; people: Option[]; vendors: Option[] }; values: PlanValues; testId?: string }) {
  return (
    <ActionForm action={savePlan} submitLabel={values.id ? "Save" : "Add schedule"} testId={testId}>
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What to do"><Input name="title" required maxLength={200} defaultValue={values.title ?? ""} /></Field>
        <Field label="Property"><Select name="property_id" defaultValue={values.property_id ?? ""} className="w-full" required><option value="">Pick a property</option>{pick.properties.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
        <Field label="Room (optional)"><Select name="unit" defaultValue={values.unit ?? ""} className="w-full"><option value="">No particular room</option>{pick.rooms.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></Field>
        <Field label="Equipment (optional)"><Select name="asset" defaultValue={values.asset ?? ""} className="w-full"><option value="">None</option>{pick.assets.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Every"><Input name="every_count" type="number" min={1} max={365} defaultValue={values.every_count ?? 3} /></Field>
          <Field label="Unit"><Select name="every_unit" defaultValue={values.every_unit ?? "month"} className="w-full"><option value="day">days</option><option value="week">weeks</option><option value="month">months</option><option value="year">years</option></Select></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Next due"><Input name="next_due_on" type="date" required defaultValue={values.next_due_on ?? ""} /></Field>
          <Field label="Days ahead"><Input name="lead_days" type="number" min={0} max={90} defaultValue={values.lead_days ?? 7} /></Field>
        </div>
        <Field label="Assign to"><Select name="assignee_person_id" defaultValue={values.assignee_person_id ?? ""} className="w-full"><option value="">Nobody yet</option>{pick.people.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
        <Field label="Vendor (optional)"><Select name="vendor_id" defaultValue={values.vendor_id ?? ""} className="w-full"><option value="">None</option>{pick.vendors.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</Select></Field>
        <Field label="Priority"><Select name="priority" defaultValue={values.priority ?? "normal"} className="w-full"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></Field>
      </div>
      <Field label="Instructions"><Textarea name="body" rows={2} maxLength={4000} defaultValue={values.body ?? ""} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="blocks_room" defaultChecked={values.blocks_room ?? false} /> Takes the room out of order while the work is being done</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={values.active ?? true} /> On</label>
    </ActionForm>
  );
}
