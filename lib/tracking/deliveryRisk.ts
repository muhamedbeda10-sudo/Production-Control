// The orders at risk of missing their due day (ADR 0062, #522): read off the engine's orders, never worked out here.
// The engine judges each open order (`atRisk`, `projectedFinish`, lib/tracking/engine/weeklyPlan.ts); this lists them
// per line for the assistant's tool and the morning alert, and beside it what the pages call "will be late". Pure.
import { isoOf } from "@/lib/domain/dates";
import { orderHref } from "@/lib/domain/links";
import { formatDayShort } from "@/lib/domain/format";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { cellText as text } from "./cells";
import { emptyByLine, lineTables, type ByLine } from "./watchList";
import { RISK_WORKDAYS, type TrackOutput } from "./engine";

/** One order at risk, as the tool and the alert show it. Days are ISO. */
export interface RiskOrder {
  line: ProductLine;
  mo: string;
  /** The line label of the plan (Tank, USS, ...) — what the line's target a day is set for. */
  lineLabel: string;
  product: string;
  planned: number;
  done: number;
  remaining: number;
  due: string;
  projected: string;
  /** Calendar days the projection runs past the due day. */
  daysAfterDue: number;
  href: string;
}

export interface DeliveryRisk {
  /** The day the engine judged on (ISO): today on the factory clock, the papers to date. */
  asOf: string | null;
  workdays: number;
  byLine: ByLine<RiskOrder>;
}

type Order = TrackOutput["result"]["orders"][number];

/** An order with a due day and a projection, as the lists show it. */
const riskOrder = (o: Order): RiskOrder => {
  const line = screenLineOf(o.tab)!, due = o.dueDate as number, finish = o.projectedFinish as number, mo = text(o.mo) || text(o.key);
  return {
    line, mo, lineLabel: text(o.lineLabel), product: text(o.product),
    planned: Number(o.plannedQty) || 0, done: Number(o.done) || 0, remaining: Number(o.remaining) || 0,
    due: isoOf(due), projected: isoOf(finish), daysAfterDue: Math.max(0, finish - due),
    href: orderHref({ mo, line }),
  };
};
function byLineOf(orders: readonly Order[]): ByLine<RiskOrder> {
  const byLine = emptyByLine<RiskOrder>();
  for (const o of orders) { const r = riskOrder(o); byLine[r.line].push(r); }
  for (const l of PRODUCT_LINES) byLine[l].sort((a, b) => a.due.localeCompare(b.due) || b.daysAfterDue - a.daysAfterDue || a.mo.localeCompare(b.mo));
  return byLine;
}

/** The orders at risk: due within RISK_WORKDAYS working days and projected after it, as the engine judges (the KPIs, the
 *  reports and the morning alert). An order at risk has the due day it was judged on and a projection. */
export const deliveryRiskOf = (out: TrackOutput, rd: number | null): DeliveryRisk => ({
  asOf: rd === null ? null : isoOf(rd), workdays: RISK_WORKDAYS,
  byLine: byLineOf(out.result.orders.filter((o) => o.atRisk && typeof o.projectedFinish === "number")),
});

/** The orders the pages say will be late (R015, ADR 0141): a transformer order still open, not late, and projected after
 *  its due day however far that is; a panel's and a meter box's stays the engine's own word, since their plans are due
 *  on one day and nearly all of them would be named (Plans says that in one line). */
export function willBeLateOf(out: TrackOutput): ByLine<RiskOrder> {
  const seen = new Set<string>();
  return byLineOf(out.result.orders.filter((o) => {
    if (screenLineOf(o.tab) !== "TR") return o.atRisk && typeof o.projectedFinish === "number";
    // the engine projects an order that is late or still open; an MO on two plan rows is one order
    if (o.status !== "In Progress" || typeof o.projectedFinish !== "number" || typeof o.dueDate !== "number" || o.projectedFinish <= o.dueDate) return false;
    const mo = text(o.mo).toUpperCase(), fresh = !mo || !seen.has(mo);
    seen.add(mo);
    return fresh;
  }));
}

/** The morning alert's words (Markdown): one table per line, each MO a link to the Plan Tracker. */
export const deliveryRiskMarkdown = (r: DeliveryRisk, lines: readonly ProductLine[]): string => lineTables(r.byLine, lines, {
  intro: `These orders are due within ${r.workdays} working days and the line's pace finishes them after it${r.asOf ? ` (as of ${formatDayShort(r.asOf)})` : ""}.`,
  header: ["MO", "Due", "Projected", "Left"],
  row: (o) => [`[${o.mo}](${o.href})`, formatDayShort(o.due), formatDayShort(o.projected), `${o.remaining} of ${o.planned}`],
  note: "Projected = what the line still has to make up to this order, by plan rank, over its target a day.",
});
