"use client";

import { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** A choice of the page kept in its address, so Back and a sent link open the list as it was left. "" takes it out.
 *  An address opened over the page (the menu's own link) sets it too. */
export function useAddress(key: string): [string, (value: string) => void] {
  const path = usePathname(), here = useSearchParams().get(key) ?? "";
  // `ours` = what was written here and the router has not read back yet: it may be a letter behind what is typed
  const [{ value, seen, ours }, keep] = useState<{ value: string; seen: string; ours: readonly string[] }>({ value: here, seen: here, ours: [] });
  if (here !== seen) {
    const at = ours.indexOf(here);
    keep(at < 0 ? { value: here, seen: here, ours: [] } : { value, seen: here, ours: ours.slice(at + 1) });
  }
  const set = useCallback((v: string) => {
    const q = new URLSearchParams(window.location.search), kept = v.trim();
    keep((was) => ({ ...was, value: v, ours: kept === (was.ours.at(-1) ?? was.seen) ? was.ours : [...was.ours, kept] }));
    if (kept) q.set(key, kept); else q.delete(key);
    window.history.replaceState(null, "", `${path}${q.size ? `?${q}` : ""}`);
  }, [keep, key, path]);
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
