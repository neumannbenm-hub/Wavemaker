import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { PropertyTabs } from "@/components/property-tabs";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { CLAIM_TONE, deadlineBadge, money } from "@/lib/claim-ui";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function PropertyClaimsPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: property } = await supabase.from("properties").select("id, name").eq("id", id).maybeSingle();
  if (!property) notFound();
  const { data: claims } = await supabase.from("claims").select("id, title, platform, amount, status, deadline_on").eq("property_id", id)
    .is("archived_at", null).order("created_at", { ascending: false }).limit(100);
  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/properties", label: "Properties" }} eyebrow={property.name} title="Claims"
        actions={<LinkButton href={`/claims/new?property=${id}`}>New claim</LinkButton>} />
      <PropertyTabs id={id} manager />
      <Card padded={false}>
        {(claims ?? []).length ? (
          <ul className="divide-y divide-line">
            {(claims ?? []).map((c) => (
              <li key={c.id}><Link href={`/claims/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-subtle">
                <span className="font-semibold">{c.title}<span className="block text-sm font-normal capitalize text-muted">{c.platform} · {money(Number(c.amount))}</span></span>
                <span className="flex gap-1.5">{["draft", "ready", "approved"].includes(c.status) ? deadlineBadge(c.deadline_on) : null}<Badge tone={CLAIM_TONE[c.status]}>{c.status}</Badge></span>
              </Link></li>
            ))}
          </ul>
        ) : <div className="p-5"><EmptyState title="No claims for this property" /></div>}
      </Card>
    </AppShell>
  );
}
