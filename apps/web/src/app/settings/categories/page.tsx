import { ActionForm } from "@/components/action-form";
import { CATEGORY_COLORS, CategoryBadge } from "@/components/category-badge";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { loadCategories } from "@/lib/server/categories";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { retireCategory, saveCategory } from "./actions";

export default async function CategoriesPage() {
  const supabase = await createSupabaseServerClient();
  const categories = await loadCategories(supabase);
  const { data: counts } = await supabase.from("jobs").select("category_id").is("archived_at", null).neq("status", "cancelled").limit(10000);
  const used = new Map<string, number>();
  for (const j of counts ?? []) if (j.category_id) used.set(j.category_id, (used.get(j.category_id) ?? 0) + 1);

  const fields = (c?: (typeof categories)[number]) => (
    <>
      <input type="hidden" name="id" value={c?.id ?? ""} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input name="name" defaultValue={c?.name ?? ""} required maxLength={60} /></Field>
        <Field label="Color"><Select name="color" defaultValue={c?.color ?? "slate"} className="w-full">{CATEGORY_COLORS.map((x) => <option key={x} value={x}>{x}</option>)}</Select></Field>
        <Field label="Skill needed" hint="People need this skill on their profile, or assigning them shows a conflict. Leave blank for none.">
          <Input name="skill" defaultValue={c?.skill ?? ""} maxLength={40} placeholder="e.g. cleaning" />
        </Field>
        <Field label="Usual length (minutes)" hint="Filled in when you create a job in this category."><Input name="default_minutes" type="number" min={5} max={1440} defaultValue={c?.default_minutes ?? ""} /></Field>
        <Field label="Order in lists"><Input name="sort" type="number" min={0} max={1000} defaultValue={c?.sort ?? 100} /></Field>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="project_clock" value="yes" defaultChecked={c?.project_clock ?? false} className="mt-1" />
        <span><span className="font-semibold">Project clock</span><span className="block text-muted">Staff start and pause a timer on each job or work order of this type, so the time can be charged to the property (rates in Workforce → Time clock).</span></span>
      </label>
    </>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Card title="Work categories" description="Every job belongs to one. Turnovers and hotel room cleans go under Cleaning automatically." className="lg:col-span-3" padded={false}>
        <ul className="divide-y divide-line border-t border-line" data-testid="categories">
          {categories.map((c) => (
            <li key={c.id} className="px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-3"><CategoryBadge name={c.name} color={c.color} />
                  <span className="text-sm text-muted">{c.skill ? `skill: ${c.skill}` : "no skill needed"}{c.default_minutes ? ` · ${c.default_minutes} min` : ""}{c.project_clock ? " · project clock on" : ""} · {used.get(c.id) ?? 0} {(used.get(c.id) ?? 0) === 1 ? "job" : "jobs"}</span></span>
                {c.slug !== "cleaning" && c.slug !== "other" ? (
                  <form action={retireCategory}><input type="hidden" name="id" value={c.id} /><Button variant="ghost" size="sm" type="submit">Retire</Button></form>
                ) : null}
              </div>
              <details className="panel mt-2">
                <summary>Edit {c.name}</summary>
                <ActionForm action={saveCategory} testId={`category-form-${c.slug}`}>{fields(c)}</ActionForm>
              </details>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Add a category" tone="cream" className="lg:col-span-2">
        <ActionForm action={saveCategory} submitLabel="Add category" testId="new-category-form">{fields()}</ActionForm>
        <p className="mt-3 text-xs text-muted">Retired categories stay on past jobs and in reports; they just stop appearing in pickers.</p>
      </Card>
    </div>
  );
}
