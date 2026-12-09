import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@bg/db";

type Db = SupabaseClient<Database>;
const OK_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };

/** Store a photo or PDF in the private bucket under its property, and record it. */
export async function saveAttachment(supabase: Db, opts: { file: File; propertyId: string; entityType: "item" | "claim" | "asset"; entityId: string; isSample?: boolean }) {
  const { file } = opts;
  if (!file || file.size === 0) throw new Error("Choose a file.");
  if (!OK_TYPES.includes(file.type)) throw new Error("Photos (JPG, PNG, WebP, HEIC) or PDFs only.");
  if (file.size > 25 * 1024 * 1024) throw new Error("Files can be up to 25 MB.");
  const path = `${opts.propertyId}/${opts.entityType}/${opts.entityId}/${crypto.randomUUID()}.${EXT[file.type]}`;
  const { error: upErr } = await supabase.storage.from("attachments").upload(path, file, { contentType: file.type });
  if (upErr) throw new Error("Upload failed.");
  const { data, error } = await supabase.from("attachments").insert({
    path, property_id: opts.propertyId, entity_type: opts.entityType, entity_id: opts.entityId, content_type: file.type, size_bytes: file.size,
  }).select("id").single();
  if (error || !data) throw new Error("Could not record the file.");
  return data.id;
}

/** Short-lived links to view private files. */
export async function signedUrls(supabase: Db, paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data } = await supabase.storage.from("attachments").createSignedUrls(paths, 600);
  return new Map((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl!] as [string, string]));
}
