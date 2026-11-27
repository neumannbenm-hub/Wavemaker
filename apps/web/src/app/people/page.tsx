import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function PeoplePage() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const { data: people } = await supabase.from("people").select("id, full_name, employment_type, skills, active, memberships(role)").is("archived_at", null).order("full_name");
  return (
    <AppShell access={access}>
      <h1 className="mb-4 text-2xl font-semibold">People</h1>
      <Card>
        <ul className="divide-y divide-[var(--border)]" data-testid="people-list">
          {(people ?? []).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <Link className="font-medium underline-offset-2 hover:underline" href={`/people/${p.id}`}>{p.full_name}</Link>
              <span className="flex flex-wrap gap-1">
                {[...new Set((p.memberships ?? []).map((m: { role: string }) => m.role))].map((r) => <Badge key={r}>{r.replace("_", " ")}</Badge>)}
                {p.employment_type ? <Badge>{p.employment_type}</Badge> : null}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </AppShell>
  );
}
