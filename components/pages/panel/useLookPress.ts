"use client";

import { useEffect } from "react";
import { lookOf, thingOf } from "@/lib/domain/panel";
import { goBack, goingBack, openLook, panelLeave, panelTyped } from "./lookStore";

const addressOf = (a: HTMLAnchorElement) => a.pathname + a.search + a.hash;
/** The things of the same kind in the list a link stands in, in the order they are drawn. */
function among(a: HTMLAnchorElement): string[] {
  const kind = thingOf(addressOf(a))?.kind, box = a.closest("[data-look-list],table,ul,ol,section");
  return !box || !kind ? [] : [...box.querySelectorAll<HTMLAnchorElement>("a[href]")].map(addressOf).filter((h) => thingOf(h)?.kind === kind);
}

/** Every press on a link that leads to a thing (an order, a machine, a station, a type, a figure, its rows) opens it
 *  beside the page (ADR 0145). The menu's links, a link marked `data-full`, and a press with Ctrl, Shift or the wheel go
 *  as they always did. `looked` on the link says that it opened: what lies over the page makes room. Back with something typed in the panel asks first. */
export function useLookPress() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== window.location.origin || a.closest("nav,[data-full]")) return;
      if (openLook(addressOf(a), among(a))) { e.preventDefault(); e.stopImmediatePropagation(); a.dispatchEvent(new Event("looked", { bubbles: true })); }
    };
    // where the browser stands now: a Back that would lose typed words is taken back while the question stands
    let at = { href: window.location.href, state: window.history.state as unknown };
    const keep = window.setInterval(() => { if (panelTyped()) return; at = { href: window.location.href, state: window.history.state }; }, 250);
    const onPop = (e: PopStateEvent) => {
      if (goingBack()) return;
      if (!panelTyped() || lookOf(window.location.search)?.href === lookOf(new URL(at.href).search)?.href) return;
      e.stopImmediatePropagation();
      window.history.pushState(at.state, "", at.href);
      panelLeave(() => goBack());
    };
    // a step later, so that Hadi's guard is on the window first: the second of a double press opens nothing under a button that went
    const late = window.setTimeout(() => window.addEventListener("click", onClick, true));
    window.addEventListener("popstate", onPop, true);
    return () => { window.clearInterval(keep); window.clearTimeout(late); window.removeEventListener("click", onClick, true); window.removeEventListener("popstate", onPop, true); };
  }, []);
}
