// The hourly MTR sync (n8n, POST /api/tracking/mtr-sync): the MTR sheet's rows → the engine's 'mtr' input rows, read
// from the MTR sheet itself (no longer through the planning sheet's =IMPORTRANGE tab 'MTR Delivery'), each cell as the
// planning sheet's reading made it (sheetInputs.ts cellOf). Pure: the rows come in read (lib/server/tracking.ts reads
// the sheet and writes them); the guards, the row key and what a run would insert, update or find missing are here.
import type { Cell } from "./engine";
import { cellOf, colLetters as col } from "./sheetInputs";

/** The MTR sheet ("Daily MTR Report SF01 To PF01"): row 1 is a title, row 2 the header, the MTRs from row 3. */
export const MTR_SHEET = { id: "1X1Cj4IuhlEVdzdHcT8M-Aw9D_8mkijqrhwxCYbaUs4c", name: "Daily MTR Report SF01 To PF01", tab: "Daily Report MTRs" } as const;
/** A:J, the columns the engine's 'mtr' rows hold (K, L: not read). */
const MTR_COLS = 10;
export const MTR_RANGE = `'${MTR_SHEET.tab}'!A2:J`;

/** Row 2 of the MTR sheet, A:J. */
export const MTR_HEADER = ["Date", "Month", "SOI#", "MSN#", "Product Name", "Product CODE", "MTR#", "MTR QTY", "MTR Status", "MO Number"] as const;
/** The columns read by place, whose header must stay exactly as above (trimmed): the engine's A (date), C (SOI), D (MSN),
 *  E (product), G (MTR#), H (qty), J (MO), and F (product code) of the row key. B (month) and I (status) are kept, not
 *  read. */
const MTR_USED_COLS = [0, 2, 3, 4, 5, 6, 7, 9] as const;
/** A row's key (Beda 10-12, chosen on the 9,249 rows of that day): MTR#, SOI#, MSN#, Product Name, Product CODE, each
 *  trimmed, then `#n`, the row's place among the stored rows with the same five (rowNo order; a new row: after them).
 *  Not the date nor the quantity: they are what gets corrected, and a corrected row must be updated where it is, not
 *  left behind as 'missing' (kept, so still counted by the engine) beside a new one counted a second time. */
const MTR_KEY_COLS = [6, 2, 3, 4, 5] as const;

/** The guards (Beda 10-12): never fewer than this share of the MTR rows stored (a filter or a cut range on the sheet),
 *  never a date column that is mostly text (formatted values: the engine counts a supply only on a date serial), never
 *  more rows than this. */
const MIN_PERCENT = 98;
const MIN_DATE_SHARE = 0.5;
export const MAX_ROWS = 100_000;
/** At most this many keys listed per kind in a run's log (the counts are whole). */
export const LIST_MAX = 50;

/** Why a run was refused, as its log says it: `rejected:<reason>`. */
type MtrRefusalReason = "header" | "empty" | "too-many" | "below-98pct" | "dates-as-text" | "bad-body" | "too-big" | "no-inputs" | "sheet-moved" | "full";

/** A sync refused: nothing is written; `status` is the HTTP answer, `reason` the run log's, `counts` what was known. */
export class MtrSyncRefused extends Error {
  constructor(message: string, readonly status: number, readonly reason: MtrRefusalReason, readonly counts: Partial<MtrCounts> = {}) {
    super(message);
    this.name = "MtrSyncRefused";
  }
}

/** The rows read: the header row (row 2) and the MTR rows after it, each `MTR_COLS` cells wide, empty rows left out. */
export interface MtrRead { header: string[]; rows: Cell[][] }

const isBlankRow = (r: readonly Cell[]) => r.every((c) => c === "");
/** Column A not a date serial (a date typed as text, e.g. '17-11-2025', or a blank one): kept as it is, and the engine
 *  leaves the row out, as it always did (Beda's decision on these rows pending). */
const isTextDate = (r: readonly Cell[]) => typeof r[0] !== "number";

