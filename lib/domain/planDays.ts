// What happened to a month plan on one day, in words (the Plans tab, ADR 0134). Pure, and light enough for the browser: the
// reading of the rows is lib/tracking/planHistory.ts.
import { formatFigure } from "./format";

/** The first day an order brought in keeps its file and its day. Before it the plans came from the sheet. */
export const PLAN_HISTORY_FROM = "2026-12-09";

export interface PlanMove { kind: "added" | "changed" | "cancelled" | "moved"; mo: string; units: number; words: string; reason: string; /** Which fields changed, by their names alone. */ fields?: string[]; /** The quantity before, where it changed. */ was?: number }
export interface PlanDay { day: string; /** The file it came from; null = typed. */ file: string | null; moves: PlanMove[] }

const orders = (n: number) => `${formatFigure(n)} ${n === 1 ? "order" : "orders"}`;
/** A day of a plan in one line: "27 orders added, 139 units. 4 corrected". */
export function planDayWords(d: PlanDay): string {
  const of = (k: PlanMove["kind"]) => d.moves.filter((m) => m.kind === k), added = of("added"), units = added.reduce((n, m) => n + m.units, 0);
  const said = [
    added.length ? `${orders(added.length)} added${d.file ? "" : " by hand"}, ${formatFigure(units)} ${units === 1 ? "unit" : "units"}` : "",
    of("moved").length ? `${orders(of("moved").length)} moved here from an earlier plan` : "",
    of("changed").length ? `${orders(of("changed").length)} corrected` : "",
    of("cancelled").length ? `${orders(of("cancelled").length)} cancelled` : "",
  ].filter(Boolean);
  return said.join(". ");
}
