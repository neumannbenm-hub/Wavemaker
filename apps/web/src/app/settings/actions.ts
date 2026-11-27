"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import { requireOwner } from "@/lib/access";
import type { Json } from "@bg/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getQueue, isQueueConfigured, QUEUES } from "@/lib/server/queue";

// Every action re-checks the Owner role here AND the database re-checks it with RLS.

const Id = z.uuid();

export async function setConnectionMode(formData: FormData) {
  await requireOwner();
  const input = z
    .object({ id: Id, mode: z.enum(["stub", "api", "mcp", "browser"]), mcpServerUrl: z.union([z.url(), z.literal("")]) })
    .parse({ id: formData.get("id"), mode: formData.get("mode"), mcpServerUrl: formData.get("mcpServerUrl") ?? "" });
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("integration_connections")
    .update({ mode: input.mode, mcp_server_url: input.mcpServerUrl || null })
    .eq("id", input.id);
  if (error) throw new Error("Could not change the connection mode.");
  revalidatePath("/settings/integrations");
}

export async function setWritesEnabled(formData: FormData) {
  await requireOwner();
  const input = z
    .object({ id: Id, enabled: z.enum(["true", "false"]) })
    .parse({ id: formData.get("id"), enabled: formData.get("enabled") });
  const supabase = await createSupabaseServerClient();
  // The database refuses this for OwnerRez (check constraint), whatever the UI does.
  const { error } = await supabase
    .from("integration_connections")
    .update({ writes_enabled: input.enabled === "true" })
    .eq("id", input.id);
  if (error) throw new Error("Could not change the write switch.");
  revalidatePath("/settings/integrations");
}

export type CredentialState = { status: "idle" | "saved" | "error"; message?: string };

export async function saveCredential(_prev: CredentialState, formData: FormData): Promise<CredentialState> {
  await requireOwner();
  const parsed = z
    .object({
      id: Id,
      kind: z.enum(["api_key", "oauth_token", "mcp_token", "browser_login"]),
      secret: z.string().min(4).max(20000),
      username: z.string().max(320).optional(),
    })
    .safeParse({
      id: formData.get("id"),
      kind: formData.get("kind"),
      secret: formData.get("secret"),
      username: formData.get("username") || undefined,
    });
  if (!parsed.success) return { status: "error", message: "Enter the credential (at least 4 characters)." };
  const { id, kind, secret, username } = parsed.data;
  // Browser logins store username + password together, encrypted.
  const value = kind === "browser_login" ? JSON.stringify({ username: username ?? "", password: secret }) : secret;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_integration_credential", { p_connection_id: id, p_kind: kind, p_secret: value });
  if (error) return { status: "error", message: "The credential could not be saved." };
  revalidatePath("/settings/integrations");
  return { status: "saved" };
}

export async function setFlag(formData: FormData) {
  await requireOwner();
  const input = z
    .object({ id: Id, enabled: z.enum(["true", "false"]) })
    .parse({ id: formData.get("id"), enabled: formData.get("enabled") });
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("feature_flags").update({ enabled: input.enabled === "true" }).eq("id", input.id);
  if (error) throw new Error("Could not change the switch.");
  revalidatePath("/settings/flags");
}

export type TestJobState = { status: "idle" | "queued" | "error"; jobId?: string; message?: string };

export async function runTestJob(_prev: TestJobState, formData: FormData): Promise<TestJobState> {
  const access = await requireOwner();
  const note = String(formData.get("note") ?? "").slice(0, 200);
  assertNoAccessCodes(note);
  if (!isQueueConfigured()) return { status: "error", message: "DATABASE_URL is not set, so the queue isn't connected." };
  const queue = await getQueue();
  const jobId = await queue.send(QUEUES.systemTest, { requestedBy: access.person_id, note, requestedAt: new Date().toISOString() });
  if (!jobId) return { status: "error", message: "The job could not be queued." };
  return { status: "queued", jobId };
}

// ---------------------------------------------------------------------------
// Sync now, and stub-mode simulation (Owner only)
// ---------------------------------------------------------------------------
export async function syncNow(formData: FormData) {
  await requireOwner();
  const id = Id.parse(formData.get("id"));
  if (!isQueueConfigured()) throw new Error("The job queue isn't connected (DATABASE_URL).");
  await (await getQueue()).send(QUEUES.syncReservations, { connectionId: id }, { singletonKey: id });
  revalidatePath("/settings/integrations");
}

export async function simulateStubChange(formData: FormData) {
  await requireOwner();
  const input = z
    .object({ external_id: z.string().regex(/^[A-Z0-9-]{3,40}$/), change: z.enum(["cancel", "extend", "reset"]) })
    .parse({ external_id: formData.get("external_id"), change: formData.get("change") });
  const supabase = await createSupabaseServerClient();
  const { data: conn } = await supabase.from("integration_connections").select("id, mode").eq("system", "ownerrez").single();
  if (conn?.mode !== "stub") throw new Error("Simulated changes only work in stub mode.");
  const { data: setting } = await supabase.from("settings").select("value").eq("key", "stub.ownerrez.overrides").single();
  const overrides = { ...((setting?.value as Record<string, unknown>) ?? {}) };
  if (input.change === "reset") delete overrides[input.external_id];
  else if (input.change === "cancel") overrides[input.external_id] = { status: "canceled" };
  else {
    const { data: res } = await supabase.from("reservations").select("check_out").eq("system", "ownerrez").eq("external_id", input.external_id).single();
    if (!res) throw new Error("Booking not found.");
    const d = new Date(`${res.check_out}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    overrides[input.external_id] = { checkOut: d.toISOString().slice(0, 10) };
  }
  await supabase.from("settings").update({ value: overrides as NonNullable<Json> }).eq("key", "stub.ownerrez.overrides");
  await (await getQueue()).send(QUEUES.syncReservations, { connectionId: conn.id }, { singletonKey: conn.id });
  revalidatePath("/settings/integrations");
}
