// System (OS) notifications — the browser's own pop-up with the system's
// sound, shown while the app is open but not in front: minimised, behind
// another window, or on another tab. Unlike the in-page chime it needs no
// click on the page first, only a one-time "Allow" from the user.
// Client-only module.

export type NotifyPerm = NotificationPermission | "unsupported";

export function notifyPerm(): NotifyPerm {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

let reg: Promise<ServiceWorkerRegistration | null> | null = null;

// A service worker is what shows notifications on Android (the plain
// Notification constructor throws there) and routes their clicks back — and
// receives the server's pushes (lib/pushClient.ts).
export function registration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return Promise.resolve(null);
  reg ??= navigator.serviceWorker
    .register("/notify-sw.js")
    .then(() => navigator.serviceWorker.ready)
    .catch(() => null);
  return reg;
}

/** Ask for permission — call from a click. */
export async function askNotify(): Promise<NotifyPerm> {
  if (notifyPerm() === "unsupported") return "unsupported";
  const p = await Notification.requestPermission();
  if (p === "granted") void registration();
  return p;
}

/** Register the worker early when permission is already there. */
export function prepareNotify() {
  if (notifyPerm() === "granted") void registration();
}
