"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireOwner } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const Category = z.object({
  id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  name: z.string().trim().min(1).max(60),
  color: z.enum(["slate", "blue", "green", "amber", "red", "violet"]),
  skill: z.string().trim().toLowerCase().max(40).regex(/^[a-z0-9_ ]*$/).transform((v) => v || null),
  default_minutes: z.union([z.coerce.number().int().min(5).max(1440), z.literal("")]).transform((v) => (v === "" ? null : v)),
  sort: z.coerce.number().int().min(0).max(1000),
  project_clock: z.boolean(),
});

const slugify = (name: string) => name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "category";

/** Add or edit a work category (Owner only; the database checks too). */
export async function saveCategory(_p: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const g = (k: string) => (f.get(k) ?? "") as string;
  const p = Category.safeParse({ id: g("id"), name: g("name"), color: g("color") || "slate", skill: g("skill"), default_minutes: g("default_minutes"), sort: g("sort") || "100", project_clock: f.get("project_clock") === "yes" });
  if (!p.success) return { status: "error", message: "Check the name, the skill (letters and numbers only) and the minutes (5–1440)." };
  const supabase = await createSupabaseServerClient();
  const { id, ...row } = p.data;
  const { error } = id
    ? await supabase.from("work_categories").update(row).eq("id", id)
    : await supabase.from("work_categories").insert({ ...row, slug: slugify(row.name) });
  if (error) return { status: "error", message: error.code === "23505" ? "A category with that name already exists." : "Could not save." };
  revalidatePath("/settings/categories");
  return { status: "ok", message: id ? "Saved." : "Category added." };
}

/** Retire a category: it disappears from pickers; existing jobs keep it. Never deleted. */
export async function retireCategory(f: FormData) {
  const access = await requireOwner();
  const id = z.uuid().safeParse(f.get("id"));
  if (!id.success) return;
  const supabase = await createSupabaseServerClient();
  const { data: c } = await supabase.from("work_categories").select("slug").eq("id", id.data).single();
  if (!c || c.slug === "cleaning" || c.slug === "other") return; // turnovers and the catch-all need these
  await supabase.from("work_categories").update({ archived_at: new Date().toISOString(), archived_by: access.person_id }).eq("id", id.data);
  revalidatePath("/settings/categories");
}
