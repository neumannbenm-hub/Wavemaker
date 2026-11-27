"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@bg/db";
import { publicEnv } from "../public-env";

export function createSupabaseBrowserClient() {
  return createBrowserClient<Database>(publicEnv.supabaseUrl, publicEnv.supabasePublishableKey);
}
