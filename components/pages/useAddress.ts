"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** A choice of the page kept in its address, so Back and a sent link open the list as it was left. "" takes it out. */
export function useAddress(key: string): [string, (value: string) => void] {
  const path = usePathname(), sp = useSearchParams(), [value, setValue] = useState(sp.get(key) ?? "");
  const set = useCallback((v: string) => {
    setValue(v);
    const q = new URLSearchParams(window.location.search), kept = v.trim();
    if (kept) q.set(key, kept); else q.delete(key);
    window.history.replaceState(null, "", `${path}${q.size ? `?${q}` : ""}`);
  }, [key, path]);
  // a link to this same page changes the address under it; what is typed here is in the address already
  const at = sp.get(key) ?? "";
  useEffect(() => {
    const now = new URLSearchParams(window.location.search).get(key) ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is outside React, and only now is it the new one
    setValue((v) => (v.trim() === now ? v : now));
  }, [at, key]);
  return [value, set];
}

/** The day and shift kept, one word of the address changed: for a choice the server answers. */
export function useGo() {
  const path = usePathname(), sp = useSearchParams(), router = useRouter();
  return (change: Record<string, string>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(change)) if (v) q.set(k, v); else q.delete(k);
    router.push(`${path}?${q}`);
  };
}

/** Words of the address several parts of a page read together, such as a report's one search over all its tables. */
export function useAddressWords(): [(key: string) => string, (change: Record<string, string>) => void] {
  const sp = useSearchParams();
  const set = useCallback((change: Record<string, string>) => {
    const q = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(change)) if (v.trim()) q.set(k, v); else q.delete(k);
    window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
  }, []);
  return [(key) => sp.get(key) ?? "", set];
}
