import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Segmented } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { CLAIM_TONE, deadlineBadge, money } from "@/lib/claim-ui";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function ClaimsPage({ searchParams }: { searchParams: Promise<{ show?: string; property?: string }> }) {
  const access = await requireManager();
  const sp = await searchParams;
  const show = sp.show === "closed" ? "closed" : "open";
  const supabase = await createSupabaseServerClient();
  let q = supabase.from("claims").select("id, title, platform, amount, outcome_amount, deadline_on, status, created_at, properties(name)")
    .is("archived_at", null).order("deadline_on", { ascending: true, nullsFirst: false }).limit(200);
  q = show === "open" ? q.in("status", ["draft", "ready", "approved", "filed"]) : q.in("status", ["paid", "denied", "closed", "cancelled"]);
  if (/^[0-9a-f-]{36}$/.test(sp.property ?? "")) q = q.eq("property_id", sp.property!);
  const { data: claims } = await q;
  return (
    <AppShell access={access}>
      <PageHeader title="Damage claims" description="Build each claim with evidence, get it approved, then file it with Waivo or Airbnb. Nothing is filed automatically."
        actions={<LinkButton href="/claims/new">New claim</LinkButton>} />
      <div className="mb-4"><Segmented label="Show" items={[
        { href: "/claims?show=open", label: "Open", active: show === "open" },
        { href: "/claims?show=closed", label: "Closed", active: show === "closed" },
      ]} /></div>
      <Card padded={false}>
        {(claims ?? []).length ? (
          <ul className="divide-y divide-line" data-testid="claims">
            {(claims ?? []).map((c) => {
              const p = Array.isArray(c.properties) ? c.properties[0] : c.properties;
              return (
                <li key={c.id}>
                  <Link href={`/claims/${c.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 hover:bg-subtle">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{c.title}</span>
                      <span className="block text-sm text-muted">{p?.name} · <span className="capitalize">{c.platform}</span> · {money(Number(c.amount))}</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {["draft", "ready", "approved"].includes(c.status) ? deadlineBadge(c.deadline_on) : null}
                      <Badge tone={CLAIM_TONE[c.status]}>{c.status}</Badge>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <div className="p-5"><EmptyState title={show === "open" ? "No open claims" : "No closed claims"} /></div>}
      </Card>
    </AppShell>
  );
}
