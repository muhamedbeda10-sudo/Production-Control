"use client";

import { createContext, useEffect, useSyncExternalStore } from "react";
import { bare, besideOf, homeOf, keptHref, lookOf, onDayOf, stepsOf, thingOf, withLook } from "@/lib/domain/panel";

// What is open beside the page (ADR 0145): kept in the page's own address (`?look=`), so Back closes it, a refresh keeps
// it and a sent link opens it. How many presses deep the panel is stands in the browser's own history beside it, so its
// cross goes back over all of them at once.

/** Inside the side panel: a form there is asked about before the panel goes on to another thing. */
export const InPanel = createContext(false);
const DEPTH = "look";
const depth = (): number => { const n = (window.history.state as Record<string, unknown> | null)?.[DEPTH]; return typeof n === "number" ? n : 0; };
const here = () => window.location.pathname + window.location.search;
const write = (href: string | null, deep: number, add: boolean) => window.history[add ? "pushState" : "replaceState"]({ [DEPTH]: deep }, "", withLook(window.location.pathname, window.location.search, href));

/** The things the arrows go over: those of the list the open one was pressed in. */
let list: string[] = [];
/** What is typed in the panel and not saved, by its name. */
let typed: string | null = null;
/** Asks before typed words are lost, then goes on; set by the panel while it stands. */
let ask: ((what: string, go: () => void) => void) | null = null;
const readers = new Set<() => void>(), told = () => { for (const f of readers) f(); }, follow = (f: () => void) => { readers.add(f); return () => { readers.delete(f); }; };

/** Does it now, or once the person said that what is typed in the panel may go. */
export function panelLeave(go: () => void): void {
  if (typed && ask) ask(typed, go); else go();
}
/** A step back the person asked for or agreed to: it goes through, though the typed words stand until their form is gone. */
let agreed = false;
export function goBack(n = 1) { agreed = true; window.history.go(-n); }
export function goingBack(): boolean { const was = agreed; agreed = false; return was; }
export const panelTyped = () => typed;
export function usePanelAsk(how: (what: string, go: () => void) => void) { useEffect(() => { ask = how; return () => { ask = null; }; }, [how]); }
/** A form of the panel with something typed in it. */
export function usePanelTyped(what: string | false) { useEffect(() => { if (!what) return; typed = what; return () => { typed = null; }; }, [what]); }

/** The page's own whole list, for a table that draws a part of its rows: the arrows go over all of it, in its order. */
let whole: readonly string[] = [];
export function useLookList(hrefs: readonly string[]) { useEffect(() => { whole = hrefs; return () => { if (whole === hrefs) whole = []; }; }, [hrefs]); }

/** Opens the thing an address leads to beside the page. False = it is a page of its own, or the page on screen is where
 *  it stands: go there. `among` = the addresses of the list it was pressed in. */
export function openLook(link: string, among: readonly string[] = []): boolean {
  const to = homeOf(link);
  const page = bare(here()), thing = besideOf(page, bare(to));
  if (!thing) return false;
  const open = lookOf(window.location.search), href = keptHref(bare(to), window.location.search);
  if (open?.thing.key === thing.key && open.href === href) return true;
  panelLeave(() => {
    const own = stepsOf(whole, thing);
    list = own.some((s) => s.key === thing.key) ? own.map((s) => s.href) : [...among];
    write(href, open ? depth() + 1 : 1, true); told();
  });
  return true;
}
/** The address a neighbour is read at: on the page's own day. */
export const readAheadOf = (href: string) => onDayOf(bare(href), window.location.search);
/** To the one before or after: the same panel, so Back does not walk the list again. */
export function stepLook(href: string) { write(keptHref(bare(href), window.location.search), depth(), false); told(); }
export function closeLook() {
  const n = depth();
  if (n > 0) goBack(n); else { write(null, 0, false); told(); }
}
/** One press back inside the panel. */
export const canGoBack = () => depth() > 1;

let steps: { key: string; href: string }[] = [], stepsFor: [string[], string] | null = null;
/** The list of the arrows, for the thing open now. */
export function useSteps(href: string) {
  const read = () => {
    if (stepsFor?.[0] !== list || stepsFor[1] !== href) { const now = thingOf(href); stepsFor = [list, href]; steps = now ? stepsOf(list, now) : []; }
    return steps;
  };
  return useSyncExternalStore(follow, read, () => steps);
}
