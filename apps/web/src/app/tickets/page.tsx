import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { CategoryBadge } from "@/components/category-badge";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Segmented, Select } from "@/components/ui";
import { PRIORITY_TONE, TICKET_STATUS_TONE } from "@/lib/ticket-ui";
import { requireAccess } from "@/lib/access";
import { loadCategories } from "@/lib/server/categories";
import { createSupabaseServerClient } from "@/lib/supabase/server";


const days = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400_000));

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ show?: string; property?: string; category?: string }> }) {
  const access = await requireAccess();
  const sp = await searchParams;
  const show = sp.show === "done" ? "done" : sp.show === "all" ? "all" : "open";
  const supabase = await createSupabaseServerClient();
  let q = supabase.from("items")
    .select("id, title, status, priority, created_at, due_at, cost, property_id, category_id, properties(name), people:owner_person_id(full_name), vendors(name)")
    .eq("type", "ticket").is("archived_at", null).order("created_at", { ascending: false }).limit(300);
  if (show === "open") q = q.in("status", ["open", "in_progress", "waiting"]);
  if (show === "done") q = q.in("status", ["done", "cancelled"]);
  if (/^[0-9a-f-]{36}$/.test(sp.property ?? "")) q = q.eq("property_id", sp.property!);
  if (/^[0-9a-f-]{36}$/.test(sp.category ?? "")) q = q.eq("category_id", sp.category!);
  const [{ data: tickets }, categories, { data: properties }] = await Promise.all([
    q, loadCategories(supabase), supabase.from("properties").select("id, name").order("name"),
  ]);
  const cat = new Map(categories.map((c) => [c.id, c]));
  const rank = { urgent: 0, high: 1, normal: 2, low: 3 } as Record<string, number>;
  const rows = [...(tickets ?? [])].sort((a, b) => (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9));
  const link = (patch: Record<string, string>) => `/tickets?${new URLSearchParams({ show, ...(sp.property ? { property: sp.property } : {}), ...(sp.category ? { category: sp.category } : {}), ...patch })}`;

  return (
    <AppShell access={access}>
      <PageHeader title="Tickets" description="Things to fix or follow up at each property. Problems reported from a job land here too."
        actions={<LinkButton href="/tickets/new">New ticket</LinkButton>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented label="Show" items={[
          { href: link({ show: "open" }), label: "Open", active: show === "open" },
          { href: link({ show: "done" }), label: "Done", active: show === "done" },
          { href: link({ show: "all" }), label: "All", active: show === "all" },
        ]} />
        <form action="/tickets" className="flex flex-wrap items-center gap-2 text-sm lg:ml-auto">
          <input type="hidden" name="show" value={show} />
          <Select name="property" defaultValue={sp.property ?? ""} aria-label="Property" className="min-h-9 text-sm">
            <option value="">All properties</option>{(properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select name="category" defaultValue={sp.category ?? ""} aria-label="Category" className="min-h-9 text-sm">
            <option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <button className="min-h-9 rounded-brand px-3 font-semibold text-accent hover:bg-accent-soft" type="submit">Filter</button>
        </form>
      </div>
      <Card padded={false}>
        {rows.length ? (
          <ul className="divide-y divide-line" data-testid="tickets">
            {rows.map((t) => {
              const p = Array.isArray(t.properties) ? t.properties[0] : t.properties;
              const who = (Array.isArray(t.people) ? t.people[0] : t.people)?.full_name ?? (Array.isArray(t.vendors) ? t.vendors[0] : t.vendors)?.name;
              const c = t.category_id ? cat.get(t.category_id) : null;
              return (
                <li key={t.id}>
                  <Link href={`/tickets/${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 hover:bg-subtle">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{t.title}</span>
                      <span className="block text-sm text-muted">{p?.name}{who ? ` · ${who}` : " · unassigned"} · {days(t.created_at)}d old</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {c ? <CategoryBadge name={c.name} color={c.color} /> : null}
                      <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge>
                      <Badge tone={TICKET_STATUS_TONE[t.status]}>{t.status.replace("_", " ")}</Badge>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <div className="p-5"><EmptyState title={show === "open" ? "No open tickets" : "No tickets"} /></div>}
      </Card>
    </AppShell>
  );
}
