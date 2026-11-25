import { isCancelledStatus, isDoneStatus } from "./closeout";

// The Closed (Odoo) figure of an order, typed on the Plan Tracker's "Edit
// order". The figure is the Close-out log's: each order's starting point
// (ClosedBaseline) plus the log's rows ticked Done since. Typing a new total
// here works that log for the planner — it never keeps a figure of its own:
//
//   more closed  — a correction typed earlier is taken back first; then the
//                  order's rows still waiting on the log are ticked Done, the
//                  oldest first (a row larger than what is left gives up only
//                  those pieces); what no row holds is written as a row of
//                  its own, Done, filed under the order ("tracker" rows).
//   fewer closed — the rows typed here give the pieces up first, the newest
//                  first; the rest is written as a correction (a "tracker"
//                  row with a quantity below zero), so the log's Done rows of
//                  the order still add up to the figure on the tracker.
//
// Every row it writes is a Close-out log row, so it is in the log's history,
// in the order's History and on the Daily log like any other closing. Pure.

/** `source` of a Close-out log row typed on the Plan Tracker — filed under
 *  its order (orderMo / orderItem), with no Daily log closing behind it. */
export const ODOO_TRACKER_SOURCE = "tracker";

/** The Daily log's department name for a closing on the ERP (Odoo). */
export const ODOO_LOG_DEPT = "Closed";
/** How the screens name it. */
export const ODOO_LOG_LABEL = "Closed (Odoo)";

/** One Close-out log row of the order × component, as the plan reads it. */
export interface OdooRow {
  id: number;
  qty: number;
  status: string;
  /** Typed on the Plan Tracker (ODOO_TRACKER_SOURCE): filed under the order, no closing behind it. */
  typed: boolean;
}

export type OdooOp =
  /** Tick a waiting row Done. */
  | { kind: "close"; id: number }
  /** A waiting row gives up `qty` pieces (they are closed in a typed row); it keeps `left`. */
  | { kind: "lower"; id: number; qty: number; left: number }
  /** A typed row's new quantity. */
  | { kind: "setQty"; id: number; qty: number }
  /** A typed row brought to nothing leaves the log. */
  | { kind: "remove"; id: number }
  /** A new typed row: pieces closed (qty > 0) or a correction (qty < 0). */
  | { kind: "add"; qty: number };

const thousandths = (n: number) => Math.round(n * 1000) / 1000;
const EPS = 0.0005;

/** A row still waiting to be closed on the ERP: neither Done nor Cancelled. */
const waits = (r: OdooRow) => !r.typed && r.qty > 0 && !isDoneStatus(r.status) && !isCancelledStatus(r.status);

/**
 * What to do to the order × component's Close-out log rows so its Closed
 * figure goes from `current` to `target`. `rows`: every row of it on the log
 * (the rows born of its closings with what was split off them, and the rows
 * typed on the tracker). An unchanged figure plans nothing.
 */
export function planOdooChange(rows: readonly OdooRow[], current: number, target: number): OdooOp[] {
  let left = thousandths(target - current);
  const ops: OdooOp[] = [];
  if (Math.abs(left) < EPS) return ops;
  const typedDone = rows.filter((r) => r.typed && isDoneStatus(r.status)).sort((a, b) => b.id - a.id);

  if (left > 0) {
    // a correction typed earlier is taken back first, the newest first
    for (const r of typedDone.filter((x) => x.qty < 0)) {
      if (left < EPS) break;
      const take = Math.min(left, -r.qty);
      ops.push(take >= -r.qty - EPS ? { kind: "remove", id: r.id } : { kind: "setQty", id: r.id, qty: thousandths(r.qty + take) });
      left = thousandths(left - take);
    }
    // then the rows still waiting on the log, the oldest first
    let typed = 0;
    for (const r of rows.filter(waits).sort((a, b) => a.id - b.id)) {
      if (left < EPS) break;
      if (r.qty <= left + EPS) {
        ops.push({ kind: "close", id: r.id });
        left = thousandths(left - r.qty);
      } else {
        ops.push({ kind: "lower", id: r.id, qty: left, left: thousandths(r.qty - left) });
        typed = thousandths(typed + left);
        left = 0;
      }
    }
    // what no row holds — and what a larger row gave up — is typed
    const add = thousandths(typed + Math.max(0, left));
    if (add >= EPS) ops.push({ kind: "add", qty: add });
    return ops;
  }

  left = -left;
  // the rows typed here give the pieces up first, the newest first
  for (const r of typedDone.filter((x) => x.qty > 0)) {
    if (left < EPS) break;
    const take = Math.min(left, r.qty);
    ops.push(take >= r.qty - EPS ? { kind: "remove", id: r.id } : { kind: "setQty", id: r.id, qty: thousandths(r.qty - take) });
    left = thousandths(left - take);
  }
  // the rest is a correction against what the log and the starting point hold
  if (left >= EPS) ops.push({ kind: "add", qty: -left });
  return ops;
}

/** Why a typed Closed total is refused — null when it may be written. */
export function odooTotalError(label: string, target: number, required: number, whole: boolean): string | null {
  if (!Number.isFinite(target) || target < 0) return `${label}: the closed quantity must be a number, 0 or more.`;
  if (whole && !Number.isInteger(target)) return `${label}: enter a whole number.`;
  if (required > 0 && target > required + EPS) return `${label}: ${target} closed is more than the ${required} required — raise the Required quantity first.`;
  return null;
}

/** The note a waiting row carries once the tracker closed it or took pieces off it. */
export function odooTrailNote(op: Extract<OdooOp, { kind: "close" | "lower" }>, by: string | null | undefined): string {
  const who = by ? ` by ${by}` : "";
  return op.kind === "close"
    ? `Marked Done from the Plan Tracker's Edit order${who} — closed on the ERP.`
    : `${op.qty} of its pieces were closed on the ERP from the Plan Tracker's Edit order${who}: ${thousandths(op.qty + op.left)} → ${op.left} still to close.`;
}
