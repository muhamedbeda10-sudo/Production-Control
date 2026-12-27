"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { FigurePanel } from "@/lib/server/panel/figure";
import type { MachinePanelFeed } from "@/lib/server/panel/machine";
import type { OrderPanel } from "@/lib/server/panel/order";
import type { StationPanel, TypePanel } from "@/lib/server/panel/station";

export type PanelFeed = OrderPanel | StationPanel | TypePanel | FigurePanel | MachinePanelFeed;
interface Kept<T> { at: number; data?: T; error?: string; going?: Promise<void> }

// The panels' answers of this visit: shown at once when the thing was open before, and read again behind it when the
// answer is older than a moment. A neighbour is read before it is asked for.
const FRESH_MS = 20_000, MOST = 60;
const kept = new Map<string, Kept<unknown>>(), readers = new Set<() => void>(), told = () => { for (const f of readers) f(); };
// how often what is kept has become old: an answer asked for before that is asked for again
let changes = 0;
const NONE: Kept<never> = { at: 0 };
const follow = (f: () => void) => { readers.add(f); return () => { readers.delete(f); }; };
const keyOf = (href: string, part?: string) => `${part ?? ""}|${href}`;

function ask(href: string, part?: string, force = false): void {
  const key = keyOf(href, part), was = kept.get(key);
  if (was?.going || (!force && was?.data !== undefined && Date.now() - was.at < FRESH_MS)) return;
  const going = (async () => {
    const asked = changes;
    try {
      const r = await fetch(`/api/panel?to=${encodeURIComponent(href)}${part ? `&part=${part}` : ""}`), said = (await r.json().catch(() => null)) as { error?: string } | null;
      if (asked !== changes) { kept.set(key, { at: 0, data: was?.data }); return ask(href, part, true); }
      kept.set(key, r.ok && said ? { at: Date.now(), data: said } : { at: Date.now(), data: r.status >= 500 ? was?.data : undefined, error: said?.error ?? "This did not open. Try again." });
    } catch { kept.set(key, { at: Date.now(), data: kept.get(key)?.data, error: "The server did not answer. Look at the connection, then try again." }); }
    told();
  })();
  kept.delete(key); kept.set(key, { at: was?.at ?? 0, data: was?.data, going });
  for (const k of kept.keys()) { if (kept.size <= MOST) break; kept.delete(k); }
}
/** Reads a thing before it is opened. */
export const readAhead = (href: string) => ask(href);
/** After a write: what is kept is old, what is on screen is read again. */
export function panelsChanged() { changes++; for (const [k, v] of kept) kept.set(k, { ...v, at: 0 }); told(); }

export function usePanelRead<T = PanelFeed>(href: string | null, part?: string): { data?: T; error?: string; again: () => void } {
  const now = useSyncExternalStore(follow, () => (href ? kept.get(keyOf(href, part)) : undefined) ?? NONE, () => NONE) as Kept<T>;
  const old = now.at === 0;
  useEffect(() => { if (href) ask(href, part); }, [href, part, old]);
  const again = useCallback(() => { if (href) ask(href, part, true); }, [href, part]);
  return { data: now.data, error: now.error, again };
}
