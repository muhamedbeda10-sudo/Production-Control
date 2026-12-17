// The MTR rows on screen (Beda 12-12, #456): the supply SF01 → PF01 the hourly sync takes from the MTR sheet (ADR 0008,
// docs/features/23-mtr-sync.md), as stored. Reshape and filter only: the engine counts them (Delivered, Supplied to
// Area 2); a row the sheet no longer has (MTR_GONE) is shown, marked, and counted nowhere.
import { isoOf } from "@/lib/domain/dates";
import { MTR_COLS } from "./engine/inputs/tables";
import type { Cell } from "./engine";
import { cellNumber, cellText } from "./cells";
import { counted } from "./inputs";

/** One stored MTR row. */
export interface MtrEntry {
  id: number;
  /** The row's day (YYYY-MM-DD) when its date is a day the engine counts; "" otherwise (`dateText` then says what the
   *  sheet holds). */
  day: string;
  dateText: string;
  soi: string;
  msn: string;
  product: string;
  code: string;
  mtrNo: string;
  qty: number | null;
  status: string;
  mo: string;
  /** The sheet no longer has it: kept, not counted. */
  gone: boolean;
  /** Voided on the Log (#1135: an older batch's supply): kept, not counted; its reason. */
  voided: string | null;
}

/** A stored MTR row as read for the page. */
export interface StoredMtrRow { id: number; rowNo: number; cells: Cell[]; origin: string; voidedAt?: Date | string | null; voidReason?: string | null }

/** Whether an entry counts: neither gone from the sheet nor voided (the engine reads both as no supply). */
export const mtrLive = (e: Pick<MtrEntry, "gone" | "voided">): boolean => !e.gone && e.voided === null;

/** The stored MTR rows (rowNo order) as entries. */
export function mtrEntries(rows: readonly StoredMtrRow[]): MtrEntry[] {
  return [...rows].sort((a, b) => a.rowNo - b.rowNo).map((r) => {
    const c = r.cells, d = c[MTR_COLS.date];
    return {
      id: r.id,
      day: typeof d === "number" && Number.isFinite(d) ? isoOf(Math.floor(d)) : "",
      dateText: typeof d === "number" ? "" : cellText(d),
      soi: cellText(c[MTR_COLS.soi]),
      msn: cellText(c[MTR_COLS.msn]),
      product: cellText(c[MTR_COLS.item]),
      code: cellText(c[MTR_COLS.partCode]),
      mtrNo: cellText(c[MTR_COLS.mtrNo]),
      // the engine counts a number only (a text quantity is held by the sync, never counted)
      qty: cellNumber(c[MTR_COLS.qty]),
      status: cellText(c[MTR_COLS.status]),
      mo: cellText(c[MTR_COLS.mo]),
      gone: !counted(r),
      voided: r.voidedAt ? r.voidReason?.trim() || "voided" : null,
    };
  });
}

/** The rows of a period (null ends open), newest first; a row with no countable day shows only with no period. */
export function mtrInPeriod(entries: readonly MtrEntry[], from: string | null, to: string | null): MtrEntry[] {
  const open = !from && !to;
  return entries.filter((e) => (e.day ? (!from || e.day >= from) && (!to || e.day <= to) : open)).sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id);
}

/** The pieces on some rows (the live ones with a day and a number): the rows added up, not the engine's count per order. */
export const mtrCounted = (entries: readonly MtrEntry[]): number => entries.reduce((t, e) => t + (mtrLive(e) && e.day && e.qty !== null ? e.qty : 0), 0);

/** Where a sync run's rows came from, as the MTR page says it (ADR 0086). */
export const mtrRunFrom = (r: { source: string; by: string | null }): string => {
  const by = r.by ? ` (${r.by})` : "";
  return r.source === "api" ? `the API${by}` : r.source === "body" ? "n8n's rows" : r.by ? `the sheet, asked through the API${by}` : "the sheet";
};
