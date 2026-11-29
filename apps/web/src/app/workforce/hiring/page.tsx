import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { setHiringStatus } from "../actions";

const fmt = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");

export default async function HiringPage() {
  const access = await requireManager();
  const supabase = await createSupabaseServerClient();
  const { data: needs } = await supabase.from("hiring_needs")
    .select("id, skill, gap_days, short_minutes, window_start, window_end, reason, source, status, created_at, property_groups(name)")
    .is("archived_at", null).order("status").order("created_at", { ascending: false }).limit(100);
  const open = (needs ?? []).filter((n) => n.status === "suggested");
  const done = (needs ?? []).filter((n) => n.status !== "suggested");
  return (
    <>
      <PageHeader title="Hiring needs" eyebrow="Workforce"
        description="Suggestions from repeated coverage gaps. Hiring is paused: nothing here is posted anywhere. Accept one to keep it on your list." />
      <Card title={`Suggested (${open.length})`} padded={false}>
        {open.length ? (
          <ul className="divide-y divide-line border-t border-line" data-testid="hiring-needs">
            {open.map((n) => {
              const g = Array.isArray(n.property_groups) ? n.property_groups[0] : n.property_groups;
              return (
                <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div>
                    <p className="font-semibold">{g?.name}: more <span className="capitalize">{n.skill}</span> hours</p>
                    <p className="text-sm text-muted">{n.reason}{n.window_start ? ` ${fmt(n.window_start)} – ${fmt(n.window_end)}.` : ""}</p>
                    <Badge className="mt-1">{n.source === "decision" ? "flagged from a decision" : n.source === "coverage" ? "from the forecast" : "added by hand"}</Badge>
                  </div>
                  {access.is_owner ? (
                    <div className="flex gap-2">
                      <form action={setHiringStatus}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="status" value="accepted" /><Button size="sm" type="submit">Accept</Button></form>
                      <form action={setHiringStatus}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="status" value="dismissed" /><Button size="sm" variant="secondary" type="submit">Dismiss</Button></form>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : <div className="p-5"><EmptyState title="No hiring suggestions">They appear when an area is short on several days in the forecast.</EmptyState></div>}
      </Card>
      {done.length ? (
        <Card title="Decided" className="mt-6" padded={false}>
          <ul className="divide-y divide-line border-t border-line text-sm">
            {done.map((n) => {
              const g = Array.isArray(n.property_groups) ? n.property_groups[0] : n.property_groups;
              return <li key={n.id} className="flex justify-between px-5 py-3"><span>{g?.name} · <span className="capitalize">{n.skill}</span></span><Badge tone={n.status === "accepted" ? "good" : "neutral"}>{n.status}</Badge></li>;
            })}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
