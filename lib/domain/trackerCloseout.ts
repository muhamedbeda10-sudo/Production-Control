import { isDoneStatus } from "./closeout";
import { ODOO_TRACKER_SOURCE } from "./odooClosed";

// The Plan Tracker's Closed column: what of each order is closed on the ERP.
// It starts from each order's Delivered as it stood when the column was opened
// (ClosedBaseline, taken by its migration) and every Close-out log row ticked
// Done from then on (ClosedBaselineRun.takenAt) is added — each counted on the
// order of the daily-log closing it was born from. A row typed on the Plan
// Tracker's Edit order (lib/domain/odooClosed.ts) is filed under its order and
// counts the same way; a correction typed there counts below zero.

interface Entry { ledgerId: number | null; status: string; qty: number; doneAt?: Date | string | null; createdAt?: Date | string | null; source?: string | null }
interface Ledger { id: number; mo: string | null; bom: string; item: string }
const norm = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();
/** How closeoutClosedByLedger keys an MO or item code. */
export const closeoutKey = norm;

/** A closing the Close-out log counts: a Done / Closed row with a quantity —
 *  below zero only on a correction typed on the Plan Tracker. */
const isClosedQty = (entry: Pick<Entry, "status" | "qty" | "source">) =>
  isDoneStatus(entry.status) && Number.isFinite(entry.qty) && (entry.qty > 0 || (entry.qty < 0 && entry.source === ODOO_TRACKER_SOURCE));

/** A Done row adds to the Closed column when it was ticked Done at or after
 *  `since` (the baseline's time) — one Done before is already in the baseline.
 *  A row with no Done time counts by when it was made; `since` null counts all. */
export function isClosedSince(entry: Pick<Entry, "doneAt" | "createdAt">, since: Date | null): boolean {
  if (!since) return true;
  const at = entry.doneAt ?? entry.createdAt;
  if (at === null || at === undefined) return true;
  const t = new Date(at).getTime();
  return !Number.isFinite(t) || t >= since.getTime();
}

/**
 * The Done / Closed rows of the Close-out log born from a daily-log closing, summed
 * by that closing's MO and item code (both upper case) — on any line: a
 * panel's painting is born into the log the same way a tank's is. Not capped
 * at the plan qty: a closing over the plan shows as one. The ledger's MO is
 * the record — its BOM is not checked against the order's. `since`: only the
 * rows ticked Done from then on (isClosedSince).
 */
export function closeoutClosedByLedger(
  entries: readonly Pick<Entry, "ledgerId" | "status" | "qty" | "doneAt" | "createdAt" | "source">[],
  ledgers: readonly Pick<Ledger, "id" | "mo" | "item">[],
  since: Date | null = null,
): Map<string, Map<string, number>> {
  const linked = new Map(ledgers.map((l) => [l.id, l]));
  const out = new Map<string, Map<string, number>>();
  for (const entry of entries) {
    if (entry.ledgerId === null || !isClosedQty(entry) || !isClosedSince(entry, since)) continue;
    const ledger = linked.get(entry.ledgerId);
    if (!ledger?.mo) continue;
    const mo = norm(ledger.mo), item = norm(ledger.item);
    const row = out.get(mo) ?? new Map<string, number>();
    row.set(item, (row.get(item) ?? 0) + entry.qty);
    out.set(mo, row);
  }
  return out;
}

/** The Closed column's figures, by MO and item code (both upper case): each
 *  order's baseline (its Delivered when the column was opened) plus its
 *  closings ticked Done from `since` on. */
export function closedTotals(
  entries: readonly Pick<Entry, "ledgerId" | "status" | "qty" | "doneAt" | "createdAt" | "source">[],
  ledgers: readonly Pick<Ledger, "id" | "mo" | "item">[],
  since: Date | null,
  baseline: readonly { mo: string; item: string; qty: number }[],
): Map<string, Map<string, number>> {
  const out = closeoutClosedByLedger(entries, ledgers, since);
  for (const b of baseline) {
    if (!Number.isFinite(b.qty) || b.qty <= 0) continue;
    const mo = norm(b.mo), item = norm(b.item);
    const row = out.get(mo) ?? new Map<string, number>();
    row.set(item, (row.get(item) ?? 0) + b.qty);
    out.set(mo, row);
  }
  return out;
}

/**
 * A Done row kept after its daily-log closing was deleted (the ERP had closed
 * its MO) names the order and item that closing was on (orderMo, orderItem):
 * it is counted as if the closing were still there — given a stand-in
 * closing with a negative id, which no real one carries. `bomOf`: the
 * order's BOM, when the caller knows it.
 */
export function withKeptClosings<E extends { id: number; ledgerId: number | null; orderMo?: string | null; orderItem?: string | null }>(
  entries: readonly E[], bomOf: (mo: string) => string | undefined = () => undefined,
): { entries: E[]; ledgers: Ledger[] } {
  const ledgers: Ledger[] = [];
  const out = entries.map((e) => {
    const mo = (e.orderMo ?? "").trim(), item = (e.orderItem ?? "").trim();
    if (e.ledgerId !== null || !mo || !item) return e;
    ledgers.push({ id: -e.id, mo, bom: bomOf(mo) ?? "", item });
    return { ...e, ledgerId: -e.id };
  });
  return { entries: out, ledgers };
}