/** Rows after the header, empty rows left out (they hold no MTR; the planning sheet's reading kept them in place, but a
 *  row's key now places it). */
function split(grid: Cell[][]): MtrRead {
  const [head = [], ...rows] = grid;
  return { header: head.map((c) => String(c)), rows: rows.filter((r) => !isBlankRow(r)) };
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
    if (!Number.isFinite(v)) throw new MtrSyncRefused(`Row ${at + 2}, column ${col(j)}: not a number.`, 400, "bad-body");
    return j === 0 ? Math.floor(v) : v;
  }
  if (typeof v === "string" || typeof v === "boolean") return v;
  throw new MtrSyncRefused(`Row ${at + 2}, column ${col(j)}: a cell must be text, a number or empty.`, 400, "bad-body");
}

/** The rows n8n sent: `{ rows: [[...], ...] }`, the MTR sheet's A2:L as read (row 2 = the header first), unformatted. */
export function mtrFromBody(body: unknown): MtrRead {
  const rows = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) throw new MtrSyncRefused("The body must be { rows: [[...], ...] }: the MTR sheet's A2:L, the header row first.", 400, "bad-body");
  if (rows.length > MAX_ROWS + 1) throw new MtrSyncRefused(`${rows.length} rows: more than ${MAX_ROWS}, refused.`, 422, "too-many");
  return split(rows.map((row, i) => {
    if (!Array.isArray(row)) throw new MtrSyncRefused(`Row ${i + 2} is not a list of cells.`, 400, "bad-body");
    return Array.from({ length: MTR_COLS }, (_, j) => bodyCell(row[j], j, i));
  }));
}

/** Why these rows may not be taken against the `stored` ones (the MTR rows held from the sheet), or null. */
export function mtrRefusal(read: MtrRead, stored: number): { reason: MtrRefusalReason; message: string } | null {
  for (const j of MTR_USED_COLS) {
    if (String(read.header[j] ?? "").trim() !== MTR_HEADER[j]) {
      return { reason: "header", message: `The header changed in column ${col(j)}: '${read.header[j] ?? ""}', expected '${MTR_HEADER[j]}' (row 2 of the MTR sheet; the engine reads the columns by place).` };
    }
  }
  const n = read.rows.length;
  if (!n) return { reason: "empty", message: "The MTR sheet gave no rows." };
  if (n > MAX_ROWS) return { reason: "too-many", message: `${n} rows: more than ${MAX_ROWS}.` };
  if (n * 100 < stored * MIN_PERCENT) { // whole numbers: exactly 98% is taken
    return { reason: "below-98pct", message: `The MTR sheet gave ${n} rows, fewer than ${MIN_PERCENT}% of the ${stored} stored: not taken (a filter or a cut range on the sheet?).` };
  }
  const dated = read.rows.filter((r) => r[0] !== "");
  if (dated.length && dated.filter((r) => typeof r[0] === "number").length < dated.length * MIN_DATE_SHARE) {
    return { reason: "dates-as-text", message: "Column A (Date) is mostly text: send unformatted values with dates as serial numbers (valueRenderOption=UNFORMATTED_VALUE, dateTimeRenderOption=SERIAL_NUMBER)." };
  }
  return null;
}

/** The five cells of a row's key, trimmed (a number and the same text are one key; the cells still tell them apart). */
export const mtrKeyOf = (cells: readonly Cell[]) => MTR_KEY_COLS.map((j) => String(cells[j] ?? "").trim()).join(" | ");

const same = (a: readonly Cell[], b: readonly Cell[]) => a.length === b.length && a.every((c, j) => c === b[j]);

/** A run's counts, as its log keeps them. `read` = MTR rows the sheet gave, `stored` = the MTR rows held from it before,
 *  `missing` = held rows whose key the sheet no longer has (kept), `textDates` = rows read whose date is not a date serial
 *  (text: left out by the engine). */
export interface MtrCounts { read: number; stored: number; added: number; changed: number; missing: number; textDates: number }

