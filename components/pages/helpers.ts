"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { RingOf } from "hadi-ui";
import type { PageStory, StoryPage } from "@/lib/tracking/pageStories";

// What the page on screen gives to the frame's helpers (#1319): its story, what can be done to one of its rows, and the
// step the person's round of the day stands on. The frame draws them (Frame.tsx).

function box<T>(first: T) {
  let now = first;
  const readers = new Set<() => void>();
  return {
    read: () => now,
    set: (next: T) => { if (next === now) return; now = next; for (const f of readers) f(); },
    listen: (f: () => void) => { readers.add(f); return () => { readers.delete(f); }; },
  };
}

export interface Told { page: StoryPage; story: PageStory }
const told = box<Told | null>(null);
export const useTold = () => useSyncExternalStore(told.listen, told.read, () => null);
/** The page's own story, as long as this stands on it. */
export function TellStory({ page, story }: Told) {
  const words = JSON.stringify(story); // a new one only when it says something else
  useEffect(() => {
    const mine: Told = { page, story: JSON.parse(words) as PageStory };
    told.set(mine);
    return () => { if (told.read() === mine) told.set(null); };
  }, [page, words]);
  return null;
}

const round = box<number | null>(null);
export const useRound = () => useSyncExternalStore(round.listen, round.read, () => null);
/** To a step of the day's round; null ends it. */
export const setRound = round.set;

type RowRing = (row: Element) => RingOf | null;
const rowRing = box<RowRing | null>(null);
/** What the page's own rows offer in the ring, asked when it opens. */
export const ringOfRow = (row: Element) => rowRing.read()?.(row) ?? null;
export function useRowRing(find: RowRing) {
  useEffect(() => { rowRing.set(find); return () => { if (rowRing.read() === find) rowRing.set(null); }; }, [find]);
}
