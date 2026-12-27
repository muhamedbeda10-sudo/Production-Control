"use client";

import { useSyncExternalStore } from "react";
import { ROWS_MOST, rowSaid } from "@/lib/domain/assistant/picked";

// The rows ticked in the page's table, read off the page: every table is Hadi's, so no page has to hand them over. On a
// phone the rows are cards. A long list draws only the rows in view, so the words of a ticked row are kept while it is
// away.

const ROW = ".hd-main tr[data-key][aria-selected]", CARD = ".hd-main .hd-cards > li[data-key]:has(> .hd-card-head > input)";
const kept = new Map<string, string>();

/** How many are ticked, by the table's own count: it knows the rows out of view too. */
const count = (): number => [...document.querySelectorAll(".hd-main .hd-bulk > strong")].reduce((n, x) => n + Number(x.textContent?.replace(/\D/g, "") || 0), 0);

/** The words of a cell as they are seen: without those that name a button in it to a screen reader. */
function seen(cell: HTMLElement): string {
  return [...cell.querySelectorAll<HTMLElement>("button .hd-sr")].reduce((said, x) => said.replace(x.innerText, " "), cell.innerText);
}
function rowWords(row: HTMLTableRowElement): string {
  const heads = [...(row.closest("table")?.tHead?.rows ?? [])].at(-1)?.cells;
  return rowSaid([...row.cells].map((c, i) => ({ head: heads?.[i] ? seen(heads[i]) : "", said: seen(c) })));
}
function cardWords(card: HTMLElement): string {
  const first = card.querySelector<HTMLElement>(".hd-card-head > .hd-grow");
  return rowSaid([{ head: "", said: first ? seen(first) : "" }, ...[...card.querySelectorAll<HTMLElement>(":scope > dl > div")].map((d) => ({ head: d.querySelector("dt")?.innerText ?? "", said: seen(d.querySelector("dd") ?? d) }))]);
}

/** Keeps the words of what is ticked in view. `anew`: also of the rows read before, which may have changed since. */
function keep(anew: boolean): void {
  if (!count()) { kept.clear(); return; }
  const one = (el: HTMLElement, on: boolean, words: () => string) => {
    const key = el.dataset.key!;
    if (!on) kept.delete(key); else if (anew || !kept.has(key)) kept.set(key, words());
  };
  for (const r of document.querySelectorAll<HTMLTableRowElement>(ROW)) one(r, r.getAttribute("aria-selected") === "true", () => rowWords(r));
  for (const c of document.querySelectorAll<HTMLElement>(CARD)) one(c, !!c.querySelector<HTMLInputElement>(":scope > .hd-card-head > input")?.checked, () => cardWords(c));
}

function subscribe(tell: () => void): () => void {
  let frame = 0;
  const look = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { keep(false); tell(); }); };
  const eye = new MutationObserver(look);
  eye.observe(document.querySelector(".hd-main") ?? document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-selected"] });
  look();
  return () => { cancelAnimationFrame(frame); eye.disconnect(); kept.clear(); };
}
const none = () => 0;
export const usePickedCount = (): number => useSyncExternalStore(subscribe, count, none);

/** The ticked rows, each in the page's words. */
export function pickedRows(): string[] {
  keep(true);
  return [...kept.values()].filter(Boolean).slice(0, ROWS_MOST);
}
