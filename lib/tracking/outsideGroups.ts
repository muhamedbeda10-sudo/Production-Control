// The work outside the orders, gathered by what was made (R012, ADR 0090): a kind, a line and a unit never add up with
// another. Pure.
import type { ProductLine } from "@/lib/domain/lines";
import type { Fit } from "./looseFits";
import type { LogEntry } from "./recordingLog";
import { OUTSIDE, type Outside } from "./rowPlaces";

interface PlanHome { line: ProductLine; bom: string }
/** One paper row's part outside the orders. */
export interface OutsideRow { id: number; day: string; shift: string; line: ProductLine; stage: string; machine: string; what: string; unit: string; kind: Outside; n: number; sheets: boolean; mo: string; note: string; recording: number | null;
  /** Pieces over the orders: the BoMs that could take them (looseFits.ts), whether the whole row is over, and the row to fix.
   *  `home` = the BoM by its name on the plan, whose page opens (a box's paper writes its FG); none when no plan holds it. */
  home?: PlanHome | null; fits?: (Fit & { home: PlanHome })[]; whole?: boolean; entry?: LogEntry }
export interface OutsideGroup { key: string; what: string; kind: Outside; line: ProductLine; sheets: boolean; n: number; units: string[]; machines: string[]; stages: string[]; mos: string[]; /** Oldest first. */ days: string[]; /** Newest first. */ rows: OutsideRow[] }

/** Kind by kind, the most first in each. */
export function outsideGroups(rows: readonly OutsideRow[]): OutsideGroup[] {
  const by = Map.groupBy(rows, (r) => `${r.kind}|${r.line}|${r.what}${r.sheets ? "|sheets" : ""}`);
  const of = (own: readonly OutsideRow[], k: "unit" | "machine" | "stage" | "mo" | "day") => [...new Set(own.map((r) => r[k]).filter(Boolean))];
  return [...by].map(([key, own]): OutsideGroup => ({
    key, what: own[0].what, kind: own[0].kind, line: own[0].line, sheets: own[0].sheets, n: own.reduce((n, r) => n + r.n, 0),
    units: of(own, "unit"), machines: of(own, "machine"), stages: of(own, "stage"), mos: of(own, "mo"), days: of(own, "day").sort(), rows: [...own].sort((a, b) => b.day.localeCompare(a.day) || b.n - a.n),
  })).sort((a, b) => OUTSIDE.indexOf(a.kind) - OUTSIDE.indexOf(b.kind) || b.n - a.n);
}
