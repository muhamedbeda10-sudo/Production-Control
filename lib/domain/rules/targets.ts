// Targets (#1011, ADR 0123, Beda 16-12): a target a day for a plan line, or narrower (a stage, a component, a machine),
// valid from a day to a day. Each day is judged by the target valid on it; one rule here, read by the engine and by
// every reader outside it (KPIs, the 7-day trend, machine output, the report source).

/** One target row: blank stage / component / machine = any; blank from = always before, blank to = open. */
export interface TargetKey {
  line: string;
  stage?: string;
  component?: string;
  machine?: string;
  /** the first and last day it holds, "YYYY-MM-DD"; "" = no bound */
  from?: string;
  to?: string;
}
export interface TargetRow extends TargetKey {
  /** units a day (a machine's: pieces as the papers write them); null = none set */
  perDay: number | null;
}

/** What a target is asked for: a line, and maybe a stage, a component, a machine. */
export interface TargetAsk { line: string; stage?: string; component?: string; machine?: string }

const lc = (s: string | undefined): string => (s ?? "").trim().toLowerCase();
const FIELDS = ["stage", "component", "machine"] as const;

/** A row holds on the day ("YYYY-MM-DD"). */
export const targetHolds = (r: Pick<TargetKey, "from" | "to">, day: string): boolean => (!r.from || r.from <= day) && (!r.to || day <= r.to);

/** The row that sets the target of `ask` on `day`, or null when none does. Of the rows on the line that hold on the day,
 *  a row matches when each field it fills equals the asked one (a filled field never matches a blank ask); the most
 *  specific match wins (more fields filled), then the latest `from`, then the first listed. */
export function targetRowOn<T extends TargetKey>(rows: readonly T[], ask: TargetAsk, day: string): T | null {
  let best: T | null = null, bestN = -1, bestFrom = "";
  for (const r of rows) {
    if (lc(r.line) !== lc(ask.line) || !targetHolds(r, day)) continue;
    let n = 0, ok = true;
    for (const f of FIELDS) { const v = lc(r[f]); if (!v) continue; if (v !== lc(ask[f])) { ok = false; break; } n++; }
    if (!ok) continue;
    const from = r.from ?? "";
    if (n > bestN || (n === bestN && from > bestFrom)) { best = r; bestN = n; bestFrom = from; }
  }
  return best;
}

/** The target a day of `ask` on `day`: null = no row, or a row with none set. */
export const targetOn = (rows: readonly TargetRow[], ask: TargetAsk, day: string): number | null => targetRowOn(rows, ask, day)?.perDay ?? null;

/** A row's state on a day: in force, ended, or not started yet. */
export const targetState = (r: Pick<TargetKey, "from" | "to">, day: string): "in force" | "ended" | "future" =>
  r.from && day < r.from ? "future" : r.to && r.to < day ? "ended" : "in force";
