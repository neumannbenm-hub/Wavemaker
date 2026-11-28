import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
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
      <PageHeader title="Properties" description={`${(properties ?? []).filter((p) => p.status !== "archived").length} active`}
        actions={access.is_owner ? <LinkButton href="/properties/new" data-testid="add-property">Add property</LinkButton> : null} />
      <div className="space-y-5">
        {[...groups.entries()].map(([group, list]) => (
          <Card key={group} title={group} description={`${(list ?? []).length} ${(list ?? []).length === 1 ? "property" : "properties"}`} padded={false}>
            <ul className="divide-y divide-line border-t border-line" data-testid="property-list">
              {(list ?? []).map((p) => (
                <li key={p.id}>
                  <Link href={`/properties/${p.id}`} className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 transition hover:bg-subtle ${p.status === "archived" ? "opacity-70" : ""}`}>
                    <span className="font-semibold">{p.name}</span>
                    <span className="flex items-center gap-2 text-sm text-muted">
                      {p.address}
                      {p.status === "archived" ? <Badge tone="warn">Archived</Badge> : null}
                      <span aria-hidden className="text-muted">›</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
        {(properties ?? []).length === 0 ? <EmptyState title="No properties yet" /> : null}
      </div>
    </AppShell>
  );
}
