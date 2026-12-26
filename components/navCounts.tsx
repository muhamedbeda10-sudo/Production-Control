"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { NavCounts } from "@/lib/domain/appNav";

// The counts beside the five pages' names, of the day on screen: a page reads them (components/pages/NewCounts.tsx), the top
// bar draws them. A page of no day (Setup) leaves the last ones standing.
let now: NavCounts = {};
const readers = new Set<() => void>();
const subscribe = (f: () => void) => { readers.add(f); return () => { readers.delete(f); }; };
const none: NavCounts = {};

export const useNavCounts = (): NavCounts => useSyncExternalStore(subscribe, () => now, () => none);

export function SetNavCounts(p: NavCounts) {
  const { late, missing, toLog, toGive } = p;
  useEffect(() => { now = { late, missing, toLog, toGive }; for (const f of readers) f(); }, [late, missing, toLog, toGive]);
  return null;
}
