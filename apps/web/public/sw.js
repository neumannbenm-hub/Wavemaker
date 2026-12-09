// Service worker: makes the app installable and lets the field pages (My day,
// My rooms, each room) open from the last copy when the phone has no signal.
// Actions and photos made offline are queued in the page (IndexedDB) and sent
// when the connection returns.
const PAGES = "bg-field-pages-v2";
const STATIC = "bg-static-v2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (![PAGES, STATIC].includes(key)) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // App code and fonts never change under the same name: keep a copy, use it first.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(caches.open(STATIC).then(async (c) => (await c.match(req)) || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; })));
    return;
  }

  // Field pages: fresh when there's signal, the saved copy when there isn't.
  const isFieldPage = url.pathname.startsWith("/field") && (req.mode === "navigate" || req.headers.get("x-bg-prefetch") === "1");
  if (!isFieldPage) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.headers.get("content-type")?.includes("text/html")) {
          const copy = res.clone();
          caches.open(PAGES).then((c) => c.put(url.pathname, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(url.pathname, { ignoreVary: true, ignoreSearch: true }))
        || new Response("You're offline. Open this page again when you have signal.", { headers: { "content-type": "text/plain" } })),
  );
});
