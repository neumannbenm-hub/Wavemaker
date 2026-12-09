"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertNoAccessCodes, AccessCodeRejectedError } from "@bg/core";
import { requireAccess, requireOwner } from "@/lib/access";
import { BASIC_FIELDS, CODE_KINDS, parseBasic } from "@/lib/property-fields";
import type { Database } from "@bg/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type PropertyUpdate = Database["public"]["Tables"]["properties"]["Update"];

// Every action re-checks the role here; the database re-checks with RLS and
// the access-code trigger (hard rules 3 and 9).

export type FormState = { status: "idle" | "ok" | "error"; message?: string };

const Id = z.uuid();
const err = (message: string): FormState => ({ status: "error", message });

function friendly(e: unknown): string {
  if (e instanceof AccessCodeRejectedError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}

// ---------------------------------------------------------------------------
// Add property (Owner only)
// ---------------------------------------------------------------------------
const NewProperty = z.object({
  name: z.string().trim().min(1).max(200),
  business_unit: z.enum(["rental", "hotel"]),
  group_id: z.union([z.uuid(), z.literal("")]),
  new_group: z.string().trim().max(120),
  address: z.string().trim().max(300),
  timezone: z.string().trim().min(3).max(60),
  default_checkin_time: z.string().regex(/^\d{1,2}:\d{2}$/).or(z.literal("")),
  default_checkout_time: z.string().regex(/^\d{1,2}:\d{2}$/).or(z.literal("")),
  pms_system: z.enum(["ownerrez", "cloudbeds", "mews", ""]),
  pms_property_id: z.string().trim().max(100),
});

export async function createProperty(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireOwner();
  const parsed = NewProperty.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return err("Check the name, type and times (times look like 16:00).");
  const p = parsed.data;
  try {
    assertNoAccessCodes(p);
  } catch (e) {
    return err(friendly(e));
  }
  const supabase = await createSupabaseServerClient();

  let groupId: string | null = p.group_id || null;
  if (!groupId && p.new_group) {
    const { data: same } = await supabase.from("property_groups").select("id").eq("name", p.new_group).maybeSingle();
    groupId = same?.id ?? null;
  }
  if (!groupId && p.new_group) {
    const { data: g, error } = await supabase
      .from("property_groups")
      .insert({ name: p.new_group, business_unit: p.business_unit })
      .select("id")
      .single();
    if (error) return err("Could not create the group (is the name already used?).");
    groupId = g.id;
  }

  const { data: created, error } = await supabase
    .from("properties")
    .insert({
      name: p.name,
      business_unit: p.business_unit,
      group_id: groupId,
      address: p.address || null,
      timezone: p.timezone,
      default_checkin_time: p.default_checkin_time || null,
      default_checkout_time: p.default_checkout_time || null,
      pms_system: p.pms_system || null,
      pms_property_id: p.pms_property_id || null,
    })
    .select("id")
    .single();
  if (error || !created) {
    return err(error?.code === "23505" ? "That booking-system listing is already linked to another property." : "Could not create the property.");
  }

  // Start the information page with the standard sections.
  const { data: templates } = await supabase.from("section_templates").select("*").is("archived_at", null);
  if (templates?.length) {
    await supabase.from("property_sections").insert(
      templates.map((t) => ({
        property_id: created.id,
        section_key: t.section_key,
        title: t.title,
        position: t.position,
        audience: t.audience,
        fields: t.default_fields,
        source: "template",
      })),
    );
  }
  revalidatePath("/properties");
  redirect(`/properties/${created.id}?created=1`);
}

// ---------------------------------------------------------------------------
// Edit basics (Owner or GM)
// ---------------------------------------------------------------------------
export async function updateBasics(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const id = Id.safeParse(formData.get("property_id"));
  if (!id.success) return err("Unknown property.");
  const patch: Record<string, unknown> = {};
  try {
    for (const f of BASIC_FIELDS) {
      if (formData.has(f.key)) patch[f.key] = parseBasic(f, formData.get(f.key));
    }
    const aliases = String(formData.get("aliases") ?? "")
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean)
      .slice(0, 10);
    patch.aliases = aliases;
    assertNoAccessCodes(patch);
  } catch (e) {
    return err(friendly(e));
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("properties").update(patch as PropertyUpdate).eq("id", id.data).select("id");
  if (error) return err(error.code === "P0003" ? "That looks like an access code. Codes go in the Access codes section." : "Could not save.");
  if (!data?.length) return err("You can't edit this property.");
  revalidatePath(`/properties/${id.data}`);
  return { status: "ok", message: "Saved." };
}

// ---------------------------------------------------------------------------
// Edit an information section (Owner or GM)
// ---------------------------------------------------------------------------
const SectionInput = z.object({
  section_id: z.uuid(),
  property_id: z.uuid(),
  body_md: z.string().max(20000),
  audience: z.enum(["field", "managers"]),
});

export async function updateSection(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const parsed = SectionInput.safeParse({
    section_id: formData.get("section_id"),
    property_id: formData.get("property_id"),
    body_md: formData.get("body_md") ?? "",
    audience: formData.get("audience"),
  });
  if (!parsed.success) return err("Check the section.");
  const labels = formData.getAll("field_label").map(String);
  const values = formData.getAll("field_value").map(String);
  const fields = labels
    .map((label, i) => ({ label: label.trim().slice(0, 120), value: (values[i] ?? "").trim().slice(0, 2000) }))
    .filter((f) => f.label.length > 0);
  try {
    // Check each row as "label: value" so "Front door code" + "4521" is caught.
    assertNoAccessCodes({ body: parsed.data.body_md, fields: fields.map((f) => `${f.label}: ${f.value}`) });
  } catch (e) {
    return err(friendly(e));
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("property_sections")
    .update({ body_md: parsed.data.body_md, fields, audience: parsed.data.audience })
    .eq("id", parsed.data.section_id)
    .select("id");
  if (error) return err(error.code === "P0003" ? "That looks like an access code. Codes go in the Access codes section." : "Could not save.");
  if (!data?.length) return err("You can't edit this section.");
  revalidatePath(`/properties/${parsed.data.property_id}`);
  return { status: "ok", message: "Saved." };
}

// ---------------------------------------------------------------------------
// Wifi (its own field)
// ---------------------------------------------------------------------------
export async function updateWifi(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const id = Id.safeParse(formData.get("property_id"));
  if (!id.success) return err("Unknown property.");
  const network = String(formData.get("wifi_network") ?? "").trim().slice(0, 100);
  const password = String(formData.get("wifi_password") ?? "").slice(0, 200);
  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase.from("property_access_info").select("id").eq("property_id", id.data).maybeSingle();
  const row: { wifi_network: string | null; wifi_password?: string | null } = { wifi_network: network || null };
  if (password) row.wifi_password = password;
  const { error } = existing
    ? await supabase.from("property_access_info").update(row).eq("id", existing.id)
    : await supabase.from("property_access_info").insert({ property_id: id.data, ...row });
  if (error) return err("Could not save wifi (only the Owner or a GM can change it).");
  revalidatePath(`/properties/${id.data}`);
  return { status: "ok", message: "Saved." };
}

// ---------------------------------------------------------------------------
// Access codes (encrypted; hard rule 3)
// ---------------------------------------------------------------------------
const CodeInput = z.object({
  property_id: z.uuid(),
  code_id: z.union([z.uuid(), z.literal("")]),
  kind: z.enum(CODE_KINDS.map(([k]) => k) as [string, ...string[]]),
  label: z.string().trim().min(1).max(120),
  location: z.string().trim().max(200),
  code: z.string().min(1).max(200),
});

export async function saveAccessCode(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const parsed = CodeInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return err("Enter a name and the code.");
  const c = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_access_code", {
    p_property: c.property_id,
    p_kind: c.kind,
    p_label: c.label,
    p_code: c.code,
    p_location: c.location,
    p_code_id: c.code_id || undefined,
  });
  if (error) return err(error.code === "42501" ? "Only the Owner or a GM can set codes." : "Could not save the code.");
  revalidatePath(`/properties/${c.property_id}`);
  return { status: "ok", message: "Saved and encrypted." };
}

