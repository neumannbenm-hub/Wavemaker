"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const Language = z.enum(["en", "es"]);

export async function setLanguage(formData: FormData) {
  const language = Language.parse(formData.get("language"));
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("set_my_language", { p_language: language });
  (await cookies()).set("locale", language, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
}
