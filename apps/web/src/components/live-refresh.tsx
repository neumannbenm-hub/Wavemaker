"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

/**
 * Keeps a page live: when a row in `table` for this property changes, the page
 * re-fetches (row-level security still decides what each person sees).
 */
export function LiveRefresh({ table, propertyId }: { table: "units" | "jobs"; propertyId: string }) {
  const router = useRouter();
  const [live, setLive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    (async () => {
      // Join as the signed-in person (not anonymously), so row-level security lets their changes through.
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      channel = supabase
        .channel(`live-${table}-${propertyId}`)
        .on("postgres_changes", { event: "*", schema: "public", table, filter: `property_id=eq.${propertyId}` }, () => {
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => router.refresh(), 250);
        })
        // "Live" only once the database confirms the change feed is running (not just the socket).
        .on("system", {}, (msg: { extension?: string; status?: string }) => {
          if (msg.extension === "postgres_changes") setLive(msg.status === "ok");
        })
        .subscribe((status) => { if (status !== "SUBSCRIBED") setLive(false); });
    })();
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [table, propertyId, router]);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted" data-testid="live-indicator" data-live={live ? "yes" : "no"}>
      <span aria-hidden className={`size-2 rounded-full ${live ? "bg-good" : "bg-line"}`} />{live ? "Live" : "Connecting…"}
    </span>
  );
}
