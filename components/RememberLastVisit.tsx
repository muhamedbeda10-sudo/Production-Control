"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { addressOf, planLastVisit, reopenStep, type Reopening } from "@/lib/domain/lastVisit";
import { filtersOnlyDiffer } from "@/lib/domain/filterAddress";
import { useLineKey, useOwnLine } from "@/components/LineContext";

/**
 * Keeps a tab where it was left. Every filter change on the page (a day, a
 * view, a period, a plan, a month) is remembered in this browser, and so is
 * going back to the defaults. Coming back to the tab bare — from the nav, a
 * bookmark, a reload of the plain path — reopens it exactly as it was left.
 * An explicit query in the URL on arrival (a shared link) wins, and is
 * remembered in turn.
 *
 * A tab whose views share one path (`?view=`) names the view on screen: each
 * view then keeps its own memory, and the view switch alone (`?view=x` and
 * nothing else — the switch's own link, or a bare link to that view) reopens
 * the view as it was left (lib/domain/lastVisit.ts).
 *
 * A screen with a line switch of its own (`keepLine`) is left on a line: an
 * arrival naming none reopens it on that line, as it was left there.
 */
export function RememberLastVisit({ storageKey: rawKey, forget = [], view, carry = [], keepLine = false }: {
  storageKey: string;
  /** Query keys NOT carried to the next visit — the tab opens on its own
   *  default for them every time. */
  forget?: string[];
  /** The view on screen as the page resolved it — set on a tab whose views
   *  share one path (`?view=`); each view then keeps its own memory. */
  view?: string;
  /** Query keys the view switch carries from view to view (a period the views share). */
  carry?: string[];
  /** Set on a screen with a line switch of its own (Plan Tracker, Daily log,
   *  Orders Registry): the line it was left on is remembered too. */
  keepLine?: boolean;
}) {
  const router = useRouter();
  // each product line keeps its own memory: one line's filters never reopen on the other
  const storageKey = useLineKey(rawKey);
  const own = useOwnLine();
  const pathname = usePathname();
  const params = useSearchParams();
  // the view switch moves between views of ONE route, so this component is
  // not mounted again — a change of view is noticed here instead; so is the
  // line switch between two lines one table draws (LV ↔ MB): another memory is
  // an arrival on it
  const seen = useRef<{ view: string | undefined; storageKey: string } | null>(null);
  // a reopen on its way, until the address shows it
  const reopening = useRef<Reopening | null>(null);
  useEffect(() => {
    const arriving = seen.current === null || seen.current.storageKey !== storageKey;
    const viewChanged = !arriving && seen.current!.view !== view;
    seen.current = { view, storageKey };
    const qs = params.toString();
    const here = addressOf(pathname, qs);
    const on = reopening.current;
    const step = reopenStep(on, here);
    if (step === "wait") return;
    reopening.current = null;
    if (step === "again") {
      router.replace(on!.to);
      return;
    }
    try {
      const plan = planLastVisit({
        storageKey, pathname, qs, arriving, viewChanged, forget, view, carry,
        lineMemory: keepLine ? { key: rawKey, own } : undefined,
        read: (key) => localStorage.getItem(key),
      });
      if (plan.redirect) {
        const to = plan.redirect;
        reopening.current = { from: here, to };
        // after the page's own effects of this render, so theirs does not replace it; filters
        // alone are drawn by the browser, so they need no new page from the server
        queueMicrotask(() => filtersOnlyDiffer(here, to) ? window.history.replaceState(null, "", to) : router.replace(to));
        return;
      }
      for (const s of plan.save) localStorage.setItem(s.key, s.url);
    } catch {
      // storage unavailable (private mode, blocked) — the tab simply opens on its defaults
    }
  }, [pathname, params, router, storageKey, forget.join(","), view, carry.join(","), keepLine, rawKey, own]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
