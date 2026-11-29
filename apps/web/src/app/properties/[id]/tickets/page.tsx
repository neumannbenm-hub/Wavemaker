import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { PropertyTabs } from "@/components/property-tabs";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { isManager, requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PRIORITY_TONE, TICKET_STATUS_TONE } from "@/lib/ticket-ui";

export default async function PropertyTicketsPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: property } = await supabase.from("properties").select("id, name").eq("id", id).maybeSingle();
  if (!property) notFound();
  const { data: tickets } = await supabase.from("items").select("id, title, status, priority, created_at").eq("type", "ticket").eq("property_id", id)
    .is("archived_at", null).order("created_at", { ascending: false }).limit(100);
  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/properties", label: "Properties" }} eyebrow={property.name} title="Tickets"
        actions={<LinkButton href={`/tickets/new?property=${id}`}>New ticket</LinkButton>} />
      <PropertyTabs id={id} manager={isManager(access)} />
      <Card padded={false}>
        {(tickets ?? []).length ? (
          <ul className="divide-y divide-line">
            {(tickets ?? []).map((t) => (
              <li key={t.id}><Link href={`/tickets/${t.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-subtle">
                <span className="font-semibold">{t.title}<span className="block text-sm font-normal text-muted">{new Date(t.created_at).toLocaleDateString()}</span></span>
                <span className="flex gap-1.5"><Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge><Badge tone={TICKET_STATUS_TONE[t.status]}>{t.status.replace("_", " ")}</Badge></span>
              </Link></li>
            ))}
          </ul>
        ) : <div className="p-5"><EmptyState title="No tickets for this property" /></div>}
      </Card>
    </AppShell>
  );
}
