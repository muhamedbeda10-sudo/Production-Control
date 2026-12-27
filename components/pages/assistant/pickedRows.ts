"use client";

import { useSyncExternalStore } from "react";
import { ROWS_MOST, rowSaid } from "@/lib/domain/assistant/picked";

// The rows ticked in the page's table, read off the page: every table is Hadi's, so no page has to hand them over. On a
// phone the rows are cards.

const ROW = '.hd-main tr[data-key][aria-selected="true"]', CARD = ".hd-main .hd-cards > li[data-key]:has(> .hd-card-head > input:checked)";

/** How many are ticked, by the table's own count: it knows the rows out of view too. */
const count = (): number => [...document.querySelectorAll(".hd-main .hd-bulk > strong")].reduce((n, x) => n + Number(x.textContent?.replace(/\D/g, "") || 0), 0);

function subscribe(tell: () => void): () => void {
  let frame = 0;
  const seen = new MutationObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(tell); });
  seen.observe(document.querySelector(".hd-main") ?? document.body, { subtree: true, childList: true, characterData: true });
  return () => { cancelAnimationFrame(frame); seen.disconnect(); };
}
const none = () => 0;
export const usePickedCount = (): number => useSyncExternalStore(subscribe, count, none);

/** The words of a cell as they are seen: without those that name a button in it to a screen reader. */
function seen(cell: HTMLElement): string {
  return [...cell.querySelectorAll<HTMLElement>("button .hd-sr")].reduce((said, x) => said.replace(x.innerText, " "), cell.innerText);
}

/** The ticked rows in view, each in the page's words. */
export function pickedRows(): string[] {
  const rows = [...document.querySelectorAll<HTMLTableRowElement>(ROW)].map((row) => {
    const heads = [...(row.closest("table")?.tHead?.rows ?? [])].at(-1)?.cells;
    return rowSaid([...row.cells].map((c, i) => ({ head: heads?.[i] ? seen(heads[i]) : "", said: seen(c) })));
  });
  const cards = [...document.querySelectorAll<HTMLElement>(CARD)].map((card) => {
    const first = card.querySelector<HTMLElement>(".hd-card-head > .hd-grow");
    return rowSaid([{ head: "", said: first ? seen(first) : "" }, ...[...card.querySelectorAll<HTMLElement>(":scope > dl > div")].map((d) => ({ head: d.querySelector("dt")?.innerText ?? "", said: seen(d.querySelector("dd") ?? d) }))]);
  });
  return [...rows, ...cards].filter(Boolean).slice(0, ROWS_MOST);
}
