import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, LinkButton, PageHeader } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function PeoplePage() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const { data: people } = await supabase.from("people").select("id, full_name, employment_type, skills, active, user_id, memberships(role)").is("archived_at", null).order("full_name");
  return (
    <AppShell access={access}>
      <PageHeader title="People" description="Staff and contractors, their skills and availability."
        actions={access.is_owner ? <LinkButton href="/people/new">Add person</LinkButton> : null} />
      <Card padded={false}>
        <ul className="divide-y divide-line" data-testid="people-list">
          {(people ?? []).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
              <Link className="flex items-center gap-3 font-semibold hover:underline" href={`/people/${p.id}`}>
                <span aria-hidden className="grid size-9 place-items-center rounded-full bg-cream font-display text-sm text-slate dark:bg-subtle dark:text-fg">{p.full_name.split(" ").map((w: string) => w[0]).slice(0, 2).join("")}</span>
                {p.full_name}
              </Link>
              <span className="flex flex-wrap gap-1">
                {[...new Set((p.memberships ?? []).map((m: { role: string }) => m.role))].map((r) => <Badge key={r} tone="info">{r.replace("_", " ")}</Badge>)}
                {p.employment_type ? <Badge>{p.employment_type}</Badge> : null}
                {access.is_owner && !p.user_id ? <Badge tone="warn">Not signed in yet</Badge> : null}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </AppShell>
  );
}
