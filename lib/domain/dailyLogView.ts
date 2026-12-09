import { toISODate } from "@/lib/domain/dates";
import { shiftNameOf, type ShiftName } from "@/lib/domain/recordingSlot";
import { ODOO_LOG_DEPT, ODOO_LOG_LABEL } from "@/lib/domain/odooClosed";
import { deptLabel } from "@/lib/domain/constants";

// The Daily log as its screen reads it — each entry, and the screen's
// filters — shared with the assistant's sheet of the same log, so the two
// never disagree.

/** The most recent entries the Daily log screen loads. */
export const LOG_HISTORY_ROWS = 2000;

export interface LogRow {
  id: number;
  date: string; // ISO
  dept: string;
  bom: string;
  bomRaw: string | null;
  mo: string | null;
  item: string;
  qty: number;
  /** The shift the pieces were made on — "day" / "night"; null where the row carries none. */
  shift: ShiftName | null;
  source: string;
  createdBy: string | null; // who recorded the change (worklist / tracker / manual)
  /** A closing on the ERP (Odoo): the row behind it (CloseoutEntry). The Daily
   *  log lists it and never edits it — it can only be sent back to the Closing page. */
  closeoutId?: number;
}

/** A ledger entry as the database keeps it. */
export interface LedgerEntry {
  id: number;
  date: Date;
  dept: string;
  bom: string;
  bomRaw: string | null;
  mo: string | null;
  item: string;
  qty: number;
  shift?: string | null;
  source: string;
  createdBy: string | null;
  createdAt: Date;
}

/** The entries as the log lists them. */
export function logRowsOf(entries: readonly LedgerEntry[]): LogRow[] {
  return entries.map((r) => ({
    id: r.id, date: toISODate(r.date), dept: r.dept, bom: r.bom, bomRaw: r.bomRaw, mo: r.mo, item: r.item, qty: r.qty,
    shift: shiftNameOf(r.shift), source: r.source, createdBy: r.createdBy,
  }));
}

// ---- Closed (Odoo): the rows closed on the ERP, listed with the floor's ----

/** A closing on the ERP as the Daily log lists it: a row ticked Done on the
 *  Closing page, or typed on the Plan Tracker's Edit order. Once Done a row
 *  leaves the Closing page — this log is where it is read from then on. */
export interface OdooClosing {
  /** The row behind it (CloseoutEntry). */
  id: number;
  /** The factory day it was closed on (YYYY-MM-DD). */
  day: string;
  bom: string;
  mo: string | null;
  /** The component (TN, PNL …) — or, on a row no order can be named for, its product as the ERP calls it. */
  item: string;
  /** Below zero: a correction typed on the Plan Tracker. */
  qty: number;
  /** Typed on the Plan Tracker's Edit order — else ticked Done on the Closing page. */
  typed: boolean;
  by: string | null;
}

/** The Source a closing on the ERP reads on the log. */
export const ODOO_SOURCE_TRACKER = "plan tracker";
/** A row of the tracking engine's Log (a paper recorded through Read papers): no HandoverEntry behind it, so no history here. */
export const LOG_SOURCE_PAPER = "paper";
export const ODOO_SOURCE_LOG = "closing";

/** The closings as rows of the log — under the "Closed (Odoo)" department, with
 *  ids below zero (no ledger entry carries one), so the two never collide. */
export function odooLogRows(closings: readonly OdooClosing[]): LogRow[] {
  return closings.map((c) => ({
    id: -c.id, closeoutId: c.id, date: c.day, dept: ODOO_LOG_DEPT, bom: c.bom, bomRaw: null, mo: c.mo, item: c.item, qty: c.qty,
    shift: null, source: c.typed ? ODOO_SOURCE_TRACKER : ODOO_SOURCE_LOG, createdBy: c.by,
  }));
}

/**
 * The floor's entries and the ERP's closings as one log, the newest day first
 * (within a day: the floor's rows, then the closings — each in its own order).
 * `ledgerFull`: the ledger rows stop at the screen's limit — closings older
 * than its last day are left out, so the log never shows a day by halves.
 */
export function mergeLogRows(ledger: readonly LogRow[], closings: readonly LogRow[], ledgerFull = false): LogRow[] {
  const oldest = ledgerFull ? ledger.reduce<string | null>((d, r) => (d === null || r.date < d ? r.date : d), null) : null;
  const kept = oldest === null ? closings : closings.filter((r) => r.date >= oldest);
  if (kept.length === 0) return [...ledger];
  return [...ledger, ...kept]
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.date < b.r.date ? 1 : a.r.date > b.r.date ? -1 : a.i - b.i))
    .map((x) => x.r);
}

/** A log row's department as the screens name it — "Closed (Odoo)" for a closing on the ERP. */
export const logDeptLabel = (dept: string): string => (dept === ODOO_LOG_DEPT ? ODOO_LOG_LABEL : deptLabel(dept));

export interface LogFilters {
  /** Part of the BOM or the MO. */
  q?: string;
  dept?: string;
  item?: string;
  /** The rows of one shift — "day" or "night"; a row with no shift is neither's. */
  shift?: string;
  /** The days, inclusive (YYYY-MM-DD). */
  from?: string;
  to?: string;
}

/** The rows the log shows under its filters. */
export function filterLogRows<T extends LogRow>(rows: readonly T[], f: LogFilters): T[] {
  const needle = (f.q ?? "").trim().toUpperCase();
  return rows.filter((r) => {
    if (needle && !r.bom.toUpperCase().includes(needle) && !(r.mo ?? "").toUpperCase().includes(needle)) return false;
    if (f.dept && r.dept !== f.dept) return false;
    if (f.item && r.item !== f.item) return false;
    if (f.shift && r.shift !== f.shift) return false;
    if (f.from && r.date < f.from) return false;
    return !f.to || r.date <= f.to;
  });
}
