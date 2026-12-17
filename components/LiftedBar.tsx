"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { BAR_MOVED } from "@/components/barMoved";

// A page's one bar of filters lives in the top bar (#top-slot, components/AppNav): in the title's own row between the
// title and the actions when it fits (Beda 15-12), else as the top bar's second row; it stays in sight with it.
// docs/navigation.md has the rule.

/** Puts the bar up in the top bar (#top-slot, components/AppNav), the top bar's second row (`data-wrap`). It stays where the
 *  page draws it (just before `anchor`) only with no top bar to go to (a
 *  print, another bar already up there). Only DOM moves, read and written in
 *  one go, so nothing is painted in between; the element that had the focus
 *  (the search box, typing) keeps it. With `measure` off a bar already in its
 *  place is left as it is: nothing that decides its fit changed. */
/** What makes a bar worth its row: a control, a link, the row count, or what a page marks as its bar's content
 *  (`data-bar-content`: Trace's traced code, #1198). */
const BAR_CONTENT = "input, select, textarea, button, a, [aria-live], [role=status], [data-bar-content]";

function settle(el: HTMLElement, anchor: HTMLElement, className?: string, measure = true) {
  const parent = anchor.parentNode;
  if (!parent) return;
  const restyled = className !== undefined && el.className !== className;
  if (restyled) el.className = className;
  const slot = document.getElementById("top-slot");
  // one bar up there at a time: a second one on the page stays over its table — until the slot is free
  const taken = !!slot?.firstElementChild && slot.firstElementChild !== el;
  if (!measure && !restyled && el.isConnected && (el.parentNode === slot || taken)) return;
  const was = el.isConnected ? el.parentNode === slot : null;
  const wasWrapped = el.hasAttribute("data-wrap");
  const focused = document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement : null;
  el.removeAttribute("data-wrap");
  // a bar with nothing to show (a view with no filters of its own) is no empty row under the title: it stays hidden in place
  el.hidden = false;
  if (el.isConnected && !Array.from(el.querySelectorAll(BAR_CONTENT)).some((n) => n.getClientRects().length > 0)) {
    el.hidden = true;
    if (el.parentNode !== parent || el.nextSibling !== anchor) parent.insertBefore(el, anchor);
    if (syncBarHeight(slot) || was) window.dispatchEvent(new Event(BAR_MOVED));
    return;
  }
  // a slot that is not drawn (a print) has no box at all — one with no room left on its line still has
  if (slot && !taken && slot.getClientRects().length > 0) {
    if (el.parentNode !== slot) slot.appendChild(el);
    // in the title's own row when it fits (Beda 15-12); a second row of the top bar only when it does not
    if (el.scrollWidth > el.clientWidth + 1) el.setAttribute("data-wrap", "");
  } else if (el.parentNode !== parent || el.nextSibling !== anchor) parent.insertBefore(el, anchor);
  if (focused && document.activeElement !== focused) focused.focus({ preventScroll: true });
  // the page under it grew or shrank by the bar: the table filling the window measures again (components/TableFill)
  const resized = syncBarHeight(slot);
  if (resized || was !== (el.parentNode === slot) || wasWrapped !== el.hasAttribute("data-wrap")) window.dispatchEvent(new Event(BAR_MOVED));
}

/** The top bar on a second row (a wrapped bar up there): --bar-h follows its
 *  real height, so the pages that fill the window under it (--page-fill) and
 *  what sits under it still fit; back to the stylesheet's own otherwise.
 *  True when it changed. */
function syncBarHeight(slot: HTMLElement | null): boolean {
  const top = slot?.closest<HTMLElement>(".app-top");
  const root = document.documentElement.style;
  const had = root.getPropertyValue("--bar-h");
  // a short screen lets a wrapped bar scroll away with the page (globals.css): nothing is held under it then
  const h = top && slot?.querySelector(":scope > [data-wrap]") && getComputedStyle(top).position === "sticky" ? `${Math.ceil(top.getBoundingClientRect().height)}px` : "";
  if (h === had) return false;
  if (h) root.setProperty("--bar-h", h); else root.removeProperty("--bar-h");
  return true;
}

const noSubscribe = () => () => {};

/** A page's actions (Updated, Excel, PDF, a table's export): in the top bar's first row beside the page's title
 *  (#top-actions, components/AppNav, #842), else where the page draws them (a print, no top bar). */
export function TopActions({ children }: { children: React.ReactNode }) {
  const live = useSyncExternalStore(noSubscribe, () => true, () => false);
  const slot = live ? document.getElementById("top-actions") : null;
  return slot
    ? createPortal(<span className="top-actions-group">{children}</span>, slot)
    : <span className="ms-auto flex flex-wrap items-center gap-2 no-print">{children}</span>;
}

/** A change under the bar that can change its fit — not `settle`'s own marks on the bar's node. */
const reshapes = (host: HTMLElement) => (r: MutationRecord) => r.target !== host || r.type !== "attributes";

/** Any page's one bar of filters and tools (a filter bar, a log's period and
 *  search, a page's buttons). Drawn in place until the page is live, then
 *  into a node of its own that moves up into the top bar — the node moves,
 *  React's tree under it stays, so the menus and the search keep their state. */
export function LiftedBar({ className, children }: { className: string; children: React.ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  // the node the bar is drawn into once live — the server and the hydrating
  // pass draw it in place, as before
  const [node] = useState(() => (typeof document === "undefined" ? null : document.createElement("div")));
  const live = useSyncExternalStore(noSubscribe, () => true, () => false);
  const host = live ? node : null;
  // what changed under the bar since it was last settled (a chip's text, a filter shown or gone)
  const watch = useRef<MutationObserver | null>(null);

  // between renders — the room changing (the window, the sidebar), the bar's own
  // width, its content changed by other hands: settled on the next frame. Off the
  // page with it when the bar goes — before the next page's bar settles (a layout
  // effect's cleanup runs first), so that one finds the top bar's slot free.
  useLayoutEffect(() => {
    const a = anchor.current;
    if (!host || !a) return;
    let frame = 0;
    const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; settle(host, a); }); };
    const changes = new MutationObserver((records) => { if (records.some(reshapes(host))) later(); });
    changes.observe(host, { subtree: true, childList: true, characterData: true, attributes: true });
    watch.current = changes;
    const sizes = new ResizeObserver(later);
    const slot = document.getElementById("top-slot");
    if (slot) sizes.observe(slot);
    sizes.observe(host);
    return () => {
      changes.disconnect(); sizes.disconnect(); cancelAnimationFrame(frame);
      watch.current = null;
      host.remove();
      syncBarHeight(document.getElementById("top-slot"));
    };
  }, [host]);

  // every render, before the paint: the class, and — when the render changed
  // something under the bar — where it sits and how it wraps. Typing in its
  // search changes nothing there, so a keystroke measures nothing.
  useLayoutEffect(() => {
    const a = anchor.current;
    if (host && a) settle(host, a, className, watch.current?.takeRecords().some(reshapes(host)) ?? true);
  });

  return (
    <>
      {host ? createPortal(children, host) : <div className={className}>{children}</div>}
      <span ref={anchor} hidden />
    </>
  );
}
