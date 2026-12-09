import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { Icon } from "@/components/shell/icons";
import { ProgressBar } from "@/components/staff-ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function HotelsPage() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const { data: hotels } = await supabase.from("properties").select("id, name, pms_system, units(hk_status, archived_at)").eq("business_unit", "hotel").eq("status", "active").order("name");
  return (
    <AppShell access={access}>
      <PageHeader title="Hotels" description="Room boards for each hotel. The Warren is the pilot." />
      <Card padded={false}>
        {(hotels ?? []).length ? (
          <ul className="divide-y divide-line" data-testid="hotels">
            {(hotels ?? []).map((h) => {
              const rooms = (h.units ?? []).filter((u) => !u.archived_at);
              const ready = rooms.filter((u) => u.hk_status === "clean" || u.hk_status === "inspected").length;
              return (
                <li key={h.id}><Link href={`/hotels/${h.id}`} className="flex items-center gap-4 px-5 py-4 hover:bg-subtle/60">
                  <span className="grid size-11 shrink-0 place-items-center rounded-brand bg-violet-soft text-violet" aria-hidden><Icon name="hotels" className="size-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{h.name}<span className="block text-sm font-normal capitalize text-muted">{h.pms_system ?? "no booking system"} · {rooms.length} rooms</span></span>
                      <Badge tone={ready === rooms.length && rooms.length ? "good" : "warn"}>{ready}/{rooms.length} ready</Badge>
                    </span>
                    <ProgressBar done={ready} total={rooms.length} className="mt-2 h-1.5" label={`${h.name}: rooms ready`} />
                  </span>
                  <Icon name="chevron" className="size-4 shrink-0 text-muted" />
                </Link></li>
              );
            })}
          </ul>
        ) : <div className="p-5"><EmptyState title="No hotels you can see" /></div>}
      </Card>
    </AppShell>
  );
}
