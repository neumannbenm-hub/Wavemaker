"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/action-form";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const g = (f: FormData, k: string) => (f.get(k) ?? "") as string;
const refresh = (propertyId: string) => { revalidatePath(`/properties/${propertyId}/supplies`); revalidatePath("/supplies"); };

const Item = z.object({
  id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  property_id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  unit: z.string().trim().min(1).max(40),
  par_level: z.coerce.number().int().min(0).max(100000),
  reorder_at: z.coerce.number().int().min(0).max(100000),
  storage_spot: z.string().trim().max(120).transform((v) => v || null),
  source: z.string().trim().max(300).transform((v) => v || null),
  category: z.enum(["linen", "amenity", "cleaning", "paper", "parts", "other"]),
  zone_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  per_departure: z.coerce.number().min(0).max(1000),
  per_stayover: z.coerce.number().min(0).max(1000),
  cost_each: z.union([z.coerce.number().min(0).max(100000), z.literal("")]).transform((v) => (v === "" ? null : Math.round(v * 100) / 100)),
}).refine((v) => v.reorder_at <= v.par_level, { message: "Reorder point must be at or below the par level." });

/** Add or edit a supply item for one property (managers). */
export async function saveSupplyItem(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = Item.safeParse({ id: g(f, "id"), property_id: g(f, "property_id"), name: g(f, "name"), unit: g(f, "unit") || "each",
    par_level: g(f, "par_level"), reorder_at: g(f, "reorder_at"), storage_spot: g(f, "storage_spot"), source: g(f, "source"),
    category: g(f, "category") || "other", zone_id: g(f, "zone_id"), per_departure: g(f, "per_departure") || "0", per_stayover: g(f, "per_stayover") || "0", cost_each: g(f, "cost_each") });
  if (!p.success) return { status: "error", message: p.error.issues[0]?.message.startsWith("Reorder") ? p.error.issues[0].message : "Check the name, par level and reorder point." };
  const supabase = await createSupabaseServerClient();
  const { id, ...row } = p.data;
  const { error } = id ? await supabase.from("supply_items").update(row).eq("id", id) : await supabase.from("supply_items").insert(row);
  if (error) return { status: "error", message: error.code === "23505" ? "That item is already on the list." : error.code === "23514" ? error.message : "Only managers of this property can change the list." };
  await supabase.rpc("refresh_supply_order", { p_property: p.data.property_id });
  refresh(p.data.property_id);
  return { status: "ok", message: id ? "Saved." : "Item added." };
}

/** Record how many are on hand (anyone working at the property). A low count drafts an order. */
export async function countSupply(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({ id: z.uuid(), property_id: z.uuid(), on_hand: z.coerce.number().int().min(0).max(100000) })
    .safeParse({ id: g(f, "id"), property_id: g(f, "property_id"), on_hand: g(f, "on_hand") });
  if (!p.success) return { status: "error", message: "Enter a whole number." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("count_supply", { p_item: p.data.id, p_on_hand: p.data.on_hand });
  if (error) return { status: "error", message: error.code === "42501" ? "You don't work at this property." : "Could not save the count." };
  refresh(p.data.property_id);
  return { status: "ok", message: "Counted." };
}

/** Approve, mark ordered, mark received (adds to stock) or cancel. Managers of the property. */
export async function setOrderStatus(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({ order_id: z.uuid(), property_id: z.uuid(), status: z.enum(["approved", "ordered", "received", "cancelled"]) })
    .safeParse({ order_id: g(f, "order_id"), property_id: g(f, "property_id"), status: g(f, "status") });
  if (!p.success) return { status: "error", message: "Unknown order." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_supply_order_status", { p_order: p.data.order_id, p_status: p.data.status });
  if (error) return { status: "error", message: error.code === "42501" ? "Managers of this property only." : error.message };
  if (p.data.status === "cancelled" || p.data.status === "approved") {
    const { data: open } = await supabase.from("decisions").select("id").eq("dedupe_key", `supply_order:${p.data.order_id}`).eq("status", "open");
    for (const d of open ?? []) await supabase.rpc("cancel_decision", { p_decision: d.id, p_reason: `Order ${p.data.status} on the supply page.` });
  }
  refresh(p.data.property_id);
  return { status: "ok", message: { approved: "Approved.", ordered: "Marked as ordered.", received: "Received: stock updated.", cancelled: "Cancelled." }[p.data.status] };
}
