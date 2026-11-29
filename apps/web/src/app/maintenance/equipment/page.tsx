import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { requireMaintenance } from "@/lib/access";
import { maintenancePickers } from "@/lib/server/maintenance";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ASSET_STATUS, ASSET_TONE, fmtDate, KIND_LABEL, one } from "@/lib/maintenance-ui";
import { isoFromNow } from "@/lib/when";
import { MaintenanceTabs } from "../tabs";
import { AssetForm } from "./asset-form";

type Named = { name: string } | { name: string }[] | null;

export default async function EquipmentPage() {
  const access = await requireMaintenance();
  const supabase = await createSupabaseServerClient();
  const [{ data: assets }, pick] = await Promise.all([
    supabase.from("assets").select("id, name, kind, location, status, warranty_until, make, model, properties(name), units(name)").is("archived_at", null).order("name").limit(1000),
    maintenancePickers(supabase),
  ]);
  const today = isoFromNow(0).slice(0, 10);
  const soon = isoFromNow(60).slice(0, 10);
  const byProperty = new Map<string, NonNullable<typeof assets>>();
  for (const a of assets ?? []) {
    const k = one(a.properties as Named)?.name ?? "";
    byProperty.set(k, [...(byProperty.get(k) ?? []), a]);
  }

  return (
    <AppShell access={access}>
      <PageHeader title="Equipment" description="What's installed at each property, with warranty and service vendor. Each piece keeps its repair history."
        actions={<MaintenanceTabs active="equipment" />} />
      <div className="space-y-5" data-testid="equipment-list">
        {[...byProperty.entries()].sort().map(([prop, list]) => (
          <Card key={prop} title={prop} padded={false}>
            <ul className="divide-y divide-line border-t border-line">
              {list.map((a) => {
                const room = one(a.units as Named)?.name;
                return (
                  <li key={a.id}>
                    <Link href={`/maintenance/equipment/${a.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-subtle">
                      <span><span className="font-semibold">{a.name}</span>
                        <span className="block text-sm text-muted">{KIND_LABEL[a.kind] ?? a.kind}{room ? ` · ${/^\d/.test(room) ? `Room ${room}` : room}` : ""}{a.location ? ` · ${a.location}` : ""}{a.make ? ` · ${[a.make, a.model].filter(Boolean).join(" ")}` : ""}</span></span>
                      <span className="flex gap-1.5">
                        {a.warranty_until && a.warranty_until >= today && a.warranty_until <= soon ? <Badge tone="warn">warranty ends {fmtDate(a.warranty_until)}</Badge> : null}
                        {a.warranty_until && a.warranty_until >= today && a.warranty_until > soon ? <Badge tone="info">under warranty</Badge> : null}
                        <Badge tone={ASSET_TONE[a.status]}>{ASSET_STATUS[a.status]}</Badge>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
        {!(assets ?? []).length ? <EmptyState title="No equipment yet">Add the things that need servicing: heating and air units, water heaters, appliances, the pool.</EmptyState> : null}
        <Card title="Add equipment" tone="cream">
          <AssetForm properties={pick.properties} rooms={pick.rooms} vendors={pick.vendors} testId="add-equipment" />
        </Card>
      </div>
    </AppShell>
  );
}
