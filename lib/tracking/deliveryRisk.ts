// The orders at risk of missing their due day (ADR 0060, #522): read off the engine's orders, never worked out here.
// The engine judges each open order (`atRisk`, `projectedFinish`, lib/tracking/engine/weeklyPlan.ts); this lists them
// per line for the assistant's tool and the morning alert. Pure.
import { isoOf } from "@/lib/domain/dates";
import { orderHref } from "@/lib/domain/links";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { cellText as text } from "./cells";
import type { OrderFigures, TrackOutput } from "./engine";
import { RISK_WORKDAYS } from "./engine/weeklyPlan";

export { RISK_WORKDAYS };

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
  /** The report day the engine judged on (ISO). */
  asOf: string | null;
  workdays: number;
  byLine: Record<ProductLine, RiskOrder[]>;
}

const LINE_OF_TAB: Record<string, ProductLine> = { TX: "TR", LV: "LV", MB: "MB" };

/** The due day the engine judged: TR's weekly sheet in force is the order's dueDate once it is in it. */
const dueOf = (o: OrderFigures) => (typeof o.dueDate === "number" ? o.dueDate : null);


export function deliveryRiskOf(out: TrackOutput, rd: number | null): DeliveryRisk {
  const byLine = Object.fromEntries(PRODUCT_LINES.map((l) => [l, [] as RiskOrder[]])) as Record<ProductLine, RiskOrder[]>;
  for (const o of out.result.orders) {
    const line = LINE_OF_TAB[o.tab];
    const due = dueOf(o);
    if (!o.atRisk || !line || due === null || typeof o.projectedFinish !== "number") continue;
    const mo = text(o.mo) || text(o.key);
    byLine[line].push({
      line, mo, lineLabel: text(o.lineLabel), product: text(o.product),
      planned: Number(o.plannedQty) || 0, done: Number(o.done) || 0, remaining: Number(o.remaining) || 0,
      due: isoOf(due), projected: isoOf(o.projectedFinish), daysAfterDue: Math.max(0, o.projectedFinish - due),
      href: orderHref({ mo, line }),
    });
  }
  for (const l of PRODUCT_LINES) byLine[l].sort((a, b) => a.due.localeCompare(b.due) || b.daysAfterDue - a.daysAfterDue || a.mo.localeCompare(b.mo));
  return { asOf: rd === null ? null : isoOf(rd), workdays: RISK_WORKDAYS, byLine };
}

/** How many orders are at risk in all. */
export const riskCount = (r: DeliveryRisk) => PRODUCT_LINES.reduce((n, l) => n + r.byLine[l].length, 0);

/** dd-mm of an ISO day, as the app's tables show a day. */
const dm = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}`;

/** The morning alert's words (Markdown): one table per line, each MO a link to the Plan Tracker. */
export function deliveryRiskMarkdown(r: DeliveryRisk, lines: readonly ProductLine[]): string {
  const parts = [`These orders are due within ${r.workdays} working days and the line's pace finishes them after it${r.asOf ? ` (papers to ${dm(r.asOf)})` : ""}.`];
  for (const l of lines) {
    if (r.byLine[l].length === 0) continue;
    parts.push(`**${l}**`, "| MO | Due | Projected | Left |", "|---|---|---|---|",
      ...r.byLine[l].map((o) => `| [${o.mo}](${o.href}) | ${dm(o.due)} | ${dm(o.projected)} | ${o.remaining} of ${o.planned} |`));
  }
  parts.push("Projected = what the line still has to make up to this order, by plan rank, over its target a day.");
  return parts.join("\n");
}
