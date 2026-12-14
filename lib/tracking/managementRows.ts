import type { ProductLine } from "@/lib/domain/lines";

// The dashboard can filter and rank the rows without importing the production engine.
export const MGMT_STATUSES = ["Delayed", "In Progress", "Completed"] as const;
export type MgmtStatus = (typeof MGMT_STATUSES)[number];

/** One MO on the report day. */
export interface MgmtRow {
  line: ProductLine;
  /** The plan's own line word: TX, USS, PSS, MB. */
  sub: string;
  /** The plan row's own key (unique on the report). */
  key: string;
  /** The engine's MO key ("MO | SOI"): what a delay note is kept by; "" for a row with no FG (it takes no note). */
  moKey: string;
  so: string; soi: string; mo: string; product: string; fg: string;
  status: MgmtStatus;
  planned: number;
  /** Whole units finished on the report day, by shift and in all. */
  dayShift: number; nightShift: number; madeOnDay: number;
  /** Whole units done to date. */
  done: number;
  /** Units supplied to Area 2 (the MTR) on the day and to date; null where the line has no supply stage (LV, MB). */
  suppliedOnDay: number | null; suppliedToDate: number | null;
  remaining: number;
  /** Shares (0.85 = 85 %); null when the MO has no plan quantity. */
  achievement: number | null; shortage: number | null;
  /** Days, YYYY-MM-DD. `expected` only for a delayed MO; `expectedTyped` = typed on a note, else computed. */
  due: string | null; expected: string | null; expectedTyped: boolean;
  reason: string; action: string;
}

/** A line's headline: the Dashboard's figures of the line (every plan MO), the report day's output and supply. */
export interface MgmtSummary {
  line: ProductLine; name: string; none: boolean;
  mos: number; completed: number; inProgress: number; delayed: number;
  planned: number; done: number; remaining: number; achievement: number | null;
  madeOnDay: number; madeDay: number; madeNight: number;
  /** Units supplied to Area 2 on the day (TR); null for LV / MB. */
  suppliedOnDay: number | null;
}

export interface MgmtLine { summary: MgmtSummary; rows: MgmtRow[] }
export interface MgmtReport { lines: MgmtLine[] }

export const isStatus = (s: string): s is MgmtStatus => (MGMT_STATUSES as readonly string[]).includes(s);

/** The most consequential exceptions (brief phase 5, part 13): the Delayed MOs of the rows given (the active filters),
 *  longest past due first, then the larger share still to make; `daysLate` = calendar days past due on the report day. */
export interface MgmtException { row: MgmtRow; daysLate: number | null }
export function topExceptions(rows: readonly MgmtRow[], day: string, n = 5): MgmtException[] {
  const late = (r: MgmtRow) => (r.due ? Math.round((Date.parse(day) - Date.parse(r.due)) / 86_400_000) : null);
  const share = (r: MgmtRow) => (r.planned > 0 ? r.remaining / r.planned : 0);
  return rows.filter((r) => r.status === "Delayed").map((row) => ({ row, daysLate: late(row) }))
    .sort((a, b) => (b.daysLate ?? -1) - (a.daysLate ?? -1) || share(b.row) - share(a.row) || a.row.key.localeCompare(b.row.key))
    .slice(0, n);
}
