import { toISODate } from "@/lib/domain/dates";
import { shiftNameOf, type ShiftName } from "@/lib/domain/recordingSlot";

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
