import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DecisionCard } from "@/components/decision-card";
import { PropertyTabs } from "@/components/property-tabs";
import { Badge, Card, EmptyState, Field, Input, Notice, PageHeader, Select, type Tone } from "@/components/ui";
import { isManager, requireAccess } from "@/lib/access";
import { decisionsFor } from "@/lib/server/decision-views";
import { requestDecision } from "@/lib/server/decisions";
import { fromNow } from "@/lib/when";
import { isoFromNow } from "@/lib/when";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { countSupply, saveSupplyItem, setOrderStatus } from "../../../supplies/actions";

const dayAgo = () => isoFromNow(-1);
const ORDER_TONE: Record<string, Tone> = { draft: "warn", approved: "info", ordered: "violet", received: "good", cancelled: "neutral" };

export default async function PropertySuppliesPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: property } = await supabase.from("properties").select("id, name, status, business_unit").eq("id", id).maybeSingle();
  if (!property) notFound();
  const manager = isManager(access);
  const hotel = property.business_unit === "hotel";
  const [{ data: items }, { data: orders }, { data: zones }] = await Promise.all([
    supabase.from("supply_items").select("*").eq("property_id", id).is("archived_at", null).order("name"),
    manager ? supabase.from("supply_orders").select("id, status, created_at, approved_at, ordered_at, received_at, supply_order_lines(id, name, unit, quantity, archived_at)")
      .eq("property_id", id).is("archived_at", null).order("created_at", { ascending: false }).limit(10) : Promise.resolve({ data: [] }),
    hotel ? supabase.from("hotel_zones").select("id, name").eq("property_id", id).is("archived_at", null).order("sort") : Promise.resolve({ data: [] }),
  ]);
  const zoneName = new Map((zones ?? []).map((z) => [z.id, z.name]));
  const lines = (o: NonNullable<typeof orders>[number]) => (o.supply_order_lines ?? []).filter((l) => !l.archived_at);
  const active = (orders ?? []).filter((o) => ["draft", "approved", "ordered"].includes(o.status) && lines(o).length > 0);
  const history = (orders ?? []).filter((o) => ["received", "cancelled"].includes(o.status)).slice(0, 5);
  const draft = active.find((o) => o.status === "draft");

  // The draft order's approval is a decision on this page (hard rule 5: one property per order).
  if (manager && draft) {
    await requestDecision(supabase, {
      kind: "supply_order",
      title: `Approve supply order for ${property.name} (${lines(draft).length} ${lines(draft).length === 1 ? "item" : "items"})`,
      context: lines(draft).map((l) => `• ${l.quantity} ${l.unit} ${l.name}`).join("\n"),
      recommendation: "These items are at or below their reorder point; the quantities top them back up to par.",
      options: [{ id: "approve", label: "Approve order", type: "approve" }, { id: "not_now", label: "Not now", type: "reject" }],
      homeEntityType: "property_supplies", homeEntityId: id, propertyId: id, urgency: "low",
      dueAt: fromNow(3), dedupeKey: `supply_order:${draft.id}`,
      linked: [{ type: "supply_order", id: draft.id, label: "Supply order" }],
    }).catch(() => null);
  }
  // Open approvals, plus ones answered in the last day (so the answer stays visible).
  const decisions = manager ? (await decisionsFor(supabase, access, "property_supplies", id))
    .filter((d) => d.status === "open" || (d.answeredAt && d.answeredAt > dayAgo())) : [];
  const low = (items ?? []).filter((i) => i.on_hand <= i.reorder_at);

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/properties", label: "Properties" }} eyebrow={property.name} title="Supplies"
        description="What this property keeps on hand. Counts at or below the reorder point add the item to this property's own draft order." />
      <PropertyTabs id={id} manager={manager} />

      {decisions.length ? <div className="mb-5 space-y-3">{decisions.map((d) => <DecisionCard key={d.id} d={d} />)}</div> : null}

      {manager && active.length ? (
        <div className="mb-5 space-y-4">
          {active.map((o) => (
            <Card key={o.id} title={<span className="flex items-center gap-2">Supply order <Badge tone={ORDER_TONE[o.status]}>{o.status}</Badge></span>}
              description="Nothing is sent from the app. Once approved, copy the list into your supplier's site, then mark it ordered and received."
              tone={o.status === "draft" ? "warn" : "default"} testId={`order-${o.status}`}>
              <ul className="mb-3 space-y-1 text-sm">{lines(o).map((l) => <li key={l.id}><strong>{l.quantity}</strong> {l.unit} · {l.name}</li>)}</ul>
              {o.status !== "draft" ? (
                <textarea readOnly rows={Math.min(8, lines(o).length + 1)} aria-label="Shopping list to copy" data-testid="order-copy"
                  className="mb-3 w-full rounded-brand border border-line bg-subtle p-3 font-mono text-[13px]"
                  value={`${property.name} supply order\n${lines(o).map((l) => `${l.quantity} ${l.unit} ${l.name}`).join("\n")}`} />
              ) : null}
              <div className="flex flex-wrap gap-2">
                {o.status === "approved" ? <StatusButton orderId={o.id} propertyId={id} status="ordered" label="Mark ordered" /> : null}
                {o.status === "ordered" ? <StatusButton orderId={o.id} propertyId={id} status="received" label="Mark received (adds to stock)" /> : null}
                {o.status !== "ordered" ? <StatusButton orderId={o.id} propertyId={id} status="cancelled" label="Cancel order" secondary /> : null}
              </div>
            </Card>
          ))}
        </div>
      ) : null}
      {low.length && !manager ? <div className="mb-4"><Notice tone="warn">{low.length} {low.length === 1 ? "item is" : "items are"} low. Your manager will see it on the order.</Notice></div> : null}

      <Card title="Stock" padded={false}>
        {(items ?? []).length ? (
          <div className="overflow-x-auto border-t border-line">
            <table className="data" data-testid="supply-items">
              <thead><tr><th>Item</th><th>Where</th>{hotel ? <th>Used per clean</th> : null}<th className="text-right">Par</th><th className="text-right">Reorder at</th><th>On hand</th></tr></thead>
              <tbody>
                {(items ?? []).map((i) => (
                  <tr key={i.id} data-testid={`supply-${i.name}`}>
                    <td><span className="font-semibold">{i.name}</span> <span className="text-muted">({i.unit})</span>{i.on_hand <= i.reorder_at ? <Badge tone="bad" className="ml-2">low</Badge> : null}
                      {i.source ? <span className="block text-xs text-muted">{i.source}</span> : null}
                      {manager ? (
                        <details className="mt-1"><summary className="cursor-pointer text-xs font-semibold text-accent">Edit</summary>
                          <div className="mt-2 w-[min(42rem,80vw)]"><SupplyItemForm propertyId={id} hotel={hotel} zones={zones ?? []} values={i} /></div>
                        </details>
                      ) : null}</td>
                    <td className="text-sm text-muted">{[i.zone_id ? zoneName.get(i.zone_id) : null, i.storage_spot].filter(Boolean).join(" · ") || "—"}</td>
                    {hotel ? <td className="text-sm" data-testid={`usage-${i.name}`}>{Number(i.per_departure) || Number(i.per_stayover) ? `${Number(i.per_departure)} checkout · ${Number(i.per_stayover)} stayover` : <span className="text-muted">—</span>}</td> : null}
                    <td className="text-right">{i.par_level}</td>
                    <td className="text-right">{i.reorder_at}</td>
                    <td>
                      <ActionForm action={countSupply} submitLabel="Count" className="flex items-center gap-2 !space-y-0">
                        <input type="hidden" name="id" value={i.id} /><input type="hidden" name="property_id" value={id} />
                        <Input name="on_hand" type="number" min={0} max={100000} defaultValue={i.on_hand} aria-label={`On hand: ${i.name}`} className="!min-h-9 w-20" />
                      </ActionForm>
                      {i.counted_at ? <span className="text-xs text-muted">counted {new Date(i.counted_at).toLocaleDateString()}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="p-5"><EmptyState title="No supplies listed yet" /></div>}
      </Card>

      {manager && property.status === "active" ? (
        <Card title="Add an item" tone="cream" className="mt-5 max-w-3xl">
          <SupplyItemForm propertyId={id} hotel={hotel} zones={zones ?? []} testId="supply-item-form" />
        </Card>
      ) : null}

      {history.length ? (
        <Card title="Past orders" className="mt-5" padded={false}>
          <ul className="divide-y divide-line border-t border-line text-sm">
            {history.map((o) => (
              <li key={o.id} className="flex flex-wrap justify-between gap-2 px-5 py-3">
                <span>{new Date(o.created_at).toLocaleDateString()} · {lines(o).length || (o.supply_order_lines ?? []).length} items</span>
                <Badge tone={ORDER_TONE[o.status]}>{o.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </AppShell>
  );
}

function StatusButton({ orderId, propertyId, status, label, secondary }: { orderId: string; propertyId: string; status: string; label: string; secondary?: boolean }) {
  return (
    <ActionForm action={setOrderStatus} submitLabel={label} variant={secondary ? "secondary" : "primary"} className="!space-y-0">
      <input type="hidden" name="order_id" value={orderId} /><input type="hidden" name="property_id" value={propertyId} /><input type="hidden" name="status" value={status} />
    </ActionForm>
  );
}

interface ItemValues { id?: string; name?: string; unit?: string; storage_spot?: string | null; par_level?: number; reorder_at?: number; source?: string | null;
  category?: string; zone_id?: string | null; per_departure?: number | string; per_stayover?: number | string; cost_each?: number | string | null }

/** Add or edit a supply item. Hotels also set the storage closet and what each clean uses (stock then counts down by itself). */
function SupplyItemForm({ propertyId, hotel, zones, values = {}, testId }: { propertyId: string; hotel: boolean; zones: { id: string; name: string }[]; values?: ItemValues; testId?: string }) {
  return (
    <ActionForm action={saveSupplyItem} submitLabel={values.id ? "Save" : "Add item"} testId={testId}>
      <input type="hidden" name="property_id" value={propertyId} />
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Item" className="sm:col-span-2"><Input name="name" required maxLength={120} placeholder="e.g. Toilet paper" defaultValue={values.name ?? ""} /></Field>
        <Field label="Unit"><Input name="unit" defaultValue={values.unit ?? "each"} maxLength={40} /></Field>
        <Field label="Kind"><Select name="category" defaultValue={values.category ?? "other"} className="w-full">
          <option value="amenity">Guest amenity</option><option value="linen">Linen</option><option value="paper">Paper</option><option value="cleaning">Cleaning</option><option value="parts">Maintenance part</option><option value="other">Other</option></Select></Field>
        {hotel && zones.length ? <Field label="Storage closet"><Select name="zone_id" defaultValue={values.zone_id ?? ""} className="w-full"><option value="">None</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</Select></Field> : null}
        <Field label="Where it's kept"><Input name="storage_spot" maxLength={120} defaultValue={values.storage_spot ?? ""} /></Field>
        <Field label="Par level" hint="How many to keep."><Input name="par_level" type="number" min={0} required defaultValue={values.par_level ?? ""} /></Field>
        <Field label="Reorder at" hint="Order when this low."><Input name="reorder_at" type="number" min={0} required defaultValue={values.reorder_at ?? ""} /></Field>
        {hotel ? (
          <>
            <Field label="Used per checkout clean" hint="Fractions are fine (0.5 = one every 2 rooms)."><Input name="per_departure" type="number" min={0} max={1000} step={0.05} defaultValue={String(values.per_departure ?? 0)} /></Field>
            <Field label="Used per stayover"><Input name="per_stayover" type="number" min={0} max={1000} step={0.05} defaultValue={String(values.per_stayover ?? 0)} /></Field>
          </>
        ) : null}
        <Field label="Cost each ($)"><Input name="cost_each" type="number" min={0} step={0.01} defaultValue={values.cost_each === null || values.cost_each === undefined ? "" : String(values.cost_each)} /></Field>
        <Field label="Usually bought at" className="sm:col-span-2"><Input name="source" maxLength={300} placeholder="Store name or link" defaultValue={values.source ?? ""} /></Field>
      </div>
    </ActionForm>
  );
}
