"use client";

import { useEffect, useState } from "react";
import { lookHref, lookKey, type Glance, type LookAsk } from "@/lib/domain/look";

// A look is asked for once: the card, and the panel that opens after it, read the same kept answer. A little later it is
// asked again, so that what a write moved is not shown as it was.

const KEEP_MS = 20_000;
/** `undefined` = still being read, null = nothing more is known of it. */
type Got = Glance | null | undefined;
interface Kept { at: number; got: Got; failed: boolean; ready: Promise<void> }
const kept = new Map<string, Kept>();

/** Asks for a look, or takes the one that is there. */
export function askLook(ask: LookAsk): Kept {
  const key = lookKey(ask), had = kept.get(key);
  if (had && !had.failed && Date.now() - had.at < KEEP_MS) return had;
  const now: Kept = { at: Date.now(), got: undefined, failed: false, ready: Promise.resolve() };
  now.ready = fetch(lookHref(ask)).then(async (r) => {
    if (!r.ok) throw new Error(String(r.status));
    now.got = ((await r.json()) as { glance: Glance | null }).glance;
  }).catch(() => { now.failed = true; now.got = null; });
  kept.set(key, now);
  if (kept.size > 200) kept.delete(kept.keys().next().value as string);
  return now;
}
/** The look that is there already, without asking. */
export const keptLook = (ask: LookAsk): Got => kept.get(lookKey(ask))?.got;

export function useLook(ask: LookAsk): { got: Got; failed: boolean } {
  const key = lookKey(ask), [now, setNow] = useState(() => ({ key, of: askLook(ask) })), [, drawn] = useState(0);
  if (now.key !== key) setNow({ key, of: askLook(ask) });
  const { of } = now;
  useEffect(() => {
    let here = true;
    void of.ready.then(() => { if (here) drawn((n) => n + 1); });
    return () => { here = false; };
  }, [of]);
  return { got: of.got, failed: of.failed };
}
