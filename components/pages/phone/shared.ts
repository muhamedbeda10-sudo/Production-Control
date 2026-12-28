"use client";

import { SHARED_LOST } from "@/lib/domain/phone";

// What was shared to the app from another one (#1424): the phone's worker keeps it (public/sw.js), and it is taken from
// there once. One that was never taken is dropped after a day.

const SHARED = "atc-shared-1", OLD_MS = 86_400_000;
export interface Taken { files: File[]; words: string }

export async function takeShared(now = Date.now()): Promise<Taken> {
  const taken: Taken = { files: [], words: "" };
  try {
    if (!(await caches.has(SHARED))) return taken;
    const kept = await caches.open(SHARED), keys = [...(await kept.keys())].map((r) => ({ r, name: new URL(r.url).pathname.split("/").at(-1)! })).sort((a, b) => a.name.localeCompare(b.name));
    for (const { r, name } of keys) {
      const was = await kept.match(r), type = was?.headers.get("Content-Type") ?? "";
      // taken by another window of the app meanwhile
      if (!(await kept.delete(r)) || !was || now - Number(name.split("-")[0]) > OLD_MS) continue;
      const called = decodeURIComponent(was.headers.get("X-Name") ?? "");
      if (called) taken.files.push(new File([await was.blob()], called, { type }));
      else taken.words = [taken.words, await was.text()].filter(Boolean).join("\n");
    }
  } catch { /* private mode: nothing is kept, and nothing was */ }
  return taken;
}
export const forgetShared = async (): Promise<void> => { try { await caches.delete(SHARED); } catch { /* none */ } };

/** Whether the app opened on something shared that did not reach it, said once. */
export function wasLost(): boolean {
  if (window.location.pathname + window.location.search !== SHARED_LOST) return false;
  window.history.replaceState(window.history.state, "", "/ask");
  return true;
}
