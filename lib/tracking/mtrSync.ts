// The daily MTR sync (n8n, POST /api/tracking/mtr-sync): the MTR sheet's rows → the engine's 'mtr' input rows, in the
// shape the planning sheet's own reading gave them (its 'MTR Delivery' tab was =IMPORTRANGE of the MTR sheet's
// 'Daily Report MTRs'!A2:L, read from its row 2 on, columns A:J: sheetInputs.ts INPUT_RANGES). Pure: the rows come in
// read (lib/server/tracking.ts reads the sheet and writes them), the guards and the counts are here.
import type { Cell } from "./engine";
import { INPUT_RANGES, cellOf } from "./sheetInputs";

/** The MTR sheet ("Daily MTR Report SF01 To PF01") and the range the planning sheet imported: row 1 is a title, row 2
 *  the header, the MTRs from row 3. */
export const MTR_SHEET = { id: "1X1Cj4IuhlEVdzdHcT8M-Aw9D_8mkijqrhwxCYbaUs4c", name: "Daily MTR Report SF01 To PF01", tab: "Daily Report MTRs" } as const;
/** The columns the engine reads (A:J), as the planning sheet's tab was read. */
export const MTR_COLS = INPUT_RANGES.find((r) => r.key === "mtr")!.cols;
export const MTR_RANGE = `'${MTR_SHEET.tab}'!A2:J`;

/** Row 2 of the MTR sheet, A:J (compared trimmed, case and spacing aside): the engine reads A (date), C (SOI), D (MSN),
 *  E (product), G (MTR#), H (qty), J (MO) by place, so a moved column must stop the sync. */
export const MTR_HEADER = ["Date", "Month", "SOI#", "MSN#", "Product Name", "Product CODE", "MTR#", "MTR QTY", "MTR Status", "MO Number"] as const;

/** The guards (Beda 10-12): never fewer than this share of the MTR rows stored, never a date column that is mostly text
 *  (formatted values: the engine counts a supply only on a date serial), never more rows than this. */
export const MIN_SHARE = 0.8;
export const MIN_DATE_SHARE = 0.5;
export const MAX_ROWS = 100_000;

/** A sync refused: nothing is written; `status` is the HTTP answer. */
export class MtrSyncRefused extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "MtrSyncRefused";
  }
}

/** The rows read: the header row (row 2) and the MTR rows after it, each `MTR_COLS` cells wide. */
export interface MtrRead { header: string[]; rows: Cell[][] }

const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const isBlankRow = (r: readonly Cell[]) => r.every((c) => c === "");

/** Rows after the header, trailing empty rows cut (the Sheets API cuts them too; an empty row between MTRs stays, as the
 *  planning sheet's reading kept it). */
function split(grid: Cell[][]): MtrRead {
  const [head = [], ...rows] = grid;
  let n = rows.length;
  while (n > 0 && isBlankRow(rows[n - 1])) n--;
  return { header: head.map((c) => String(c)), rows: rows.slice(0, n) };
}

/** The sheet read by the app: `raw` unformatted (dates as serial numbers), `shown` formatted, both from row 2 (the
 *  header). Each cell exactly as the planning sheet's reading made it (sheetInputs.ts cellOf). */
export function mtrFromSheet(raw: unknown[][], shown: unknown[][]): MtrRead {
  return split(raw.map((row, i) => Array.from({ length: MTR_COLS }, (_, j) => cellOf(row?.[j], shown[i]?.[j]))));
}

/** One cell of a row n8n sent (unformatted values, dates as serial numbers): what cellOf makes of it when the sheet
 *  shows column A as a date and every other column as it is (the MTR sheet's own formats: checked 10-12, every row of
 *  both readings equal). An empty cell (null, missing) is ''. */
function bodyCell(v: unknown, j: number, at: number): Cell {
  if (v === undefined || v === null) return "";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new MtrSyncRefused(`Row ${at + 2}, column ${String.fromCharCode(65 + j)}: not a number.`, 400);
    return j === 0 ? Math.floor(v) : v;
  }
  if (typeof v === "string" || typeof v === "boolean") return v;
  throw new MtrSyncRefused(`Row ${at + 2}, column ${String.fromCharCode(65 + j)}: a cell must be text, a number or empty.`, 400);
}

/** The rows n8n sent: `{ rows: [[...], ...] }`, the MTR sheet's A2:L as read (row 2 = the header first), unformatted. */
export function mtrFromBody(body: unknown): MtrRead {
  const rows = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) throw new MtrSyncRefused("The body must be { rows: [[...], ...] }: the MTR sheet's A2:L, the header row first.", 400);
  if (rows.length > MAX_ROWS + 1) throw new MtrSyncRefused(`${rows.length} rows: more than ${MAX_ROWS}, refused.`, 422);
  return split(rows.map((row, i) => {
    if (!Array.isArray(row)) throw new MtrSyncRefused(`Row ${i + 2} is not a list of cells.`, 400);
    return Array.from({ length: MTR_COLS }, (_, j) => bodyCell(row[j], j, i));
  }));
}

/** Why these rows may not replace the `stored` ones, or null when they may. */
export function mtrRefusal(read: MtrRead, stored: number): string | null {
  for (let j = 0; j < MTR_HEADER.length; j++) {
    if (norm(read.header[j]) !== norm(MTR_HEADER[j])) {
      return `Unexpected header in column ${String.fromCharCode(65 + j)}: '${read.header[j] ?? ""}', expected '${MTR_HEADER[j]}' (the first row must be the MTR sheet's row 2).`;
    }
  }
  const filled = read.rows.filter((r) => !isBlankRow(r));
  if (!filled.length) return "The MTR sheet gave no rows.";
  if (read.rows.length > MAX_ROWS) return `${read.rows.length} rows: more than ${MAX_ROWS}.`;
  if (filled.length < stored * MIN_SHARE) {
    return `The MTR sheet gave ${filled.length} rows, fewer than ${Math.round(MIN_SHARE * 100)}% of the ${stored} stored: not taken (a filter or a cut range on the sheet?).`;
  }
  const dated = filled.filter((r) => r[0] !== "");
  if (dated.length && dated.filter((r) => typeof r[0] === "number").length < dated.length * MIN_DATE_SHARE) {
    return "Column A (Date) is mostly text: send unformatted values with dates as serial numbers (valueRenderOption=UNFORMATTED_VALUE, dateTimeRenderOption=SERIAL_NUMBER).";
  }
  return null;
}

const same = (a: readonly Cell[] | undefined, b: readonly Cell[]) => a !== undefined && a.length === b.length && a.every((c, j) => c === b[j]);

/** The new rows against the stored ones, row by row (rowNo = place): changed in place, added after the stored ones'
 *  end, removed from it. */
export function mtrDiff(stored: readonly (readonly Cell[])[], next: readonly (readonly Cell[])[]): { added: number; changed: number; removed: number } {
  let changed = 0;
  const both = Math.min(stored.length, next.length);
  for (let i = 0; i < both; i++) if (!same(stored[i], next[i])) changed++;
  return { added: Math.max(0, next.length - stored.length), changed, removed: Math.max(0, stored.length - next.length) };
}