/** The listed keys (LIST_MAX of each at most): rows added, rows changed (and in which columns), rows missing. */
export interface MtrDetails {
  added: string[];
  changed: { rowNo: number; key: string; cols: string[] }[];
  missing: { rowNo: number; key: string }[];
}

/** What a run does to the stored rows: `update` rows changed in place (rowNo kept), `insert` the new rows in sheet
 *  order (they go after the last stored row), `missing` the stored rows the sheet no longer has (never deleted). */
interface MtrPlan {
  counts: MtrCounts;
  details: MtrDetails;
  update: { rowNo: number; cells: Cell[] }[];
  insert: Cell[][];
}

/** The rows read against the stored ones (the MTR rows from the sheet, in rowNo order), by key. Within the rows of one
 *  key (true duplicates, a split quantity, the same MTR line on two days) a row the sheet still has exactly is matched to
 *  its stored twin first; the rest pair up in order (updated), and what is left over is inserted (read) or missing
 *  (stored). So a row removed or added among others of its key leaves the others as they are, and the one listed as
 *  missing is the one the sheet lost. */
export function mtrPlan(stored: readonly { rowNo: number; cells: Cell[] }[], read: readonly Cell[][]): MtrPlan {
  type Held = { rowNo: number; cells: Cell[]; key: string; taken: boolean };
  const groups = new Map<string, { held: Held[]; read: { at: number; cells: Cell[] }[] }>();
  const groupOf = (k: string) => groups.get(k) ?? groups.set(k, { held: [], read: [] }).get(k)!;
  for (const r of stored) {
    if (isBlankRow(r.cells)) continue;
    const k = mtrKeyOf(r.cells), g = groupOf(k);
    g.held.push({ rowNo: r.rowNo, cells: r.cells, key: `${k} #${g.held.length + 1}`, taken: false });
  }
  read.forEach((cells, at) => groupOf(mtrKeyOf(cells)).read.push({ at, cells }));
  const plan: MtrPlan = {
    counts: { read: read.length, stored: 0, added: 0, changed: 0, missing: 0, textDates: read.filter(isTextDate).length },
    details: { added: [], changed: [], missing: [] }, update: [], insert: [],
  };
  const added: { at: number; cells: Cell[]; key: string }[] = [];
  for (const [k, g] of groups) {
    plan.counts.stored += g.held.length;
    // a row the sheet still has as it is: its stored twin, untouched
    const left = g.read.filter((r) => {
      const twin = g.held.find((x) => !x.taken && same(x.cells, r.cells));
      if (twin) twin.taken = true;
      return !twin;
    });
    const free = g.held.filter((x) => !x.taken);
    // the rest in order: a stored row for each (updated), then new ones numbered after the stored rows of the key
    left.slice(0, free.length).forEach(({ cells }, i) => {
      const was = free[i];
      was.taken = true;
      const cols = cells.flatMap((c, j) => (c === was.cells[j] ? [] : [col(j)]));
      plan.update.push({ rowNo: was.rowNo, cells });
      plan.details.changed.push({ rowNo: was.rowNo, key: was.key, cols: cols.length ? cols : ["width"] });
    });
    left.slice(free.length).forEach((r, i) => added.push({ ...r, key: `${k} #${g.held.length + i + 1}` }));
    for (const x of g.held) if (!x.taken) plan.details.missing.push({ rowNo: x.rowNo, key: x.key });
  }
  added.sort((a, b) => a.at - b.at);
  plan.insert = added.map((x) => x.cells);
  plan.details.added = added.slice(0, LIST_MAX).map((x) => x.key);
  plan.update.sort((a, b) => a.rowNo - b.rowNo);
  plan.details.changed = plan.details.changed.sort((a, b) => a.rowNo - b.rowNo).slice(0, LIST_MAX);
  Object.assign(plan.counts, { added: plan.insert.length, changed: plan.update.length, missing: plan.details.missing.length });
  plan.details.missing = plan.details.missing.sort((a, b) => a.rowNo - b.rowNo).slice(0, LIST_MAX);
  return plan;
}
