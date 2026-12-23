"use client";

import { useEffect } from "react";
import { hydrated } from "@/components/tableDom";

// A table scrolls inside its own frame, which app/(now)/globals.css caps at a share
// of the screen. Where the frame is the page's last block — the table a page
// is about — that cap stopped it short of the window's bottom edge. This lets
// that one frame down to the bottom instead (--fill-h), so the page fits the
// window and the table runs to its foot. A frame with less room than that
// (charts or cards above it, more blocks under it) keeps the cap and the page
// scrolls, as before; so does one that sets its own max-h-*, sits in another
// scroller or a dialog. Only the last frame is let down, with one that stands beside
// it: the room of one above it would hang on the height of the one below.

/** Less room than this share of the window: keep the cap. */
const MIN_SHARE = 0.5;
const FRAME = "div.overflow-x-auto:has(> table)"; // the frames app/(now)/globals.css caps

function scrollsInside(el: HTMLElement, main: HTMLElement): boolean {
  for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.position === "fixed" || /auto|scroll/.test(s.overflowY)) return true;
  }
  return false;
}

/** A block that stands beside the page's content down to the window's foot (the paper docked beside the Log,
 *  components/PaperViewer PaperDock): it carries nothing under the table, so it is not measured. */
export const FILL_BESIDE = "data-fill-beside";

/** Where what the page carries under `frame` ends: the blocks after it, and the room its own blocks keep at their foot.
 *  What stands beside the frame (Records' papers, the checks beside a report, a list next to this one) carries nothing
 *  under it, however long it is. Counted, it took its length off the table and gave it back at the next measure, so the
 *  table jumped between two heights (#1265). */
function bottomUnder(el: Element, frame: HTMLElement): number {
  // fixed windows (the assistant, the inbox) and hidden blocks have no offsetParent
  if (!(el instanceof HTMLElement) || el.offsetParent === null || el.hasAttribute(FILL_BESIDE)) return -Infinity;
  // a block out of the flow (a screen reader's live line, sr-only) carries nothing under the table (Beda 16-12: the Log's
  // table stopped 130 px short of the window's foot)
  const s = getComputedStyle(el);
  if (s.position === "absolute") return -Infinity;
  const r = el.getBoundingClientRect();
  if (el === frame) return r.bottom;
  if (!el.contains(frame)) {
    const f = frame.getBoundingClientRect();
    return r.right <= f.left + 1 || r.left >= f.right - 1 ? -Infinity : r.bottom;
  }
  const foot = (parseFloat(s.paddingBottom) || 0) + (parseFloat(s.borderBottomWidth) || 0);
  return Math.max(...[...el.children].map((c) => bottomUnder(c, frame))) + foot;
}

/** Sizes the page's last frame; true when it is still waiting to be hydrated. `watch` is given each block from the
 *  frame up to <main>: a block above the frame growing or shrinking (a strip wrapping onto two lines while a paper
 *  is docked beside, a tab's own bar) moves the frame's top while <main>, stretched to the window, keeps its size. */
function fit(main: HTMLElement, force: boolean, watch: (el: Element) => void): boolean {
  const frames = [...main.querySelectorAll<HTMLElement>(FRAME)];
  const last = frames.findLast((el) => el.offsetParent !== null && !/(^|\s|:)!?max-h-/.test(el.className) && !scrollsInside(el, main));
  if (last && !force && !hydrated(last)) return true;
  for (let p: Element | null = last ?? null; p && p !== main; p = p.parentElement) watch(p);
  for (const c of main.children) watch(c);
  if (!last) {
    for (const el of frames) el.style.removeProperty("--fill-h");
    return false;
  }

  // the last frame, and one that stands beside it (Handover's two lists): each runs to the foot in its own column
  const at = last.getBoundingClientRect();
  const fills = frames.filter((el) => {
    if (el === last) return true;
    const r = el.getBoundingClientRect();
    return el.offsetParent !== null && (r.right <= at.left + 1 || r.left >= at.right - 1) && r.top < at.bottom && r.bottom > at.top && !scrollsInside(el, main);
  });
  const padBottom = parseFloat(getComputedStyle(main).paddingBottom) || 0;
  const rooms = fills.map((el) => {
    // <main> itself stretches to the window when the page is short, so its own bottom would only measure the stretch
    const contentBottom = Math.max(...[...main.children].map((c) => bottomUnder(c, el)));
    const r = el.getBoundingClientRect();
    // with the page scrolled to its top: the window under the frame's top,
    // less whatever the page carries below it
    return window.innerHeight - (r.top + window.scrollY) - (contentBottom - r.bottom) - padBottom;
  });
  // the writes after every read: one layout, not one per frame
  for (const el of frames) if (!fills.includes(el)) el.style.removeProperty("--fill-h");
  fills.forEach((el, i) => {
    if (rooms[i] >= window.innerHeight * MIN_SHARE) el.style.setProperty("--fill-h", `${Math.floor(rooms[i])}px`);
    else el.style.removeProperty("--fill-h");
  });
  return false;
}

/** A change that can bring or take a table: not rows re-rendered inside one
 *  (a frame never sits in a table), nor anything in the assistant's or the
 *  inbox's window. */
function movesTables(records: MutationRecord[]): boolean {
  return records.some((m) => {
    if (!(m.target instanceof Element) || m.target.closest("table, .ai-pop")) return false;
    const brings = (n: Node) => n instanceof Element && (n.matches(FRAME) || !!n.querySelector(FRAME));
    return [...m.addedNodes].some(brings) || [...m.removedNodes].some(brings);
  });
}

const RETRY_MS = 250;
/** A frame still not hydrated after this many passes is left as it is. */
const RETRIES = 40;

/** Mounted once in the layout, inside <main>; renders nothing. */
export function TableFill() {
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    // <main> is hydrated before this runs; were React to stop marking what it
    // owns, nothing would ever count as hydrated — so then nothing waits
    const force = !hydrated(main);
    let frame = 0;
    let retry = 0;
    let retries = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!fit(main, force, watch)) retries = 0;
        // hydrating changes nothing the observers below would see
        else if (!retry && retries < RETRIES) {
          retries++;
          retry = window.setTimeout(() => { retry = 0; schedule(); }, RETRY_MS);
        }
      });
    };
    schedule();
    // the page's content changing size (a filter bar wrapping, a new page),
    // a table coming or going and the window resizing all move the room left
    const resize = new ResizeObserver(schedule);
    resize.observe(main);
    // the blocks around the frame (observing one twice changes nothing; a block gone is dropped by the browser)
    const watched = new WeakSet<Element>();
    function watch(el: Element) { if (!watched.has(el)) { watched.add(el); resize.observe(el); } }
    const mutate = new MutationObserver((records) => { if (movesTables(records)) schedule(); });
    mutate.observe(main, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(retry);
      resize.disconnect();
      mutate.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return null;
}
