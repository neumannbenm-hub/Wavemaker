import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NewJobForm } from "./new-job-form";

export default async function NewJobPage() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const { data: properties } = await supabase.from("properties").select("id, name, business_unit").eq("status", "active").order("name");
  return (
    <AppShell access={access}>
      <h1 className="mb-1 text-2xl font-semibold">New job</h1>
      <p className="mb-4 text-sm text-[var(--muted)]">Turnovers are created automatically from bookings. Use this for inspections, maintenance, winterization and seasonal projects. Pick several properties to create the same job at each; you&apos;ll confirm the list first.</p>
      <Card><NewJobForm properties={(properties ?? []).map((p) => ({ id: p.id, name: p.name }))} /></Card>
    </AppShell>
  );
}
