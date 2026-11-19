"use client";

// A right-click that is really a finger's long press (Android's own, or an
// iPhone's through components/TouchLongPress) — and the flag the AI ring
// (components/AiRing) puts on the page while it answers those: then "Ask AI"
// anywhere (components/AskAi) leaves the long press to the ring, whose centre
// asks about what was pressed.

export const AI_RING_FLAG = "aiRing";

export function isTouchMenu(e: MouseEvent): boolean {
  const pointer = (e as PointerEvent).pointerType;
  return pointer ? pointer === "touch" : window.matchMedia("(hover: none)").matches;
}

/** What the ring never opens on: a link (a middle click opens it in a new
 *  tab, a long press keeps "Ask AI" and its link entries), a field, a dialog. */
export const AI_RING_SKIP = "a[href], input, textarea, select, [contenteditable], .ai-ring-layer, [role=dialog]";

/** The AI ring answers a long press on this element (it is on, and the element is not one it leaves alone). */
export const ringTakesLongPress = (el: Element): boolean => document.documentElement.dataset[AI_RING_FLAG] === "on" && !el.closest(AI_RING_SKIP);
