"use client";

import type { HadiStore } from "hadi-next";
import { saveUserPref } from "@/app/prefs/actions";
import { NEW_PREFIX, userPrefMax, type NewPrefKey } from "@/lib/domain/userPrefs";

const WAIT_MS = 800;

/** What a person sets on the new pages (a table's columns and views, its size, the menu), kept on their account
 *  (`UserPref`, `new:…`): read as the page came with it, written a little after the last change. One text too long for
 *  its setting stays on the page alone: half a view would be none. */
export function keptStore(sent: readonly { key: string; value: string }[]): HadiStore {
  const kept = new Map<string, unknown>(sent.flatMap(({ key, value }) => {
    try { return [[key.slice(NEW_PREFIX.length), JSON.parse(value)] as const]; } catch { return []; }
  }));
  const waiting = new Map<NewPrefKey, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = () => {
    for (const [key, value] of waiting) void saveUserPref({ key, value }).catch(() => undefined); // the next change sends it again
    waiting.clear();
  };
  if (typeof window !== "undefined") window.addEventListener("pagehide", send);
  return {
    read: (key) => kept.get(key),
    write: (key, value) => {
      kept.set(key, value);
      const name: NewPrefKey = `${NEW_PREFIX}${key}`, text = JSON.stringify(value) ?? "";
      if (text.length > userPrefMax(name)) return;
      waiting.set(name, text);
      clearTimeout(timer);
      timer = setTimeout(send, WAIT_MS);
    },
  };
}
