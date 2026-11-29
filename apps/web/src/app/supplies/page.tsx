import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { isManager, requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Every property's supplies at a glance. Orders stay per property (hard rule 5). */
export default async function SuppliesOverview() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const manager = isManager(access);
  const [{ data: items }, { data: orders }, { data: properties }] = await Promise.all([
    supabase.from("supply_items").select("property_id, on_hand, reorder_at").is("archived_at", null),
    manager ? supabase.from("supply_orders").select("property_id, status").in("status", ["draft", "approved", "ordered"]).is("archived_at", null) : Promise.resolve({ data: [] }),
    supabase.from("properties").select("id, name").eq("status", "active").order("name"),
  ]);
  const rows = (properties ?? []).map((p) => {
    const mine = (items ?? []).filter((i) => i.property_id === p.id);
    return { ...p, total: mine.length, low: mine.filter((i) => i.on_hand <= i.reorder_at).length, orders: (orders ?? []).filter((o) => o.property_id === p.id).map((o) => o.status) };
  }).filter((r) => r.total > 0 || r.orders.length > 0);
  return (
    <AppShell access={access}>
      <PageHeader title="Supplies" description="Each property keeps its own stock and its own orders. Open a property to count, approve or receive." />
      <Card padded={false}>
        {rows.length ? (
          <ul className="divide-y divide-line" data-testid="supplies-overview">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/properties/${r.id}/supplies`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-subtle">
                  <span className="font-semibold">{r.name}<span className="block text-sm font-normal text-muted">{r.total} items tracked</span></span>
                  <span className="flex flex-wrap gap-1.5">
                    {r.low ? <Badge tone="bad">{r.low} low</Badge> : <Badge tone="good">stocked</Badge>}
                    {r.orders.map((s, i) => <Badge key={i} tone={s === "draft" ? "warn" : "info"}>order {s === "draft" ? "waiting for approval" : s}</Badge>)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <div className="p-5"><EmptyState title="No supplies tracked yet">Open a property&apos;s Supplies tab to add items.</EmptyState></div>}
      </Card>
    </AppShell>
  );
}
