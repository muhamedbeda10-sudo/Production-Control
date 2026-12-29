// What the card over a department's figure draws (#1343), handed from the server (lib/server/reports/figureDays.ts) to the
// page. Keys: a figure = line|department|component as shown, a share = line|department (run.ts `Cell.k`).

/** The recorded days a card and a small line show, the report's own last. */
export const FIGURE_DAYS = 7;
/** Where units (pieces) of a figure went: an order, or a part. Together they are the figure. */
export interface Went { to: string; n: number; /** One line for the rest: how many it stands for. */ more?: number }
/** The first ones by name, the rest as one line, so that they still add up; one left over keeps its name. */
export function foldWent(all: readonly Went[], keep: number): Went[] {
  const rest = all.slice(keep), more = rest.reduce((t, w) => t + (w.more ?? 1), 0);
  return more > 1 ? [...all.slice(0, keep), { to: `${more} more`, n: rest.reduce((t, w) => t + w.n, 0), more }] : [...all];
}

export interface FigureDays {
  days: string[];
  /** Whole units of each day, or its pieces where the figure is pieces alone (`pcs`); null = nothing read. */
  made: Record<string, (number | null)[]>;
  share: Record<string, (number | null)[]>;
  /** The figures drawn in pieces. */
  pcs: Record<string, true>;
  /** Each day's own target, where the units drawn are what it counts; empty over a period. */
  targets: Record<string, (number | null)[]>;
  /** The orders the whole units went on. */
  went: Record<string, Went[]>;
  /** The parts the pieces are, those beside the whole units or the figure's own; together they are those pieces. */
  parts: Record<string, Went[]>;
}
