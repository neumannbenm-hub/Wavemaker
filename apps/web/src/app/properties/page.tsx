import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function PropertiesPage() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const { data: properties } = await supabase
    .from("properties")
    .select("id, name, business_unit, status, address, group_id, property_groups(name)")
    .order("status")
    .order("name");

  const groups = new Map<string, typeof properties>();
  for (const p of properties ?? []) {
    const g = Array.isArray(p.property_groups) ? p.property_groups[0] : p.property_groups;
    const key = `${p.business_unit === "hotel" ? "Hotels" : "Rentals"}${g?.name ? ` · ${g.name}` : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  return (
    <AppShell access={access}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Properties</h1>
        {access.is_owner ? (
          <Link href="/properties/new" className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white" data-testid="add-property">
            Add property
          </Link>
        ) : null}
      </div>
      <div className="space-y-4">
        {[...groups.entries()].map(([group, list]) => (
          <Card key={group} title={group}>
            <ul className="divide-y divide-[var(--border)]" data-testid="property-list">
              {(list ?? []).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/properties/${p.id}`} className="font-medium underline-offset-2 hover:underline">{p.name}</Link>
                  <span className="flex items-center gap-2 text-sm text-[var(--muted)]">
                    {p.address}
                    {p.status === "archived" ? <Badge tone="warn">Archived</Badge> : null}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
        {(properties ?? []).length === 0 ? <p className="text-sm text-[var(--muted)]">No properties yet.</p> : null}
      </div>
    </AppShell>
  );
}
