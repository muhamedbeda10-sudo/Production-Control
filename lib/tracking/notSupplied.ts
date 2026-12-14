// Finished but not on the MTR (#628 phase 5): a transformer order whose units the papers finish in full while the MTR
// has supplied fewer to Area 2. Either the supply lags or the MTR misses a row: either way someone looks. Read off the
// engine's orders (done = whole units finished, deliveredToDate = the MTR's units), never worked out again here. TR only:
// panels and meter boxes have no MTR. Pure.
import { orderHref } from "@/lib/domain/links";
import { formatFigure } from "@/lib/domain/format";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { cellText as text } from "./cells";
import { emptyByLine, lineTables, type ByLine } from "./watchList";
import type { TrackOutput } from "./engine";

export interface NotSuppliedOrder { line: "TR"; mo: string; product: string; planned: number; done: number; supplied: number; waiting: number; href: string }
export interface NotSupplied { byLine: ByLine<NotSuppliedOrder> }

export function notSuppliedOf(out: TrackOutput): NotSupplied {
  const byLine = emptyByLine<NotSuppliedOrder>();
  for (const o of out.result.orders) {
    if (screenLineOf(o.tab) !== "TR" || !(o.plannedQty > 0) || o.done < o.plannedQty || typeof o.deliveredToDate !== "number") continue;
    const supplied = o.deliveredToDate;
    if (supplied >= o.plannedQty) continue;
    const mo = text(o.mo) || text(o.key);
    byLine.TR.push({ line: "TR", mo, product: text(o.product), planned: o.plannedQty, done: o.done, supplied, waiting: o.plannedQty - supplied, href: orderHref({ mo, line: "TR" }) });
  }
  byLine.TR.sort((a, b) => b.waiting - a.waiting || a.mo.localeCompare(b.mo));
  return { byLine };
}

export const notSuppliedMarkdown = (n: NotSupplied, lines: readonly ProductLine[]): string => lineTables(n.byLine, lines, {
  intro: "These transformer orders are finished in full on the papers, but the MTR has supplied fewer to Area 2.",
  header: ["MO", "Planned", "Supplied", "Waiting"],
  row: (o) => [`[${o.mo}](${o.href})`, formatFigure(o.planned), formatFigure(o.supplied), formatFigure(o.waiting)],
  note: "Check the MTR sheet has their rows, or send the units to Area 2.",
});
