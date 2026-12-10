// The hourly MTR sync (n8n, POST /api/tracking/mtr-sync): the MTR sheet's rows → the engine's 'mtr' input rows, read
// from the MTR sheet itself (no longer through the planning sheet's =IMPORTRANGE tab 'MTR Delivery'), each cell as the
// planning sheet's reading made it (sheetInputs.ts cellOf). Pure: the rows come in read (lib/server/tracking.ts reads
// the sheet and writes them); the guards, the row key and what a run would insert, update or find missing are here.
import type { Cell } from "./engine";
import { cellOf, colLetters as col } from "./sheetInputs";
import { isoOf, serialOf } from "./views";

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
 *  never more than this share of rows left with no date the engine can count (after the text dates are read), never a
 *  quantity column that is mostly text (formatted values sent: the engine sums a quantity only as a number), never more
 *  rows than this. */
const MIN_PERCENT = 98;
const MAX_UNDATED_PERCENT = 10;
const MIN_QTY_SHARE = 0.5;
/** A date later than this many days after today is a typo (Beda 10-12: e.g. 23-12-2028). */
const DAYS_AHEAD = 7;
/** No date before this one is real (the MTR sheet starts in 2025): a number or a text date before it is a typo
 *  (Codex's review 10-12: a number in column A was taken as a day whatever it was, 20261210 or 5). */
const FIRST_DAY = serialOf("2020-01-01")!;
/** The most pairs of rows of one key compared cell by cell (pairUp; the most rows of one key on 10-12: 3). */
const PAIR_MAX = 10_000;
/** How far ahead of the server's clock n8n's `readAt` may be (two clocks). */
const CLOCK_DRIFT_MS = 5 * 60_000;
export const MAX_ROWS = 100_000;
/** At most this many keys listed per kind in a run's log (the counts are whole). */
export const LIST_MAX = 50;

/** Why a run was refused, as its log says it: `rejected:<reason>`. */
type MtrRefusalReason = "header" | "empty" | "too-many" | "below-98pct" | "dates-unreadable" | "formatted-values" | "bad-body" | "too-big" | "no-inputs" | "sheet-moved" | "full" | "busy" | "stale";

/** A sync refused: nothing is written; `status` is the HTTP answer, `reason` the run log's, `counts` what was known. */
export class MtrSyncRefused extends Error {
  constructor(message: string, readonly status: number, readonly reason: MtrRefusalReason, readonly counts: Partial<MtrCounts> = {}) {
    super(message);
    this.name = "MtrSyncRefused";
  }
}

/** The rows read: the header row (row 2) and the MTR rows after it, each `MTR_COLS` cells wide, empty rows left out;
 *  `sheetRows` = each row's row number in the MTR sheet (what the run log names a row by, to fix it there). */
export interface MtrRead { header: string[]; rows: Cell[][]; sheetRows: number[] }

const isBlankRow = (r: readonly Cell[]) => r.every((c) => c === "");
/** Column A not a date serial: the engine counts the row only on a serial. */
const undated = (r: readonly Cell[]) => typeof r[0] !== "number";

/** Rows after the header, empty rows left out (they hold no MTR; the planning sheet's reading kept them in place, but a
 *  row's key now places it). The grid starts at row 2 (the header). */
