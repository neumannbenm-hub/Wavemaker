import "server-only";
import { redirect } from "next/navigation";
import type { Role } from "@bg/core";
import { createSupabaseServerClient } from "./supabase/server";

export interface Membership {
  role: Role;
  all_properties: boolean;
  property: string | null;
  property_group: string | null;
}

export interface Access {
  person_id: string;
  full_name: string;
  email: string | null;
  mfa_required: boolean;
  mfa_ok: boolean;
  is_owner: boolean;
  language: "en" | "es";
  memberships: Membership[];
}

/** Who is signed in and what they can do. Null when signed out or not set up. */
export async function getAccess(): Promise<Access | null> {
  const supabase = await createSupabaseServerClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return null;
  const { data, error } = await supabase.rpc("my_access");
  if (error || !data) return null;
  return data as unknown as Access;
}

/** Use at the top of any signed-in page. */
export async function requireAccess(): Promise<Access> {
  const access = await getAccess();
  if (!access) redirect("/login");
  if (access.mfa_required && !access.mfa_ok) redirect("/mfa");
  return access;
}

/** Owner-only pages. The database enforces this too (RLS). */
export async function requireOwner(): Promise<Access> {
  const access = await requireAccess();
  if (!access.is_owner) redirect("/");
  return access;
}

export const isManager = (a: Access) => a.is_owner || a.memberships.some((m) => m.role === "gm" || m.role === "hk_lead");

/** Maintenance pages: managers and maintenance staff. RLS scopes what each one sees. */
export const canMaintain = (a: Access) => isManager(a) || a.memberships.some((m) => m.role === "maintenance");
export async function requireMaintenance(): Promise<Access> {
  const access = await requireAccess();
  if (!canMaintain(access)) redirect("/");
  return access;
}

/** Manager pages (Owner, GMs, housekeeping leads). RLS scopes what each one sees. */
export async function requireManager(): Promise<Access> {
  const access = await requireAccess();
  if (!isManager(access)) redirect("/");
  return access;
}
