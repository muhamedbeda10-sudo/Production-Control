// The worker of the app on a phone (#1375). It keeps one screen for a phone with no connection, public/offline.html, and
// nothing else: no page, no figure and no file of the factory is kept on the phone. What is shared to the app from another
// one (#1424) waits here until the assistant's box takes it, a moment later (components/pages/phone/shared.ts).
// A notice (ADR 0149) is shown as it came, but an answer the person is looking at is not told; a press on it opens what it names.
const KEPT = "atc-offline-1", FILES = ["/offline.html", "/icons/icon-192.png"];
const SHARED = "atc-shared-1", SHARE = "/ask/share";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(KEPT).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("atc-offline-") && name !== KEPT) await caches.delete(name);
    await self.clients.claim();
  })());
});
async function takeShared(request) {
  const form = await request.formData(), kept = await caches.open(SHARED), at = Date.now();
  const keep = (n, body, type, name) => kept.put(`/shared/${at}-${String(n).padStart(3, "0")}`, new Response(body, { headers: { "Content-Type": type, "X-Name": encodeURIComponent(name) } }));
  const words = ["title", "text", "url"].map((k) => String(form.get(k) ?? "").trim()).filter((w, i, all) => w && all.indexOf(w) === i).join("\n");
  if (words) await keep(0, words, "text/plain", "");
  for (const [i, f] of form.getAll("files").entries()) if (typeof f !== "string") await keep(i + 1, f, f.type, f.name);
}
self.addEventListener("fetch", (event) => {
  if (event.request.method === "POST" && new URL(event.request.url).pathname === SHARE) event.respondWith(takeShared(event.request).then(() => Response.redirect("/ask", 303), () => Response.redirect("/ask?shared=lost", 303)));
  else if (event.request.mode === "navigate") event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
  else if (new URL(event.request.url).pathname === "/icons/icon-192.png") event.respondWith(fetch(event.request).catch(() => caches.match("/icons/icon-192.png")));
});
self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let n = {};
    try { n = event.data.json(); } catch { /* one that cannot be read still says that something came */ }
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (String(n.tag).startsWith("talk-") && open.some((c) => c.visibilityState === "visible" && c.focused)) return;
    await self.registration.showNotification(n.title || "ATC", { body: n.body || "", tag: n.tag || "atc", renotify: true, lang: "ar", dir: "rtl", icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", data: { url: n.url || "/ask" } });
  })());
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // only the assistant's own address, whatever was sent
  const to = new URL(event.notification.data?.url || "/ask", self.location.origin), url = to.origin === self.location.origin && to.pathname === "/ask" ? to.pathname + to.search : "/ask";
  event.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find((c) => new URL(c.url).pathname === "/ask");
    if (!open) return self.clients.openWindow(url);
    open.postMessage({ open: url });
    return open.focus();
  })());
});
