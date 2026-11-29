"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Vendor files live under this fixed folder in the private bucket (managers only). */
const VENDOR_FOLDER = "f0f0f0f0-0000-4000-8000-0000000000ad";
const g = (f: FormData, k: string) => (f.get(k) ?? "") as string;
const opt = (max: number) => z.string().trim().max(max).transform((v) => v || null);

const Vendor = z.object({
  id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  name: z.string().trim().min(1).max(200),
  services: z.string().max(300),
  contact_name: opt(120),
  email: z.union([z.email(), z.literal("")]).transform((v) => v || null),
  phone: opt(40),
  website: z.union([z.url({ protocol: /^https?$/ }), z.literal("")]).transform((v) => v || null),
  service_area: opt(200),
  notes: z.string().max(3000),
  preferred: z.string().optional().transform((v) => v === "on"),
});

export async function saveVendor(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = Vendor.safeParse({ id: g(f, "id"), name: g(f, "name"), services: g(f, "services"), contact_name: g(f, "contact_name"), email: g(f, "email"),
    phone: g(f, "phone"), website: g(f, "website"), service_area: g(f, "service_area"), notes: g(f, "notes"), preferred: f.get("preferred") ?? undefined });
  if (!p.success) return { status: "error", message: "Check the name, email and website (starting with https://)." };
  try { assertNoAccessCodes(p.data.notes); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const { id, services, ...row } = p.data;
  const svc = services.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 20);
  const supabase = await createSupabaseServerClient();
  if (id) {
    const { error } = await supabase.from("vendors").update({ ...row, services: svc }).eq("id", id);
    if (error) return { status: "error", message: error.code === "23505" ? "Another vendor has that name." : "Could not save." };
    revalidatePath(`/vendors/${id}`);
    return { status: "ok", message: "Saved." };
  }
  const { data, error } = await supabase.from("vendors").insert({ ...row, services: svc }).select("id").single();
  if (error || !data) return { status: "error", message: error?.code === "23505" ? "A vendor with that name already exists." : "Could not add the vendor." };
  revalidatePath("/vendors");
  redirect(`/vendors/${data.id}`);
}

export async function addVendorDocument(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = z.object({
    vendor_id: z.uuid(), kind: z.enum(["insurance", "w9", "license", "contract", "other"]), title: z.string().trim().min(1).max(200),
    expires_on: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
  }).safeParse({ vendor_id: g(f, "vendor_id"), kind: g(f, "kind"), title: g(f, "title"), expires_on: g(f, "expires_on") });
  if (!p.success) return { status: "error", message: "Give the document a title." };
  const supabase = await createSupabaseServerClient();
  const file = f.get("file") as File | null;
  let file_path: string | null = null;
  let content_type: string | null = null;
  if (file && file.size > 0) {
    if (!["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"].includes(file.type)) return { status: "error", message: "PDF or photo files only." };
    if (file.size > 25 * 1024 * 1024) return { status: "error", message: "Files can be up to 25 MB." };
    file_path = `${VENDOR_FOLDER}/${p.data.vendor_id}/${crypto.randomUUID()}.${file.type === "application/pdf" ? "pdf" : file.type.split("/")[1]}`;
    content_type = file.type;
    const { error } = await supabase.storage.from("attachments").upload(file_path, file, { contentType: file.type });
    if (error) return { status: "error", message: "Upload failed." };
  }
  const { error } = await supabase.from("vendor_documents").insert({ ...p.data, file_path, content_type });
  if (error) return { status: "error", message: "Could not save the document." };
  revalidatePath(`/vendors/${p.data.vendor_id}`);
  return { status: "ok", message: "Document added." };
}

export async function retireVendorDocument(f: FormData) {
  const access = await requireManager();
  const id = z.uuid().safeParse(g(f, "id"));
  const vendor = z.uuid().safeParse(g(f, "vendor_id"));
  if (!id.success || !vendor.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("vendor_documents").update({ archived_at: new Date().toISOString(), archived_by: access.person_id }).eq("id", id.data);
  revalidatePath(`/vendors/${vendor.data}`);
}
