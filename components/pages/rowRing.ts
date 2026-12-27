"use client";

import { useEffect } from "react";
import type { RingOf } from "hadi-ui";

// What the page on screen offers on one of its own rows, for the frame's round menu (Ring.tsx, #1331).

type RowRing = (row: Element) => RingOf | null;
let now: RowRing | null = null;

/** What the page's own rows offer, asked when the ring opens; null = the page has nothing of its own there. */
export const ringOfRow = (row: Element) => now?.(row) ?? null;
/** `find` is asked with the row, or the card, under the hand. */
export function useRowRing(find: RowRing) {
  useEffect(() => { now = find; return () => { if (now === find) now = null; }; }, [find]);
}
