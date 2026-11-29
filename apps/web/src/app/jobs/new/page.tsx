import { AppShell } from "@/components/app-shell";
import { Card, PageHeader } from "@/components/ui";
import { loadCategories } from "@/lib/server/categories";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NewJobForm } from "./new-job-form";

export default async function NewJobPage() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const [{ data: properties }, categories] = await Promise.all([
    supabase.from("properties").select("id, name, business_unit").eq("status", "active").order("name"),
    loadCategories(supabase),
  ]);
  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/schedule", label: "Schedule" }} title="New job"
        description="Turnovers are created automatically from bookings. Use this for any other work. Pick several properties to create the same job at each; you'll confirm the list first." />
      <Card><NewJobForm properties={(properties ?? []).map((p) => ({ id: p.id, name: p.name }))}
        categories={categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug, minutes: c.default_minutes, skill: c.skill }))} /></Card>
    </AppShell>
  );
}
