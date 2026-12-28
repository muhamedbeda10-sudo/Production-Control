"use client";

import { dropNoticePhone, keepNoticePhone } from "@/app/assistant/actions";
import type { NoticeSet } from "@/lib/domain/notices";

// The notices on this phone (#1429, ADR 0149): its browser is asked for an address, and the app keeps it. Off takes it
// back from both.

export type NoticeState = "on" | "off" | /** The phone was told no: only its own settings change that. */ "refused" | /** This browser has none. */ "none";
export const LOST = "This did not reach the server. Check your connection and try again.";

const can = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const mine = async () => (can() ? (await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription()) ?? null : null);

export async function noticeState(): Promise<NoticeState> {
  if (!can()) return "none";
  if (Notification.permission === "denied") return "refused";
  return Notification.permission === "granted" && (await mine().catch(() => null)) ? "on" : "off";
}

const addressOf = (s: PushSubscription) => { const { endpoint, keys } = s.toJSON(); return { endpoint: endpoint ?? "", p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" }; };
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
/** Which notices the account gets, and what the browser is asked with. */
export const readNotices = async (): Promise<{ key: string; set: NoticeSet }> => {
  const r = await fetch("/api/assistant?notices", { cache: "no-store" });
  if (!r.ok) throw new Error("not read");
  return await r.json() as { key: string; set: NoticeSet };
};
const sameKey = (s: PushSubscription, key: Uint8Array): boolean => { const has = s.options.applicationServerKey; return !!has && new Uint8Array(has).join() === key.join(); };

async function subscribed(): Promise<PushSubscription> {
  const key = bytes((await readNotices()).key), at = await navigator.serviceWorker.ready, was = await at.pushManager.getSubscription();
  if (was && sameKey(was, key)) return was;
  await was?.unsubscribe();
  return at.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** Asks the phone, then the server; `sent`: the first notice went out. */
export async function onThisPhone(): Promise<{ state: NoticeState; error: string; sent: boolean }> {
  if (!can()) return { state: "none", error: "", sent: false };
  const said = await Notification.requestPermission();
  if (said !== "granted") return { state: said === "denied" ? "refused" : "off", error: "", sent: false };
  try {
    const r = await keepNoticePhone({ ...addressOf(await subscribed()), first: true });
    return r.ok ? { state: "on", error: "", sent: r.data.sent } : { state: "off", error: r.error, sent: false };
  } catch { return { state: "off", error: LOST, sent: false }; }
}

/** Off here, and gone from the server; never keeps the person waiting on a phone with no connection. */
export async function offThisPhone(): Promise<void> {
  const off = async () => {
    const s = await mine();
    // each on its own: one that fails does not keep the other
    if (s) await Promise.allSettled([s.unsubscribe(), dropNoticePhone({ endpoint: s.endpoint })]);
  };
  await Promise.race([off().catch(() => undefined), new Promise((done) => setTimeout(done, 3000))]);
}

/** The app opened: the server hears that this phone is still in use, and a new address when the browser gave one. */
export async function againOnThisPhone(): Promise<void> {
  try { if ((await noticeState()) === "on") await keepNoticePhone({ ...addressOf(await subscribed()), first: false }); } catch { /* with the next opening */ }
}
