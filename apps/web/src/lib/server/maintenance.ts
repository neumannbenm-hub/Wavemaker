import type { createSupabaseServerClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;
export interface Option { value: string; label: string }

/** Pickers for maintenance forms. Room and equipment values are "propertyId:id" so one list covers every property. */
export async function maintenancePickers(supabase: Db, opts: { people?: boolean } = {}) {
  const [{ data: props }, { data: units }, { data: assets }, { data: vendors }, { data: people }] = await Promise.all([
    supabase.from("properties").select("id, name").is("archived_at", null).order("name"),
    supabase.from("units").select("id, name, property_id, properties(name)").is("archived_at", null).order("name"),
    supabase.from("assets").select("id, name, property_id, properties(name)").is("archived_at", null).order("name"),
    supabase.from("vendors").select("id, name").eq("active", true).is("archived_at", null).order("name"),
    opts.people ? supabase.from("people").select("id, full_name").eq("active", true).is("archived_at", null).eq("kind", "human").order("full_name") : Promise.resolve({ data: [] }),
  ]);
  const pname = (p: unknown) => (Array.isArray(p) ? p[0]?.name : (p as { name?: string } | null)?.name) ?? "";
  return {
    properties: (props ?? []).map((p) => ({ value: p.id, label: p.name })),
    rooms: (units ?? []).map((u) => ({ value: `${u.property_id}:${u.id}`, label: `${pname(u.properties)} · ${/^\d/.test(u.name) ? `Room ${u.name}` : u.name}` }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    assets: (assets ?? []).map((a) => ({ value: `${a.property_id}:${a.id}`, label: `${pname(a.properties)} · ${a.name}` })),
    vendors: (vendors ?? []).map((v) => ({ value: v.id, label: v.name })),
    people: (people ?? []).map((p) => ({ value: p.id, label: p.full_name })),
  };
}
