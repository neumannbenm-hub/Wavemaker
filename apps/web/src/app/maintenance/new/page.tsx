import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { isManager, requireMaintenance } from "@/lib/access";
import { maintenancePickers } from "@/lib/server/maintenance";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createWorkOrder } from "../actions";

export default async function NewWorkOrderPage({ searchParams }: { searchParams: Promise<{ asset?: string; unit?: string }> }) {
  const access = await requireMaintenance();
  const q = await searchParams;
  const supabase = await createSupabaseServerClient();
  const manager = isManager(access);
  const pick = await maintenancePickers(supabase, { people: manager });
  const asset = pick.assets.find((a) => a.value.endsWith(`:${q.asset ?? "-"}`));
  const unit = pick.rooms.find((u) => u.value.endsWith(`:${q.unit ?? "-"}`));
  const property = (asset ?? unit)?.value.split(":")[0] ?? (pick.properties.length === 1 ? pick.properties[0]!.value : "");

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/maintenance", label: "Maintenance" }} title="New work order" description="A repair or job of work at a property. Pick the room and the equipment if you know them." />
      <Card className="max-w-2xl" tone="cream">
        <ActionForm action={createWorkOrder} submitLabel="Create work order" testId="new-work-order">
          <Field label="Property"><Select name="property_id" defaultValue={property} className="w-full" required>
            <option value="">Pick a property</option>{pick.properties.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Room (optional)"><Select name="unit" defaultValue={unit?.value ?? ""} className="w-full"><option value="">No particular room</option>{pick.rooms.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}</Select></Field>
            <Field label="Equipment (optional)"><Select name="asset" defaultValue={asset?.value ?? ""} className="w-full"><option value="">None</option>{pick.assets.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select></Field>
          </div>
          <Field label="What needs doing"><Input name="title" required maxLength={300} defaultValue={asset ? `${asset.label.split(" · ").slice(1).join(" · ")}: ` : ""} /></Field>
          <Field label="Details" hint="No door or lock codes here: they live only in the codes store."><Textarea name="body" rows={3} maxLength={5000} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Priority"><Select name="priority" defaultValue="normal" className="w-full"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></Field>
            <Field label="Due (optional)"><Input name="due" type="date" /></Field>
            {manager ? <Field label="Assign to"><Select name="owner_person_id" defaultValue="" className="w-full"><option value="">Nobody yet</option>{pick.people.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field> : null}
            <Field label="Vendor (optional)"><Select name="vendor_id" defaultValue="" className="w-full"><option value="">None</option>{pick.vendors.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</Select></Field>
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="blocks_room" className="mt-0.5" /> <span><span className="font-semibold">Take the room out of order</span> until this is done (hotels). The room goes back to dirty afterwards so it gets cleaned.</span></label>
        </ActionForm>
      </Card>
    </AppShell>
  );
}
