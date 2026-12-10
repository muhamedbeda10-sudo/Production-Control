"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";

/** Pages fetched ahead when a filter's list is opened: each is a full server render (the engine, the database) on the
 *  one small server (audit UI-30). */
const READY_MAX = 3;
/** How long the pointer rests on a choice before its page is fetched: passing over it fetches nothing. */
const REST_MS = 150;
/** A page fetched ahead is not fetched again by the same filter for this long. */
const FRESH_MS = 30_000;

/** A filter kept in the address that the server answers (the Dashboard's day / shift / month, the Shifts section, the
 *  week): `ready` fetches the pages of the first few choices when the list is opened on purpose (a click, a tap, the
 *  keyboard), `restOn` the page of the choice the pointer rests on (the whole page, data included, kept by the
 *  router), so the pick shows at once instead of after a trip to the server; `go` moves there in a transition,
 *  `pending` while it does. Only resting on the filter opens its list and fetches nothing (UI-30). */
export function useAddressFilter() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const fetched = useRef(new Map<string, number>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const go = useCallback((href: string) => start(() => router.push(href, { scroll: false })), [router]);
  const ready = useCallback((hrefs: readonly string[]) => {
    const now = Date.now();
    for (const h of hrefs.slice(0, READY_MAX)) {
      if (now - (fetched.current.get(h) ?? -Infinity) < FRESH_MS) continue;
      fetched.current.set(h, now);
      router.prefetch(h, { kind: "full" as PrefetchKind });
    }
  }, [router]);
  /** The page `href` once the pointer has rested on it; null (it moved off) forgets it. */
  const rest = useCallback((href: string | null) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = href ? setTimeout(() => ready([href]), REST_MS) : null;
  }, [ready]);
  /** A list's `onActive`: the choice under the pointer, its page from `hrefOf` (null: none fetched ahead). */
  const restOn = useCallback((hrefOf: (value: string) => string | null) => (value: string | null) => rest(value === null ? null : hrefOf(value)), [rest]);
  return { go, ready, rest, restOn, pending };
}
