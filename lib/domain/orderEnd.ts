// The one expected finish of an order (R035, ADR 0148): the day its last component is through its last station, off the
// one calculation every page reads (lib/tracking/finishFlow.ts), and the words every page says it in. Pure.
import { formatDayShort } from "./format";
import { PRODUCT_LINES, type ProductLine } from "./lines";

export interface OrderEnd {
  /** ISO; null = no component of it can be dated. With `unknown` it is the soonest it can be, not the day. */ day: string | null;
  /** The component and the station that set it. */ component: string | null; at: string | null;
  /** Its components that cannot be dated: too few papers at a station they still need. */ unknown: { component: string; at: string | null }[];
}
/** A component's finish, as the calculation gives it. */
export interface PartEnd { line: ProductLine; mo: string; component: string; finish: string | null; holdStage: string | null }

export const endKey = (line: ProductLine, mo: string) => `${line}|${mo.toUpperCase()}`;

/** Several finishes as one: the last day of them, with everything that cannot be dated. */
export function lastEnd(ends: readonly OrderEnd[]): OrderEnd | null {
  if (!ends.length) return null;
  const last = ends.reduce((a, b) => ((b.day ?? "") > (a.day ?? "") ? b : a));
  return { ...last, unknown: ends.flatMap((e) => e.unknown) };
}

/** Every open order's one expected finish, by `endKey`. */
export function orderEnds(parts: readonly PartEnd[]): Map<string, OrderEnd> {
  const by = new Map<string, OrderEnd[]>();
  for (const p of parts) {
    const k = endKey(p.line, p.mo), one = { component: p.component, at: p.holdStage };
    by.set(k, [...(by.get(k) ?? []), p.finish === null ? { day: null, component: null, at: null, unknown: [one] } : { day: p.finish, ...one, unknown: [] }]);
  }
  return new Map([...by].map(([k, ends]) => [k, lastEnd(ends)!]));
}

/** The expected finish in words: "4 Jan"; "Not before 4 Jan" when a component of it cannot be dated; "Not known yet". */
export const endSays = (e: OrderEnd | null | undefined): string => (!e?.day ? "Not known yet" : e.unknown.length ? `Not before ${formatDayShort(e.day)}` : formatDayShort(e.day));

/** The same as a sentence of its own: "Expected 4 Jan". */
export const expectedSays = (e: OrderEnd): string => (e.day && !e.unknown.length ? `Expected ${endSays(e)}` : endSays(e));

/** An order with its due day, as what will be late is judged (R015). */
export interface DueOrder { line: ProductLine; mo: string; /** Still open and not late. */ open: boolean; due: string | null; /** Due within the engine's three working days, and past them at its line's target. */ atRisk: boolean }
/** The orders that will be late on the pages (R015), with their expected finish: open, not late, and expected after their due
 *  day, a transformer's however far that is; a panel's or a meter box's only when its day is near. */
export function willBeLate(orders: readonly DueOrder[], ends: ReadonlyMap<string, OrderEnd>): Record<ProductLine, Map<string, string>> {
  const out = Object.fromEntries(PRODUCT_LINES.map((l) => [l, new Map<string, string>()])) as Record<ProductLine, Map<string, string>>;
  for (const o of orders) {
    const day = ends.get(endKey(o.line, o.mo))?.day;
    if (o.open && day && o.due && day > o.due && (o.line === "TR" || o.atRisk)) out[o.line].set(o.mo.toUpperCase(), day);
  }
  return out;
}
