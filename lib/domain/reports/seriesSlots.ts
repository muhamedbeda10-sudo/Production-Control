// The colour of a chart's series follows what it names, never its place in the rows (#1333): within a line, a component
// and a shift keep one colour on every chart of every report, on the screen and in its Excel file. Three lines have more
// components than there are colours: a chart of several lines gives a second one of a slot the first that is free. A slot = a colour of the palette
// (`--viz-N` in charts.css, the Excel look's `series`), from 0. Pure.
import { OTHER_NAME } from "@/lib/domain/aiChart";
import { componentName } from "@/lib/domain/componentName";

/** A line's components, most made first; two of one line, or of two lines one cutting machine makes, never share a slot. */
const SLOT: Readonly<Record<string, number>> = {
  // both shifts, as the definitions colour them
  Day: 0, Night: 1,
  // transformers
  Core: 0, "Top Cover": 1, Tank: 2, "Cable Box": 3, "Mono Box": 4, "Arrester Bracket": 5, Fins: 6,
  // meter boxes
  BODY: 0, "M. D.": 1, "IN. D. T": 2, "IN. D. B": 3, BOTT: 4, "HNG COV": 5, Glass: 6, Aluminum: 7,
  // LV panels: the punches make them beside the inner doors
  ENCLOSURE: 1, "SKID BASE": 4,
};
const OWN = new Map(Object.entries(SLOT).map(([k, slot]) => [componentName(k).toLowerCase(), slot]));
const ownSlot = (name: string): number | undefined => OWN.get(componentName(name).toLowerCase());

/** The slot of what is no one thing: the neutral. */
export const NO_SLOT = -1;

/** Each series' slot, in the order given: its own when it has one, else the first none of them takes; the summed rest
 *  ("Other") has none and is drawn neutral. A chart that names
 *  no component and no shift takes the slots in order, as before. */
export function seriesSlots(names: readonly string[]): number[] {
  const used = new Set<number>(), out: (number | undefined)[] = names.map((n) => {
    const s = n === OTHER_NAME ? NO_SLOT : ownSlot(n);
    if (s === NO_SLOT) return s;
    if (s === undefined || used.has(s)) return undefined;
    used.add(s);
    return s;
  });
  let next = 0;
  return out.map((s) => {
    if (s !== undefined) return s;
    while (used.has(next)) next++;
    used.add(next);
    return next;
  });
}

/** The series in their colours' order, so a stack has the same thing at its foot on every chart; the rest after them, as met. */
export function inSlotOrder(names: readonly string[]): string[] {
  return names.map((name, i) => ({ name, i, at: ownSlot(name) ?? Infinity })).sort((a, b) => (a.at === b.at ? a.i - b.i : a.at - b.at)).map((x) => x.name);
}
