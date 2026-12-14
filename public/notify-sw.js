// Existing installations check this URL for updates. Retire the old
// notification worker without disturbing other workers or app data.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try {
      const sub = await self.registration.pushManager?.getSubscription();
      await sub?.unsubscribe();
    } finally {
      await self.registration.unregister();
    }
  })());
});