/** Returns the code to the person who asked, and logs the reveal (in the database). */
export async function revealAccessCode(codeId: string): Promise<{ ok: true; code: string } | { ok: false; message: string }> {
  await requireAccess();
  const id = Id.safeParse(codeId);
  if (!id.success) return { ok: false, message: "Unknown code." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("reveal_access_code", { p_code_id: id.data });
  if (error || typeof data !== "string") return { ok: false, message: "You can't see this code right now." };
  return { ok: true, code: data };
}

export async function archiveAccessCode(formData: FormData) {
  await requireAccess();
  const id = Id.parse(formData.get("code_id"));
  const propertyId = Id.parse(formData.get("property_id"));
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("archive_access_code", { p_code_id: id });
  revalidatePath(`/properties/${propertyId}`);
}

// ---------------------------------------------------------------------------
// Archive a property (Owner only; never deleted)
// ---------------------------------------------------------------------------
export async function archiveProperty(formData: FormData) {
  const access = await requireOwner();
  const id = Id.parse(formData.get("property_id"));
  if (formData.get("confirm") !== "ARCHIVE") throw new Error("Type ARCHIVE to confirm.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("properties")
    .update({ status: "archived", archived_at: new Date().toISOString(), archived_by: access.person_id })
    .eq("id", id);
  if (error) throw new Error("Could not archive the property.");
  revalidatePath(`/properties/${id}`);
  revalidatePath("/properties");
}
