// Trace's Ledger, one order for all three lines (#1156): the papers counted on the orders first (newest first), then the
// lines no paper made (the opening or a count, units of part rows, what a later stage or the MTR carries), then the
// orders' extra work (ADR 0090: kept with its paper, counted in no figure). Pure: the rows come in already made.

/** Where a ledger line comes from. */
export type LedgerKind = "paper" | "noPaper" | "extra";

/** The kind of a Trace line (lib/tracking/placedLog.ts `TraceEntry.kind`): a paper placed on the order or one naming it
 *  is a paper; the opening, part-row units and carried lines are no paper. */
export const ledgerKindOf = (kind: string): LedgerKind => (kind === "paper" || kind === "named" ? "paper" : kind === "extra" ? "extra" : "noPaper");

/** What the Date cell says on a line with no day of its own, and the hover over each kind. */
export const LEDGER_NO_PAPER = "No paper";
export const LEDGER_KIND_HINT: Record<LedgerKind, string> = {
  paper: "A paper recorded on the floor",
  noPaper: "No paper of its own: the opening or count, or a later stage recorded (done there means done here), or the MTR",
  extra: "Extra work: kept with its paper, not counted in the order's figures",
};

const RANK: Record<LedgerKind, number> = { paper: 0, noPaper: 1, extra: 2 };

/** The lines in the Ledger's order: papers, then no paper, then extra work; each group newest first (a Night line after
 *  the Day line of the same day). */
export function ledgerOrdered<T extends { kind: LedgerKind; dateISO: string; shift?: string }>(rows: readonly T[]): T[] {
  const night = (r: T) => (r.shift === "Night" ? 1 : 0);
  return [...rows].sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.dateISO.localeCompare(a.dateISO) || night(b) - night(a));
}
