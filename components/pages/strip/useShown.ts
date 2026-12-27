"use client";

import { useRef } from "react";

/** The rows a table shows now, in its order: the strip's Excel holds what is on screen, as filtered and sorted by the
 *  heads. The table tells its keys (`onShown`); `rows` are all it was given. */
export function useShown<T>(rows: readonly T[], rowKey: (r: T) => string): { onShown: (keys: string[]) => void; shown: () => T[] } {
  const keys = useRef<string[] | null>(null);
  return {
    onShown: (k) => { keys.current = k; },
    shown: () => {
      if (!keys.current) return [...rows];
      const by = new Map(rows.map((r) => [rowKey(r), r]));
      return keys.current.flatMap((k) => by.get(k) ?? []);
    },
  };
}
