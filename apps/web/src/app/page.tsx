import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/app-shell";
import { Badge, Card } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function HomePage() {
  const access = await requireAccess();
  const t = await getTranslations();
  const supabase = await createSupabaseServerClient();
  // Row-level security decides which properties come back.
  const { data: properties } = await supabase
    .from("properties")
    .select("id, name, business_unit, status")
    .order("business_unit")
    .order("name");

  return (
    <AppShell access={access}>
      <h1 className="mb-4 text-2xl font-semibold">{t("home.welcome", { name: access.full_name })}</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title={t("home.yourAccess")}>
          <ul className="space-y-2 text-sm" data-testid="memberships">
            {access.memberships.map((m, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Badge>{t(`roles.${m.role}`)}</Badge>
                <span>{m.all_properties ? t("home.allProperties") : (m.property ?? m.property_group)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title={t("home.properties")}>
          {properties && properties.length > 0 ? (
            <ul className="space-y-2 text-sm" data-testid="properties">
              {properties.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2">
                  <span>{p.name}</span>
                  <Badge>{p.business_unit}</Badge>
                  {p.status === "archived" ? <Badge tone="warn">{t("home.archived")}</Badge> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--muted)]">{t("home.noProperties")}</p>
          )}
        </Card>
      </div>
      <p className="mt-6 text-sm text-[var(--muted)]">{t("home.comingNext")}</p>
    </AppShell>
  );
}
