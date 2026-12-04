import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, DataList, EmptyState, Input, LinkButton, PageHeader, StatTile } from "@/components/ui";
import { requireMaintenance } from "@/lib/access";
import { maintenancePickers } from "@/lib/server/maintenance";
import { signedUrls } from "@/lib/server/uploads";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ASSET_STATUS, ASSET_TONE, every, fmtDate, KIND_LABEL, money, one, WO_STATUS } from "@/lib/maintenance-ui";
import { TICKET_STATUS_TONE } from "@/lib/ticket-ui";
import { addAssetFile, archiveAsset } from "../../actions";
import { AssetForm } from "../asset-form";

export default async function EquipmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireMaintenance();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: a } = await supabase.from("assets").select("*, properties(name), units(name), vendors(id, name)").eq("id", id).is("archived_at", null).maybeSingle();
  if (!a) notFound();
  const [{ data: orders }, { data: plans }, { data: files }, pick] = await Promise.all([
    supabase.from("items").select("id, title, status, created_at, cost, parts_cost, labor_minutes, pm_plan_id").eq("asset_id", id).eq("type", "work_order").is("archived_at", null).order("created_at", { ascending: false }),
    supabase.from("maintenance_plans").select("id, title, every_count, every_unit, next_due_on, active").eq("asset_id", id).is("archived_at", null),
    supabase.from("attachments").select("id, path, content_type").eq("entity_type", "asset").eq("entity_id", id).is("archived_at", null).order("created_at"),
    maintenancePickers(supabase),
  ]);
  const urls = await signedUrls(supabase, (files ?? []).map((f) => f.path));
  const room = one(a.units as { name: string } | null)?.name;
  const vendor = one(a.vendors as { id: string; name: string } | null);
  const repairs = (orders ?? []).filter((o) => !o.pm_plan_id);
  const woCost = (o: { cost: number | null; parts_cost: number | null }) => Number(o.cost ?? 0) + Number(o.parts_cost ?? 0);
  const spend = (orders ?? []).reduce((s, o) => s + woCost(o), 0);
  const minutes = (orders ?? []).reduce((s, o) => s + Number(o.labor_minutes ?? 0), 0);
  const warrantyOn = a.warranty_until && a.warranty_until >= new Date().toISOString().slice(0, 10);

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/maintenance/equipment", label: "Equipment" }} eyebrow={one(a.properties as { name: string } | null)?.name ?? ""} title={a.name} testId="asset-title"
        description={`${KIND_LABEL[a.kind] ?? a.kind}${room ? ` · ${/^\d/.test(room) ? `Room ${room}` : room}` : ""}${a.location ? ` · ${a.location}` : ""}`}
        actions={<LinkButton href={`/maintenance/new?asset=${a.id}`}>Report a problem</LinkButton>}>
        <div className="flex gap-2" data-testid="asset-status"><Badge tone={ASSET_TONE[a.status]}>{ASSET_STATUS[a.status]}</Badge>{a.warranty_until ? <Badge tone={warrantyOn ? "info" : "neutral"}>{warrantyOn ? `warranty until ${fmtDate(a.warranty_until)}` : `warranty ended ${fmtDate(a.warranty_until)}`}</Badge> : null}</div>
      </PageHeader>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <StatTile label="Repairs" value={repairs.length} />
        <StatTile label="Spent on it" value={money(spend)} testId="asset-spend" />
        <StatTile label="Labor" value={`${Math.round(minutes / 6) / 10} h`} />
      </div>
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card title="Work orders" padded={false} testId="asset-orders">
            {(orders ?? []).length ? (
              <ul className="divide-y divide-line border-t border-line">
                {(orders ?? []).map((o) => (
                  <li key={o.id}><Link href={`/maintenance/${o.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm hover:bg-subtle">
                    <span><span className="font-semibold">{o.title}</span> <span className="text-muted">· {fmtDate(o.created_at)}{woCost(o) > 0 ? ` · ${money(woCost(o))}` : ""}</span></span>
                    <span className="flex gap-1.5">{o.pm_plan_id ? <Badge tone="info">planned</Badge> : null}<Badge tone={TICKET_STATUS_TONE[o.status]}>{WO_STATUS[o.status]}</Badge></span>
                  </Link></li>
                ))}
              </ul>
            ) : <div className="p-5"><EmptyState title="No work orders yet" /></div>}
          </Card>
          <Card title="Schedules" description="Planned upkeep for this equipment." padded={false}>
            {(plans ?? []).length ? (
              <ul className="divide-y divide-line border-t border-line">
                {(plans ?? []).map((p) => <li key={p.id} className="px-5 py-2.5 text-sm"><span className="font-semibold">{p.title}</span> · {every(p.every_count, p.every_unit).toLowerCase()} · next {fmtDate(p.next_due_on)}{p.active ? "" : " · paused"}</li>)}
              </ul>
            ) : <p className="px-5 pb-5 text-sm text-muted">None. <Link className="link" href="/maintenance/schedules">Add a schedule</Link></p>}
          </Card>
          <Card title={`Manuals, photos and warranty papers (${(files ?? []).length})`}>
            <ul className="mb-3 space-y-1 text-sm">{(files ?? []).map((f, n) => urls.get(f.path) ? <li key={f.id}><a className="link" href={urls.get(f.path)} target="_blank" rel="noopener noreferrer">File {n + 1} ({f.content_type === "application/pdf" ? "PDF" : "photo"})</a></li> : null)}</ul>
            <ActionForm action={addAssetFile} submitLabel="Add file">
              <input type="hidden" name="id" value={a.id} />
              <Input name="file" type="file" accept="image/*,application/pdf" required aria-label="Manual, photo or warranty" className="py-1.5" />
            </ActionForm>
          </Card>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <Card title="Facts">
            <DataList items={[
              { label: "Make and model", value: [a.make, a.model].filter(Boolean).join(" ") || "—" },
              { label: "Serial number", value: a.serial_number ?? "—" },
              { label: "Installed", value: fmtDate(a.installed_on) },
              { label: "Service vendor", value: vendor ? <Link className="link" href={`/vendors/${vendor.id}`}>{vendor.name}</Link> : "—" },
            ]} />
          </Card>
          <Card title="Edit" tone="cream">
            <AssetForm values={{ ...a, unit: a.unit_id ? `${a.property_id}:${a.unit_id}` : "" }} properties={pick.properties} rooms={pick.rooms} vendors={pick.vendors} testId="edit-equipment" />
            <form action={archiveAsset} className="mt-3"><input type="hidden" name="id" value={a.id} /><Button type="submit" variant="ghost" size="sm">Retire this equipment</Button></form>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
