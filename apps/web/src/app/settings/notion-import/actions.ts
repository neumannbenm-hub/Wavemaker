"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getQueue, isQueueConfigured, QUEUES } from "@/lib/server/queue";

export type FormState = { status: "idle" | "ok" | "error"; message?: string };

export async function saveNotionRoot(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireOwner();
  const value = String(formData.get("root") ?? "").trim().slice(0, 300);
  if (value && !/[0-9a-f]{32}|[0-9a-f-]{36}/i.test(value)) return { status: "error", message: "Paste the Notion page link (it ends in a long ID)." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("settings").update({ value: JSON.stringify(value) }).eq("key", "notion.properties_root_page_id");
  if (error) return { status: "error", message: "Could not save." };
  revalidatePath("/settings/notion-import");
  return { status: "ok", message: "Saved." };
}

export async function startDryRun(_prev: FormState): Promise<FormState> {
  const access = await requireOwner();
  if (!isQueueConfigured()) return { status: "error", message: "The job queue isn't connected (DATABASE_URL)." };
  await (await getQueue()).send(QUEUES.notionImport, { mode: "dry_run", requestedBy: access.person_id });
  revalidatePath("/settings/notion-import");
  return { status: "ok", message: "Dry run started. This page updates when it's ready (refresh in a few seconds)." };
}

export async function approveImport(_prev: FormState, formData: FormData): Promise<FormState> {
  const access = await requireOwner();
  const dryRunId = z.uuid().parse(formData.get("dry_run_id"));
  if (formData.get("confirm") !== "IMPORT") return { status: "error", message: "Type IMPORT to confirm." };
  if (!isQueueConfigured()) return { status: "error", message: "The job queue isn't connected (DATABASE_URL)." };
  await (await getQueue()).send(QUEUES.notionImport, { mode: "apply", requestedBy: access.person_id, dryRunId });
  revalidatePath("/settings/notion-import");
  return { status: "ok", message: "Import started. Refresh in a few seconds to see the results." };
}
