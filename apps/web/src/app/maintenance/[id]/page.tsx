import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, DataList, Field, Input, Notice, PageHeader, Select, Textarea } from "@/components/ui";
import { isManager, requireMaintenance } from "@/lib/access";
import { signedUrls } from "@/lib/server/uploads";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fmtDate, money, one, WO_STATUS } from "@/lib/maintenance-ui";
import { PRIORITY_TONE, TICKET_STATUS_TONE } from "@/lib/ticket-ui";
import { ProjectClockCard } from "@/components/time-clock";
import { addWorkOrderPart, addWorkOrderPhoto, markVendorRequested, removeWorkOrderPart, updateWorkOrder } from "../actions";

const when = (s: string) => new Date(s).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const SOURCE: Record<string, string> = { room_board: "the room board", inspection: "an inspection", maintenance_plan: "a maintenance schedule", field_report: "a staff report", manual: "" };

export default async function WorkOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const access = await requireMaintenance();
  const { id } = await params;
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: w } = await supabase.from("items")
    .select("*, properties(id, name, address, business_unit), units(id, name, hk_status), assets(id, name, make, model, serial_number, warranty_until), vendors(id, name, email, contact_name), maintenance_plans(id, title), people:owner_person_id(full_name), creator:created_by(full_name)")
    .eq("id", id).eq("type", "work_order").maybeSingle();
  if (!w) notFound();
  const manager = isManager(access);
  const prop = one(w.properties as { id: string; name: string; address: string | null; business_unit: string } | null);
  const unit = one(w.units as { id: string; name: string; hk_status: string } | null);
  const asset = one(w.assets as { id: string; name: string; make: string | null; model: string | null; serial_number: string | null; warranty_until: string | null } | null);
  const vendor = one(w.vendors as { id: string; name: string; email: string | null; contact_name: string | null } | null);
  const plan = one(w.maintenance_plans as { id: string; title: string } | null);
  const owner = one(w.people as { full_name: string } | null);
  const creator = one(w.creator as { full_name: string } | null);
  const open = ["open", "in_progress", "waiting"].includes(w.status);

  const [{ data: photos }, { data: people }, { data: vendors }, { data: lapsed }, { data: trail }, { data: parts }, { data: stock }] = await Promise.all([
    supabase.from("attachments").select("id, path").eq("entity_type", "item").eq("entity_id", w.id).is("archived_at", null).order("created_at"),
    manager ? supabase.from("people").select("id, full_name").eq("active", true).is("archived_at", null).eq("kind", "human").order("full_name") : Promise.resolve({ data: [] }),
    manager ? supabase.from("vendors").select("id, name").eq("active", true).is("archived_at", null).order("name") : Promise.resolve({ data: [] }),
    vendor ? supabase.from("vendor_documents").select("title, expires_on").eq("vendor_id", vendor.id).eq("kind", "insurance").is("archived_at", null).order("expires_on", { ascending: false }).limit(1) : Promise.resolve({ data: [] }),
    supabase.from("audit_log").select("id, occurred_at, action, after, actor_person_id").eq("table_name", "items").eq("record_id", w.id).order("occurred_at").limit(100),
    supabase.from("work_order_parts").select("id, source, name, unit, quantity, unit_cost, cost, bought_from, created_at, people:used_by(full_name)")
      .eq("item_id", w.id).is("archived_at", null).order("created_at"),
    w.property_id ? supabase.from("supply_items").select("id, name, unit, on_hand, category, cost_each").eq("property_id", w.property_id).is("archived_at", null).order("name") : Promise.resolve({ data: [] }),
  ]);
  // Maintenance parts first, then the rest of the property's stock.
  const stockOptions = [...(stock ?? [])].sort((a, b) => Number(b.category === "parts") - Number(a.category === "parts") || a.name.localeCompare(b.name));
  const canEditParts = manager || open;
  const otherCost = w.cost === null ? 0 : Number(w.cost);
  const total = otherCost + Number(w.parts_cost ?? 0);
  const urls = await signedUrls(supabase, (photos ?? []).map((p) => p.path));
  const actorIds = [...new Set((trail ?? []).map((a) => a.actor_person_id).filter(Boolean) as string[])];
  const { data: actors } = actorIds.length ? await supabase.from("people").select("id, full_name").in("id", actorIds) : { data: [] };
  const actorName = new Map((actors ?? []).map((p) => [p.id, p.full_name]));
  const insurance = (lapsed ?? [])[0];
  const insuranceProblem = vendor ? (!insurance ? "No insurance certificate on file." : insurance.expires_on && insurance.expires_on < new Date().toISOString().slice(0, 10) ? `Insurance expired ${fmtDate(insurance.expires_on)}.` : null) : null;
  const roomLabel = unit ? (/^\d/.test(unit.name) ? `Room ${unit.name}` : unit.name) : null;
  // A vendor email is only ever a draft in the person's own email app (hard rule 2). No access codes go in it.
  const mailto = vendor?.email ? `mailto:${encodeURIComponent(vendor.email)}?subject=${encodeURIComponent(`Work order: ${w.title} at ${prop?.name ?? ""}`)}&body=${encodeURIComponent(
    `Hi ${vendor.contact_name ?? vendor.name},\n\nCould you take care of this for us?\n\n${w.title}\n${w.body ? `${w.body}\n` : ""}\nProperty: ${prop?.name ?? ""}\n${prop?.address ? `Address: ${prop.address}\n` : ""}${roomLabel ? `Location: ${roomLabel}\n` : ""}${asset ? `Equipment: ${asset.name}${asset.make ? ` (${[asset.make, asset.model].filter(Boolean).join(" ")})` : ""}${asset.serial_number ? `, serial ${asset.serial_number}` : ""}\n` : ""}${w.due_at ? `Needed by: ${fmtDate(w.due_at)}\n` : ""}\nPlease reply with when you can come. We'll share access details separately once a time is set.\n\nThanks,\n${access.full_name}\nBook N' Gather`)}` : null;

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/maintenance", label: "Maintenance" }} eyebrow="Work order" title={w.title} testId="wo-title"
        description={<>{prop ? <Link className="link" href={`/properties/${prop.id}`}>{prop.name}</Link> : null}{roomLabel ? ` · ${roomLabel}` : ""} · opened {fmtDate(w.created_at)}{creator ? ` by ${creator.full_name}` : ""}{SOURCE[w.source] ? ` from ${SOURCE[w.source]}` : ""}</>}>
        <div className="flex flex-wrap gap-2" data-testid="wo-badges">
          <Badge tone={PRIORITY_TONE[w.priority]}>{w.priority}</Badge>
          <Badge tone={TICKET_STATUS_TONE[w.status]}>{WO_STATUS[w.status] ?? w.status}</Badge>
          {w.blocks_room && unit ? <Badge tone={open ? "warn" : "neutral"}>{open ? (w.pm_plan_id && !w.started_at ? "takes the room out once started" : "room out of order") : "held the room"}</Badge> : null}
          {plan ? <Badge tone="info">planned</Badge> : null}
        </div>
        {created ? <div className="mt-3"><Notice>Work order created.</Notice></div> : null}
      </PageHeader>

      {open && w.owner_person_id === access.person_id ? <ProjectClockCard personId={access.person_id} itemId={w.id} categoryId={w.category_id} /> : null}
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card title="Details">
            {w.body ? <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{w.body}</p> : <p className="text-sm text-muted">No details.</p>}
            {w.completion_note ? <p className="mt-4 rounded-brand bg-good-soft/60 p-3 text-sm" data-testid="wo-completion"><span className="font-semibold">What was done:</span> {w.completion_note}</p> : null}
          </Card>
          <Card title="Parts and materials" testId="wo-parts">
            {(parts ?? []).length ? (
              <ul className="-mx-5 mb-3 divide-y divide-line border-y border-line">
                {(parts ?? []).map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 text-sm" data-testid="wo-part">
                    <span>
                      <span className="font-semibold">{Number(p.quantity)} {p.unit}</span> · {p.name}
                      <span className="text-muted"> · {p.source === "stock" ? "from stock" : `bought${p.bought_from ? ` at ${p.bought_from}` : ""}`}
                        {one(p.people as { full_name: string } | null) ? ` · ${one(p.people as { full_name: string } | null)!.full_name}` : ""}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums">{p.cost === null ? <span className="text-muted">no cost</span> : money(p.cost)}</span>
                      {canEditParts ? (
                        <form action={removeWorkOrderPart}><input type="hidden" name="id" value={w.id} /><input type="hidden" name="part" value={p.id} />
                          <Button type="submit" size="sm" variant="ghost">Remove</Button></form>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="mb-3 text-sm text-muted">Nothing recorded yet.</p>}
            <p className="mb-4 text-sm"><span className="font-semibold">Parts and materials total:</span> <span data-testid="wo-parts-total">{money(w.parts_cost ?? 0)}</span></p>
            {canEditParts ? (
              <div className="grid gap-4 md:grid-cols-2">
                <ActionForm action={addWorkOrderPart} submitLabel="Take from stock" variant="secondary" testId="wo-part-stock">
                  <input type="hidden" name="id" value={w.id} /><input type="hidden" name="source" value="stock" />
                  <p className="text-sm font-semibold">From this property&apos;s stock</p>
                  {stockOptions.length ? (
                    <>
                      <Field label="Part"><Select name="supply_item_id" required className="w-full" defaultValue="">
                        <option value="" disabled>Pick a part</option>
                        {stockOptions.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.on_hand} {s.unit} on hand{s.cost_each !== null ? `, ${money(s.cost_each)} each` : ""})</option>)}
                      </Select></Field>
                      <Field label="How many"><Input name="quantity" type="number" min={1} step={1} defaultValue={1} required /></Field>
                    </>
                  ) : <p className="text-sm text-muted">No stock set up for this property. Add parts on its Supplies page (category: Maintenance part).</p>}
                </ActionForm>
                <ActionForm action={addWorkOrderPart} submitLabel="Add bought item" variant="secondary" testId="wo-part-bought">
                  <input type="hidden" name="id" value={w.id} /><input type="hidden" name="source" value="bought" />
                  <p className="text-sm font-semibold">Bought for this job</p>
                  <Field label="What"><Input name="name" required maxLength={120} placeholder="e.g. Run capacitor 35/5" /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="How much"><Input name="quantity" type="number" min={0.01} step="0.01" defaultValue={1} required /></Field>
                    <Field label="Unit"><Input name="unit" maxLength={40} placeholder="each" /></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Cost each ($)"><Input name="unit_cost" type="number" min={0} step="0.01" /></Field>
                    <Field label="Where from"><Input name="bought_from" maxLength={120} placeholder="Store" /></Field>
                  </div>
                </ActionForm>
              </div>
            ) : <p className="text-xs text-muted">Closed. A manager can correct this list.</p>}
          </Card>
          <Card title={`Photos (${(photos ?? []).length})`}>
            <div className="mb-3 flex flex-wrap gap-2">
              {(photos ?? []).map((p) => urls.get(p.path) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <a key={p.id} href={urls.get(p.path)} target="_blank" rel="noopener noreferrer"><img src={urls.get(p.path)} alt="Work order photo" className="h-24 w-24 rounded-brand object-cover ring-1 ring-line" /></a>
              ) : null)}
            </div>
            <ActionForm action={addWorkOrderPhoto} submitLabel="Add photo">
              <input type="hidden" name="id" value={w.id} />
              <Input name="file" type="file" accept="image/*,application/pdf" required aria-label="Photo or PDF" className="py-1.5" />
            </ActionForm>
          </Card>
          <Card title="History" padded={false} testId="wo-history">
            <ol className="divide-y divide-line border-t border-line">
              {(trail ?? []).map((a) => {
                const after = (a.after ?? {}) as Record<string, unknown>;
                return (
                  <li key={a.id} className="px-5 py-2 text-sm">
                    <span className="text-muted">{when(a.occurred_at)}</span> · {a.action === "insert" ? "created" : "updated"}
                    {typeof after.status === "string" ? <> · <span className="font-semibold">{WO_STATUS[after.status] ?? after.status}</span></> : null}
                    <span className="text-muted"> · {(a.actor_person_id && actorName.get(a.actor_person_id)) || "system"}</span>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <Card title="Who, what and when">
            <DataList items={[
              { label: "Assigned to", value: owner?.full_name ?? "—" },
              { label: "Vendor", value: vendor ? <Link className="link" href={`/vendors/${vendor.id}`}>{vendor.name}</Link> : "—" },
              { label: "Room", value: unit ? <>{roomLabel} {prop?.business_unit === "hotel" ? <span className="text-muted">({unit.hk_status.replace(/_/g, " ")})</span> : null}</> : "—" },
              { label: "Equipment", value: asset ? <Link className="link" href={`/maintenance/equipment/${asset.id}`}>{asset.name}</Link> : "—" },
              ...(asset?.warranty_until ? [{ label: "Warranty", value: asset.warranty_until >= new Date().toISOString().slice(0, 10) ? `until ${fmtDate(asset.warranty_until)}` : `ended ${fmtDate(asset.warranty_until)}` }] : []),
              ...(plan ? [{ label: "Schedule", value: <Link className="link" href="/maintenance/schedules">{plan.title}</Link> }] : []),
              { label: "Due", value: fmtDate(w.due_at) },
              { label: "Started", value: w.started_at ? when(w.started_at) : "—" },
              { label: "Labor", value: w.labor_minutes !== null ? `${w.labor_minutes} min` : "—" },
              { label: "Parts and materials", value: money(w.parts_cost ?? 0) },
              { label: "Vendor / other cost", value: money(w.cost) },
              { label: "Total cost", value: <span className="font-semibold" data-testid="wo-total">{money(total)}</span> },
              ...(w.vendor_requested_at ? [{ label: "Vendor asked", value: when(w.vendor_requested_at) }] : []),
              ...(w.vendor_eta ? [{ label: "Vendor coming", value: fmtDate(w.vendor_eta) }] : []),
            ]} />
            {vendor && open ? (
              <div className="mt-4 space-y-2" data-testid="wo-vendor">
                {insuranceProblem ? <Notice tone="warn">{insuranceProblem} Check before they start work.</Notice> : null}
                {mailto ? <a href={mailto} className="inline-flex min-h-10 items-center rounded-brand border border-line bg-card px-4 text-sm font-semibold text-accent" data-testid="wo-vendor-email">Draft email to {vendor.name}</a>
                  : <p className="text-sm text-muted">No email on file for {vendor.name}.</p>}
                <p className="text-xs text-muted">Opens a draft in your own email app. Nothing is sent until you press Send there.</p>
                {!w.vendor_requested_at ? (
                  <form action={markVendorRequested}><input type="hidden" name="id" value={w.id} /><Button type="submit" size="sm" variant="secondary">I sent it: mark as waiting on the vendor</Button></form>
                ) : null}
              </div>
            ) : null}
          </Card>
          <Card title="Update" tone="cream">
            <ActionForm action={updateWorkOrder} testId="wo-update">
              <input type="hidden" name="id" value={w.id} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Status"><Select name="status" defaultValue={w.status} className="w-full">{Object.entries(WO_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                <Field label="Priority"><Select name="priority" defaultValue={w.priority} className="w-full" disabled={!manager}>
                  <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></Field>
              </div>
              {!manager ? <input type="hidden" name="priority" value={w.priority} /> : null}
              {manager ? (
                <>
                  <Field label="Assigned to"><Select name="owner_person_id" defaultValue={w.owner_person_id ?? ""} className="w-full"><option value="">Nobody</option>{(people ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</Select></Field>
                  <Field label="Vendor"><Select name="vendor_id" defaultValue={w.vendor_id ?? ""} className="w-full"><option value="">None</option>{(vendors ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
                  <Field label="Due"><Input name="due" type="date" defaultValue={w.due_at ? w.due_at.slice(0, 10) : ""} /></Field>
                  {unit ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="blocks_room" defaultChecked={w.blocks_room} /> Takes the room out of order</label> : null}
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="billable" defaultChecked={w.billable} /> Charge the time to the property (off = company time)</label>
                </>
              ) : null}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Labor (minutes)"><Input name="labor_minutes" type="number" min={0} defaultValue={w.labor_minutes ?? ""} /></Field>
                <Field label="Vendor / other cost ($)"><Input name="cost" type="number" min={0} step="0.01" defaultValue={w.cost ?? ""} /></Field>
              </div>
              {vendor ? <Field label="Vendor coming on"><Input name="vendor_eta" type="date" defaultValue={w.vendor_eta ?? ""} /></Field> : null}
              <Field label="What was done" hint="Needed to close it. No codes."><Textarea name="completion_note" rows={2} maxLength={4000} defaultValue={w.completion_note} /></Field>
            </ActionForm>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
