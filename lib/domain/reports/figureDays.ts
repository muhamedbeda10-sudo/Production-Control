// What the card over a department's figure draws (#1343), handed from the server (lib/server/reports/figureDays.ts) to the
// page. Keys: a figure = line|department|component as shown, a share = line|department (run.ts `Cell.k`).

/** The recorded days a card and a small line show, the report's own last. */
export const FIGURE_DAYS = 7;
/** The orders named in a card; what is left is one line. */
export const WENT_MOST = 5;

/** The parts named in a card. */
export const PARTS_MOST = 8;

/** Where units (pieces) of a figure went: an order, or a part. Together they are the figure. */
export interface Went { to: string; n: number }
export interface FigureDays {
  days: string[];
  /** Whole units of each day, or its pieces where the figure is pieces alone (`pcs`); null = nothing read. */
  made: Record<string, (number | null)[]>;
  share: Record<string, (number | null)[]>;
  /** The figures drawn in pieces. */
  pcs: Record<string, true>;
  /** A day's target, where the units drawn are what it counts; empty over a period. */
  target: Record<string, number>;
  /** The orders the whole units went on. */
  went: Record<string, Went[]>;
  /** The parts the pieces are, those beside the whole units or the figure's own; together they are those pieces. */
  parts: Record<string, Went[]>;
}
