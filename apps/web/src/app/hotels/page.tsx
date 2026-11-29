import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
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
                <li key={h.id}><Link href={`/hotels/${h.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 hover:bg-subtle">
                  <span className="font-semibold">{h.name}<span className="block text-sm font-normal capitalize text-muted">{h.pms_system ?? "no booking system"} · {rooms.length} rooms</span></span>
                  <Badge tone={ready === rooms.length && rooms.length ? "good" : "warn"}>{ready}/{rooms.length} ready</Badge>
                </Link></li>
              );
            })}
          </ul>
        ) : <div className="p-5"><EmptyState title="No hotels you can see" /></div>}
      </Card>
    </AppShell>
  );
}
