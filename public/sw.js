// The worker of the app on a phone (#1375). It keeps one screen for a phone with no connection, public/offline.html, and
// nothing else: no page, no figure and no file of the factory is kept on the phone.
const KEPT = "atc-offline-1", FILES = ["/offline.html", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(KEPT).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("atc-offline-") && name !== KEPT) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate") event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
  else if (new URL(event.request.url).pathname === "/icons/icon-192.png") event.respondWith(fetch(event.request).catch(() => caches.match("/icons/icon-192.png")));
});
