import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@bg/db";

type Db = SupabaseClient<Database>;
export interface RequestType { id: string; name: string; name_i18n: Record<string, string>; routes_to: string; due_minutes: number; active: boolean; property_id: string | null; sort: number }

/** A hotel's request types: its own list once it has one, otherwise the general list. */
export async function requestTypes(supabase: Db, propertyId: string, includeInactive = false): Promise<{ types: RequestType[]; own: boolean }> {
  const { data } = await supabase.from("guest_request_types").select("id, name, name_i18n, routes_to, due_minutes, active, property_id, sort")
    .or(`property_id.eq.${propertyId},property_id.is.null`).is("archived_at", null).order("sort").order("name");
  const all = (data ?? []) as RequestType[];
  const own = all.filter((t) => t.property_id === propertyId);
  const list = own.length ? own : all.filter((t) => !t.property_id);
  return { types: includeInactive ? list : list.filter((t) => t.active), own: own.length > 0 };
}

export const typeName = (t: { name: string; name_i18n: unknown } | null | undefined, locale = "en") => {
  if (!t) return "";
  const tr = (t.name_i18n ?? {}) as Record<string, string>;
  return (locale !== "en" && tr[locale]) || t.name;
};
