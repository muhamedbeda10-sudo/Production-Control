// The orders at risk of missing their due day (ADR 0062, #522): read off the engine's orders, never worked out here.
// The engine judges each open order (`atRisk`, `projectedFinish`, lib/tracking/engine/weeklyPlan.ts); this lists them
// per line for the assistant's tool and the morning alert. Pure.
import { isoOf } from "@/lib/domain/dates";
import { orderHref } from "@/lib/domain/links";
import { formatDayShort } from "@/lib/domain/format";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { cellText as text } from "./cells";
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
  byLine: Record<ProductLine, RiskOrder[]>;
}


export function deliveryRiskOf(out: TrackOutput, rd: number | null): DeliveryRisk {
  const byLine = Object.fromEntries(PRODUCT_LINES.map((l) => [l, [] as RiskOrder[]])) as Record<ProductLine, RiskOrder[]>;
  for (const o of out.result.orders) {
    // an order at risk has the due day it was judged on (TR's: the weekly sheet in force) and a projection
    if (!o.atRisk || typeof o.projectedFinish !== "number") continue;
    const line = screenLineOf(o.tab)!, due = o.dueDate as number;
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

/** How many orders are at risk on these lines (all three by default). */
export const riskCount = (r: DeliveryRisk, lines: readonly ProductLine[] = PRODUCT_LINES) => lines.reduce((n, l) => n + r.byLine[l].length, 0);


/** The morning alert's words (Markdown): one table per line, each MO a link to the Plan Tracker. */
export function deliveryRiskMarkdown(r: DeliveryRisk, lines: readonly ProductLine[]): string {
  const parts = [`These orders are due within ${r.workdays} working days and the line's pace finishes them after it${r.asOf ? ` (as of ${formatDayShort(r.asOf)})` : ""}.`];
  for (const l of lines) {
    if (r.byLine[l].length === 0) continue;
    parts.push(`**${l}**`, "| MO | Due | Projected | Left |", "|---|---|---|---|",
      ...r.byLine[l].map((o) => `| [${o.mo}](${o.href}) | ${formatDayShort(o.due)} | ${formatDayShort(o.projected)} | ${o.remaining} of ${o.planned} |`));
  }
  parts.push("Projected = what the line still has to make up to this order, by plan rank, over its target a day.");
  return parts.join("\n");
}
