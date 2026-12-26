"use client";

import { Explains as Card, type Meaning } from "hadi-ui";
import { meaningOf, saidOn, type Said } from "@/lib/tracking/explains";

const wordsOf = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const meaning = (word: string, { counts, rule, source, tone }: Said, more?: Partial<Meaning>): Meaning => ({ title: word, counts, rule, source, tone, ...more });

/** What stands under the hand, by the words of the page on screen: a state, else a cell or head by its column's name.
 *  What the cell itself says on hover comes along, for the card takes the place of that hover. */
function find(el: Element): Meaning | null {
  const on = saidOn(location.pathname, new URLSearchParams(location.search));
  if (!on) return null;
  if (el.matches(".hd-status,.hd-badge")) {
    const word = wordsOf(el), said = meaningOf(on, word);
    return said && meaning(word, said);
  }
  const column = el instanceof HTMLElement ? el.dataset.column : undefined;
  if (!column) return null;
  const row = el.closest<HTMLElement>("[data-key]"), table = el.closest(".hd-table-wrap,table");
  const head = el.matches("th") && !row ? el : table?.querySelector(`thead [data-column="${CSS.escape(column)}"]`) ?? el.querySelector("dt");
  const word = wordsOf(head), said = meaningOf(on, word);
  if (!said) return null;
  if (!row) return meaning(word, said);
  const own = (el.matches("[title]") ? el : el.querySelector("[title]"))?.getAttribute("title"), first = row.querySelector("[data-column]");
  const text = wordsOf(el.querySelector("dd") ?? el), figure = el instanceof HTMLElement && !!el.dataset.kind && /\d/.test(text) && text.length < 16;
  return meaning(word, said, { of: first && first !== el ? wordsOf(first.querySelector("b,a") ?? first) : undefined, value: figure ? { text } : undefined, facts: own && !text.includes(own) ? [{ label: "Here", value: own }] : undefined });
}

/** The one card of the application (#1317): a mouse that rests, a finger's tap on what does nothing else, or "?" opens it. */
export default function Explains() {
  return <Card find={find} />;
}
