"use client";
import { useEffect } from "react";

/**
 * "Download the day": fetch each room page (and the files it needs) once while
 * there's signal, so the service worker can open them later without signal.
 */
export function PrefetchRooms({ urls }: { urls: string[] }) {
  useEffect(() => {
    if (!navigator.onLine || !("serviceWorker" in navigator)) return;
    let cancelled = false;
    (async () => {
      await navigator.serviceWorker.ready;
      const assets = new Set<string>();
      for (const url of urls) {
        if (cancelled) return;
        try {
          const html = await (await fetch(url, { headers: { "x-bg-prefetch": "1" }, credentials: "same-origin" })).text();
          for (const m of html.matchAll(/\/_next\/static\/[^"'\s)]+/g)) assets.add(m[0]);
        } catch { /* offline again: fine */ }
      }
      for (const a of assets) {
        if (cancelled) return;
        try { await fetch(a); } catch { /* ignore */ }
      }
    })();
    return () => { cancelled = true; };
  }, [urls]);
  return null;
}
