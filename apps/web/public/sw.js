// Small service worker: makes the app installable and lets "My day" and job
// pages open from the last copy when the phone has no signal. Photos queue in
// the page itself (IndexedDB) and upload when the connection returns.
const CACHE = "bg-field-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.mode !== "navigate") return;
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/field")) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || new Response("You're offline. Open this page again when you have signal.", { headers: { "content-type": "text/plain" } }))),
  );
});
