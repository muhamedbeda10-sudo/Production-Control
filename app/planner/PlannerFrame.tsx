"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { isPlanningHref, plannerFrameSrc } from "@/lib/domain/planning";

// The frame Planning opens in. As the person moves inside it, the page's own
// address follows (?p=), so the menu lights the right entry and a reload, a
// bookmark or a shared link opens the same page of Planning. The planner moves
// between its pages without loading (its own client navigation), so besides
// each load the frame's history is watched too. The other way round, a menu
// entry that names another page of Planning moves the frame there: the frame
// keeps the page it first opened as its src (a src that did not change would
// not move it), and a ?p that differs from where the frame is sends it.
export function PlannerFrame({ src }: { src: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [first] = useState(src);
  const asked = plannerFrameSrc(useSearchParams().get("p"));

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

  return <iframe ref={ref} src={first} title="Planning" className="planner-frame block w-full bg-surface border rounded-xl" />;
}
