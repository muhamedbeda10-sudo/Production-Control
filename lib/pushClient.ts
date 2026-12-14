import { removeInboxDevice } from "@/app/inbox/actions";

/** Clean up a legacy subscription on sign-out without registering a new worker. */
export async function turnPushOff(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  if (reg?.active?.scriptURL !== new URL("/notify-sw.js", location.origin).href) return;
  const sub = await reg.pushManager?.getSubscription();
  if (!sub) return;
  await removeInboxDevice({ endpoint: sub.endpoint });
  await sub.unsubscribe();
}
