"use client";

import { useCallback, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** A choice of the page kept in its address, so Back and a sent link open the list as it was left. "" takes it out. */
export function useAddress(key: string): [string, (value: string) => void] {
  const path = usePathname(), sp = useSearchParams(), [value, setValue] = useState(sp.get(key) ?? "");
  const set = useCallback((v: string) => {
    setValue(v);
    const q = new URLSearchParams(window.location.search), kept = v.trim();
    if (kept) q.set(key, kept); else q.delete(key);
    window.history.replaceState(null, "", `${path}${q.size ? `?${q}` : ""}`);
  }, [key, path]);
  return [value, set];
}
