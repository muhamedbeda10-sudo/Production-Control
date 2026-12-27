"use client";

import { useEffect } from "react";
import { Explains as Card, type Meaning } from "hadi-ui";
import { meaningOf, saidOn, type Said, type SaidOn } from "@/lib/tracking/explains";
import { Look } from "./look/Look";
import { lookAt } from "./look/lookAt";
import { askLook } from "./look/useLook";

const wordsOf = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const meaning = (word: string, { counts, rule, source, tone }: Said, more?: Partial<Meaning>): Meaning => ({ title: word, counts, rule, source, tone, ...more });

/** The name of the column a cell stands in. */
function columnWord(el: HTMLElement): string {
  const table = el.closest(".hd-table-wrap,table");
  return wordsOf(table?.querySelector(`thead [data-column="${CSS.escape(el.dataset.column ?? "")}"]`) ?? el.querySelector("dt"));
}
/** What the cell's figure means, in a line under its look: its state's word first, else its column's. */
function lineOf(el: Element, on: SaidOn | null): string | undefined {
  const cell = el.closest<HTMLElement>("[data-column]");
  if (!cell) return undefined;
  for (const word of [wordsOf(cell.querySelector(".hd-status,.hd-badge")), columnWord(cell)]) {
    const said = word ? meaningOf(on, word) : null;
    if (said) return `${word}: ${said.counts.replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase())}`;
  }
  return undefined;
}

/** What stands under the hand. A thing the app knows more of (an order, a row, a machine, a line, a type, a department)
 *  is drawn; a head and a state say what their word means. A plain cell with nothing new to say has no card. */
function find(el: Element): Meaning | null {
  const on = saidOn(location.pathname, new URLSearchParams(location.search)), at = lookAt(el, new URL(location.href));
  if (at) return { title: at.name, body: <Look key={JSON.stringify(at.ask)} ask={at.ask} name={at.name} says={at.link ? undefined : lineOf(el, on)} /> };
  if (!on) return null;
  const row = el.closest<HTMLElement>("[data-key]");
  if (el.matches(".hd-status,.hd-badge")) {
    const cell = el.closest("[data-column]");
    // inside a cell with a look, the look speaks
    if (cell && lookAt(cell, new URL(location.href))) return null;
    const word = wordsOf(el), said = meaningOf(on, word);
    return said && meaning(word, said);
  }
  if (!(el instanceof HTMLElement) || !el.dataset.column) return null;
  if (!row) { const word = el.matches("th") ? wordsOf(el) : columnWord(el), said = meaningOf(on, word); return said && meaning(word, said); }
  // the card takes the place of what the cell itself says on hover, so it says it
  const own = (el.matches("[title]") ? el : el.querySelector("[title]"))?.getAttribute("title"), word = columnWord(el), said = meaningOf(on, word), first = row.querySelector("[data-column]");
  if (!own || !said || wordsOf(el).includes(own)) return null;
  return { title: word, of: first && first !== el ? wordsOf(first.querySelector("b,a") ?? first) : undefined, facts: [{ label: "Here", value: own }], rule: said.counts };
}

/** How long the hand rests before its look is asked for: before the card opens, so that it opens with it. */
const AHEAD_MS = 110;

/** The one card of the application (#1317, #1355): a mouse that rests, a finger's tap on what does nothing else, or "?" opens it. */
export default function Explains() {
  useEffect(() => {
    let rest: ReturnType<typeof setTimeout> | undefined, last: Element | null = null;
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.target === last || !(e.target instanceof Element)) return;
      last = e.target;
      clearTimeout(rest);
      const from = e.target;
      rest = setTimeout(() => {
        const here = new URL(location.href);
        for (let el: Element | null = from; el && !el.classList.contains("hd-root"); el = el.parentElement) { const at = lookAt(el, here); if (at) { askLook(at.ask); return; } }
      }, AHEAD_MS);
    };
    document.addEventListener("pointerover", over, { passive: true });
    return () => { clearTimeout(rest); document.removeEventListener("pointerover", over); };
  }, []);
  return <Card find={find} />;
}
