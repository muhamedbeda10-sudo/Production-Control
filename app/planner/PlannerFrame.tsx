"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { isPlanningHref, plannerFrameSrc } from "@/lib/domain/planning";
import { PLANNER_BAR_ASK, fromPlannerFrame, parsePlannerBar, plannerBarHeard, plannerBarPress, withPick, type PlannerBar as Bar } from "@/lib/domain/plannerBar";
import { PlannerBar } from "@/components/PlannerBar";

// The frame Planning opens in. As the person moves inside it, the page's own
// address follows (?p=), so the menu lights the right entry and a reload, a
// bookmark or a shared link opens the same page of Planning. The planner moves
// between its pages without loading (its own client navigation), so besides
// each load the frame's history is watched too. The other way round, a menu
// entry that names another page of Planning moves the frame there: the frame
// keeps the page it first opened as its src (a src that did not change would
// not move it), and a ?p that differs from where the frame is sends it.
// The planner draws no bar of its own in here: its page names what its bar
// holds and this page draws it up in the top bar (lib/domain/plannerBar), a
// press going back to the frame — heard and sent only between this page and
// its own frame.
/** How long the bar stays after the frame says its page has none (see below). */
const BAR_HOLD_MS = 200;
const NO_BAR: Bar = { items: [], locked: false };

export function PlannerFrame({ src }: { src: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [first] = useState(src);
  const asked = plannerFrameSrc(useSearchParams().get("p"));
  const [bar, setBar] = useState<Bar>(NO_BAR);

  useEffect(() => {
    let hold = 0;
    const hear = (e: MessageEvent) => {
      const win = ref.current?.contentWindow;
      if (!fromPlannerFrame(e.source, e.origin, win, window.location.origin)) return;
      const told = parsePlannerBar(e.data);
      if (!told) return;
      window.clearTimeout(hold);
      // a page of the planner leaving says "no bar" just before the next one names its own: the bar is held
      // that moment, so the top bar does not fold and open again between two pages
      if (told.items.length) setBar(told);
      else hold = window.setTimeout(() => setBar(NO_BAR), BAR_HOLD_MS);
      win?.postMessage(plannerBarHeard(told), window.location.origin);
    };
    window.addEventListener("message", hear);
    // a frame that told its bar before this page listened tells it again
    ref.current?.contentWindow?.postMessage({ type: PLANNER_BAR_ASK }, window.location.origin);
    return () => { window.removeEventListener("message", hear); window.clearTimeout(hold); };
  }, []);

  const press = (id: string, value?: string) => {
    const win = ref.current?.contentWindow;
    if (!win) return;
    win.postMessage(plannerBarPress(id, value), window.location.origin);
    if (value === undefined) win.focus(); // what a button opens (a dialog, a download) is the frame's: the keyboard goes with it
    else setBar((b) => ({ ...b, items: withPick(b.items, id, value) })); // a choice keeps the keyboard, and shows the pick at once
  };

  useEffect(() => {
    try {
      const loc = ref.current?.contentWindow?.location;
      if (loc && isPlanningHref(loc.pathname) && loc.pathname + loc.search !== asked) loc.replace(asked);
    } catch {
      // another origin: left where it is
    }
  }, [asked]);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let undo: (() => void) | null = null;

    const follow = () => {
      try {
        const loc = frame.contentWindow?.location;
        if (!loc || !isPlanningHref(loc.pathname)) return;
        const p = loc.pathname + loc.search;
        if (plannerFrameSrc(p) !== p) return; // an address ?p would not open as it is
        const url = new URL(window.location.href);
        if (url.searchParams.get("p") === p) return;
        url.searchParams.set("p", p);
        window.history.replaceState(null, "", url); // null: Next keeps its own state and the menu reads the new ?p
      } catch {
        // not readable (another origin): the address stays as it is
      }
    };

    const watch = () => {
      undo?.();
      undo = null;
      follow();
      try {
        const win = frame.contentWindow;
        if (!win) return;
        const { history } = win;
        const push = history.pushState;
        const replace = history.replaceState;
        history.pushState = function (...a: Parameters<History["pushState"]>) {
          push.apply(this, a);
          follow();
        };
        history.replaceState = function (...a: Parameters<History["replaceState"]>) {
          replace.apply(this, a);
          follow();
        };
        win.addEventListener("popstate", follow);
        undo = () => {
          history.pushState = push;
          history.replaceState = replace;
          win.removeEventListener("popstate", follow);
        };
      } catch {
        // another origin: only loads are followed
      }
    };

    // listened here, not by onLoad: a frame that loaded before the page woke
    // up (hydration) would never be followed
    frame.addEventListener("load", watch);
    if (frame.contentDocument?.readyState === "complete") watch(); // null for another origin
    return () => {
      frame.removeEventListener("load", watch);
      undo?.();
    };
  }, []);

  return (
    <>
      <PlannerBar items={bar.items} locked={bar.locked} onPress={press} />
      <iframe ref={ref} src={first} title="Planning" className="planner-frame block w-full" />
    </>
  );
}