function split(grid: Cell[][]): MtrRead {
  const [head = [], ...body] = grid;
  const read: MtrRead = { header: head.map((c) => String(c)), rows: [], sheetRows: [] };
  body.forEach((r, i) => {
    if (isBlankRow(r)) return;
    read.rows.push(r);
    read.sheetRows.push(i + 3);
  });
  return read;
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

/** When the rows n8n sends were read (`readAt`, ISO 8601): a run never writes rows read before those of the last run
 *  that wrote. None: when they came (`now`). Not a time, or later than now: refused. */
export function mtrReadAtOf(body: unknown, now: Date): Date {
  const v = (body as { readAt?: unknown } | null)?.readAt;
  if (v === undefined || v === null) return now;
  const t = typeof v === "string" ? new Date(v) : null;
  if (!t || Number.isNaN(t.getTime())) throw new MtrSyncRefused("readAt must be when the rows were read, ISO 8601 (e.g. 2026-12-10T05:00:00Z).", 400, "bad-body");
  if (t.getTime() > now.getTime() + CLOCK_DRIFT_MS) throw new MtrSyncRefused(`readAt ${v} is later than the server's clock (${now.toISOString()}).`, 400, "bad-body");
  return t;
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
  const qty = read.rows.filter((r) => r[7] !== "");
  if (qty.length && qty.filter((r) => typeof r[7] === "number").length < qty.length * MIN_QTY_SHARE) {
    return { reason: "formatted-values", message: "Column H (MTR QTY) is mostly text: send unformatted values with dates as serial numbers (valueRenderOption=UNFORMATTED_VALUE, dateTimeRenderOption=SERIAL_NUMBER)." };
  }
  const left = read.rows.filter(undated).length;
  if (left * 100 > n * MAX_UNDATED_PERCENT) {
    return { reason: "dates-unreadable", message: `${left} of the ${n} rows have no date the engine can count (blank, not a date, or a typo), more than ${MAX_UNDATED_PERCENT}%: not taken (column A changed?).` };
  }
  return null;
}

// ---------- dates typed as text (Beda 10-12, option 2: they count) ----------

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** dd-mm-yyyy and its kin: d-m-yy, 17-Nov-2025, 17 November 2025, / . or space between, a weekday before ('Mon 17-11-2025'). */
const TEXT_DAY = /^(?:[a-z]{3,9}\.?,?\s+)?(\d{1,2})\s*[-/. ]\s*(\d{1,2}|[a-z]{3,9})\.?\s*[-/. ]\s*(\d{4}|\d{2})$/i;

/** A date typed as text as the day serial the engine counts on (day first, as the factory writes it); null when it is
 *  not a real day (31-02-2026, 17-13-2025, words). */
export function textDay(text: string): number | null {
  const t = text.trim();
  if (t.length > 40) return null; // no date is longer ('Wednesday, 17 September 2025' = 28); and the pattern stays fast
  const m = TEXT_DAY.exec(t);
  if (!m) return null;
  const name = m[2].toLowerCase();
  const mo = /\d/.test(name) ? +name : MONTHS.findIndex((x) => name.length >= 3 && x.startsWith(name)) + 1;
  const iso = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const s = serialOf(iso);
  return s !== null && isoOf(s) === iso ? s : null; // a day past its month's end rolls over: not a day
}

/** A text date the run corrected or left out: its row in the MTR sheet, its MTR#, the text, the day used (ISO; null =
 *  left out) and why. */
export interface MtrDateNote { row: number; mtr: string; text: string; used: string | null; why: string }
/** `textDates` = rows whose date the sheet holds as text (or blank); of them `textDatesConverted` read as they are.
 *  `datesCorrected` = typos set right from their MTR# or the rows around them, `datesSkipped` = dates left out (as
 *  before): text dates, and the numbers out of range (FIRST_DAY to today + DAYS_AHEAD) as well. */
export interface MtrDateCounts { textDates: number; textDatesConverted: number; datesCorrected: number; datesSkipped: number }

/** Column A made the day serials the engine counts (Beda 10-12, option 2). A date is taken when it is plausible: not
 *  after today + DAYS_AHEAD; a date serial not before FIRST_DAY, a text date not before the earliest of those (FIRST_DAY
 *  when there is none). Else it is a typo, a number as well as a text, set right only when that is unambiguous: the
 *  other lines of its MTR# all carry one plausible date, or (no other line of its MTR# has one) the nearest dated rows
 *  above and below it in the sheet agree; otherwise the engine leaves the row out (its date kept as text), as before.
 *  A blank or unreadable date is left out too. Only the sheet and the day decide (no stored state): the same sheet
 *  gives the same rows every hour. */
export function mtrDates(read: MtrRead, today: number): { read: MtrRead; counts: MtrDateCounts; corrected: MtrDateNote[]; skipped: MtrDateNote[] } {
  const { rows } = read, n = rows.length, hi = today + DAYS_AHEAD;
  const day = rows.map((r) => (typeof r[0] === "number" ? r[0] : textDay(String(r[0]))));
  // the sheet's earliest date serial in range: a text date before it is a typo
  const lo = rows.reduce((m, r) => (typeof r[0] === "number" && r[0] >= FIRST_DAY && r[0] <= hi ? Math.min(m, r[0]) : m), Infinity);
  const from = lo === Infinity ? FIRST_DAY : lo;
  const fine = (i: number) => day[i] !== null && day[i]! >= from && day[i]! <= hi;
  const mtrOf = (i: number) => String(rows[i][6] ?? "").trim();
  // the plausible days of each MTR#, and of the nearest rows above and below each row
  const ofMtr = new Map<string, Set<number>>();
  for (let i = 0; i < n; i++) if (fine(i) && mtrOf(i)) (ofMtr.get(mtrOf(i)) ?? ofMtr.set(mtrOf(i), new Set()).get(mtrOf(i))!).add(day[i]!);
  const above: (number | null)[] = [], below: (number | null)[] = Array(n).fill(null);
  for (let i = 0, last: number | null = null; i < n; i++) { above.push(last); if (fine(i)) last = day[i]; }
  for (let i = n - 1, last: number | null = null; i >= 0; i--) { below[i] = last; if (fine(i)) last = day[i]; }

  const counts: MtrDateCounts = { textDates: 0, textDatesConverted: 0, datesCorrected: 0, datesSkipped: 0 };
  const corrected: MtrDateNote[] = [], skipped: MtrDateNote[] = [];
  const out = rows.map((r, i) => {
    const num = typeof r[0] === "number";
    if (num && fine(i)) return r;
    if (!num) counts.textDates++;
    const text = String(r[0]), note = { row: read.sheetRows[i], mtr: mtrOf(i), text };
    // left out: a number out of range as text, so that the engine leaves it out as a text date (and the guard counts it)
    const skip = (why: string) => { counts.datesSkipped++; skipped.push({ ...note, used: null, why }); return num ? [text, ...r.slice(1)] : r; };
    const take = (s: number) => [s, ...r.slice(1)];
    if (!num && !text.trim()) return skip("no date");
    if (day[i] === null) return skip("not a date");
    if (fine(i)) { counts.textDatesConverted++; return take(day[i]!); }
    // a number as it is (no day of it may be: 1e15), a text date as the day read from it
    const was = `${num ? text : isoOf(day[i]!)} is ${day[i]! > hi ? `after ${isoOf(hi)}` : `before ${isoOf(from)}${lo === Infinity ? "" : ", the sheet's first date"}`}`;
    const fix = (s: number, why: string) => { counts.datesCorrected++; corrected.push({ ...note, used: isoOf(s), why: `${was}; ${why}` }); return take(s); };
    const sib = [...(ofMtr.get(note.mtr) ?? [])];
    if (sib.length === 1) return fix(sib[0], `the other lines of ${note.mtr} are dated ${isoOf(sib[0])}`);
    if (sib.length > 1) return skip(`${was}; the other lines of ${note.mtr} have different dates (${sib.sort((a, b) => a - b).map(isoOf).join(", ")})`);
    const [a, b] = [above[i], below[i]];
    if (a !== null && a === b) return fix(a, `no other line of its MTR# is dated, and the rows above and below it are dated ${isoOf(a)}`);
    return skip(`${was}; no other line of its MTR# is dated, and the rows above and below it differ (${a === null ? "none" : isoOf(a)} / ${b === null ? "none" : isoOf(b)})`);
  });
  return { read: { ...read, rows: out }, counts, corrected, skipped };
}

/** The five cells of a row's key, trimmed (a number and the same text are one key; the cells still tell them apart). */
export const mtrKeyOf = (cells: readonly Cell[]) => MTR_KEY_COLS.map((j) => String(cells[j] ?? "").trim()).join(" | ");

const same = (a: readonly Cell[], b: readonly Cell[]) => a.length === b.length && a.every((c, j) => c === b[j]);

/** What a run does to the rows: `read` = MTR rows the sheet gave, `stored` = the MTR rows held from it before,
 *  `missing` = held rows whose key the sheet no longer has (kept). */
interface MtrPlanCounts { read: number; stored: number; added: number; changed: number; missing: number }
/** A run's counts, as its log keeps them. */
export interface MtrCounts extends MtrPlanCounts, MtrDateCounts {}

/** The listed rows (LIST_MAX of each at most): added, changed (and in which columns), missing; and the text dates
 *  corrected or left out. */
export interface MtrDetails {
  added: string[];
  changed: { rowNo: number; key: string; cols: string[] }[];
  missing: { rowNo: number; key: string }[];
  corrected: MtrDateNote[];
  skipped: MtrDateNote[];
}

/** What a run does to the stored rows: `update` rows changed in place (rowNo kept), `insert` the new rows in sheet
 *  order (they go after the last stored row), `missing` the stored rows the sheet no longer has (never deleted). */
interface MtrPlan {
  counts: MtrPlanCounts;
  details: Pick<MtrDetails, "added" | "changed" | "missing">;
  update: { rowNo: number; cells: Cell[] }[];
  insert: Cell[][];
}

/** Which of the rows read (`a`, sheet order) are which stored rows (`b`, rowNo order) of one key, their twins taken:
 *  [a's index, b's index]. A pair is made only when each is the other's one closest row (the most cells equal, no
 *  tie), again as pairs are made. Then, when as many rows are read as are stored or more, the rest pair in order:
 *  every stored row is written over whichever way they pair, so the rows stored are the same. When fewer are read,
 *  the rest pair with none: which stored row the sheet lost is not known, and a stored row is never written over on a
 *  guess (Codex's review 10-12); the rows read are new, the stored ones missing (kept, counted). */
function pairUp(a: readonly Cell[][], b: readonly Cell[][]): [number, number][] {
  const ra = new Set(a.keys()), rb = new Set(b.keys()), pairs: [number, number][] = [];
  // a key with thousands of rows (blank key cells?) is not compared cell by cell: none is then surely one row read
  const score = a.length * b.length > PAIR_MAX ? null : a.map((x) => b.map((y) => x.reduce<number>((s, c, j) => s + (c === y[j] ? 1 : 0), 0)));
  /** The one index of `of` with the highest score, -1 on a tie. */
  const best = (of: Set<number>, s: (k: number) => number) => {
    let top = -1, at = -1;
    for (const k of of) { const v = s(k); if (v > top) [top, at] = [v, k]; else if (v === top) at = -1; }
    return at;
  };
  for (let found = score !== null; found && ra.size && rb.size; ) {
    found = false;
    for (const i of [...ra]) {
      const j = best(rb, (k) => score![i][k]);
      if (j < 0 || best(ra, (k) => score![k][j]) !== i) continue;
      pairs.push([i, j]);
      ra.delete(i);
      rb.delete(j);
      found = true;
    }
  }
  const rest = [...ra];
  if (ra.size >= rb.size) [...rb].forEach((j, k) => pairs.push([rest[k], j]));
  return pairs;
}

/** The rows read against the stored ones (the MTR rows from the sheet, in rowNo order), by key. Within the rows of one
 *  key (true duplicates, a split quantity, the same MTR line on two days) a row the sheet still has exactly is matched to
 *  its stored twin first; the rest pair up by their cells (pairUp: updated), and what is left over is inserted (read) or
 *  missing (stored). So a row removed or added among others of its key leaves the others as they are, the one listed
 *  as missing is the one the sheet lost, and a stored row is updated only by the row read that is surely it. */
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
    counts: { read: read.length, stored: 0, added: 0, changed: 0, missing: 0 },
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
    // the rest: each stored row with the row read that is surely it (updated), then new ones numbered after the key's
    const pairs = pairUp(left.map((r) => r.cells), free.map((x) => x.cells));
    for (const [i, j] of pairs) {
      const was = free[j], { cells } = left[i];
      was.taken = true;
      const cols = cells.flatMap((c, n) => (c === was.cells[n] ? [] : [col(n)]));
      plan.update.push({ rowNo: was.rowNo, cells });
      plan.details.changed.push({ rowNo: was.rowNo, key: was.key, cols: cols.length ? cols : ["width"] });
    }
    const paired = new Set(pairs.map(([i]) => i));
    left.filter((_, i) => !paired.has(i)).forEach((r, i) => added.push({ ...r, key: `${k} #${g.held.length + i + 1}` }));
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
