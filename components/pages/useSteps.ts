"use client";

import { useCallback, useState } from "react";

/** The arrows of a side panel (Hadi's `steps`): from the row open beside a list to the one before and after it, in the
 *  list's own order and filters. `onShown` goes on the `DataTable`, `steps` on the `SidePanel`; no arrows when the open row
 *  is not among those shown. */
export function useSteps(now: string | null | undefined, onGo: (key: string) => void) {
  const [keys, setKeys] = useState<string[]>([]);
  const onShown = useCallback((next: string[]) => setKeys((was) => (was.length === next.length && was.every((k, i) => k === next[i]) ? was : next)), []);
  return { onShown, steps: now && keys.length > 1 && keys.includes(now) ? { keys, now, onGo } : undefined };
}
export type Steps = ReturnType<typeof useSteps>["steps"];
