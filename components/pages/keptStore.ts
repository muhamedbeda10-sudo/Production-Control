"use client";

import type { HadiStore } from "hadi-ui";
import { saveUserPref } from "@/app/prefs/actions";
import { NEW_PREFIX, USER_PREF_MAX, type UserPrefKey } from "@/lib/domain/userPrefs";

const WAIT_MS = 800;

/** What a person sets on the new pages (a table's columns and views, its size, the menu), kept on their account
 *  (`UserPref`, `new:…`): read as the page came with it, written a little after the last change. One text too long for
 *  its setting stays on the page alone: half a view would be none. */
export function keptStore(sent: readonly { key: string; value: string }[]): HadiStore & { /** Set here and not yet kept on the account. */ waits: (key: string) => boolean; /** What the account holds now, as after the assistant changed a table's look: a table reads it when it opens next. */ take: (sent: readonly { key: string; value: string }[]) => void } {
  const readOf = (all: typeof sent) => all.flatMap(({ key, value }) => {
    try { return [[key.slice(NEW_PREFIX.length), JSON.parse(value) as unknown] as const]; } catch { return []; }
  });
  const kept = new Map<string, unknown>(readOf(sent));
  const waiting = new Map<UserPrefKey, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const going = new Map<string, number>(); // sent, and not answered yet
  const send = () => {
    for (const [key, value] of waiting) {
      going.set(key, (going.get(key) ?? 0) + 1);
      void saveUserPref({ key, value }).catch(() => undefined).finally(() => going.set(key, going.get(key)! - 1)); // the next change sends it again
    }
    waiting.clear();
  };
  if (typeof window !== "undefined") window.addEventListener("pagehide", send);
  const waits = (key: string) => waiting.has(`${NEW_PREFIX}${key}`) || !!going.get(`${NEW_PREFIX}${key}`);
  return {
    waits,
    take: (all) => {
      const now = new Map(readOf(all));
      for (const key of [...kept.keys()]) if (!now.has(key) && !waits(key)) kept.delete(key);
      for (const [key, value] of now) if (!waits(key)) kept.set(key, value);
    },
    read: (key) => kept.get(key),
    write: (key, value) => {
      kept.set(key, value);
      const name: UserPrefKey = `${NEW_PREFIX}${key}`, text = JSON.stringify(value) ?? "";
      if (text.length > USER_PREF_MAX) return;
      waiting.set(name, text);
      clearTimeout(timer);
      timer = setTimeout(send, WAIT_MS);
    },
  };
}
