import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@bg/db";

export interface Category { id: string; slug: string; name: string; color: string; skill: string | null; default_minutes: number | null; sort: number; project_clock: boolean }

/** Active work categories, in their display order. */
export async function loadCategories(supabase: SupabaseClient<Database>): Promise<Category[]> {
  const { data } = await supabase.from("work_categories").select("id, slug, name, color, skill, default_minutes, sort, project_clock")
    .is("archived_at", null).order("sort").order("name");
  return data ?? [];
}

/** The system job type a category creates when a job is added by hand (same rule as the database). */
export function kindForCategory(slug: string): "inspection" | "maintenance" | "seasonal" | "other" {
  return slug === "inspection" || slug === "maintenance" || slug === "seasonal" ? slug : "other";
}
