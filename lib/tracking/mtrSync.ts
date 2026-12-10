// The hourly MTR sync (n8n, POST /api/tracking/mtr-sync): the MTR sheet's rows → the engine's 'mtr' input rows, read
// from the MTR sheet itself (no longer through the planning sheet's =IMPORTRANGE tab 'MTR Delivery'), each cell as the
// planning sheet's reading made it (sheetInputs.ts cellOf). Pure: the rows come in read (lib/server/tracking.ts reads
// the sheet and writes them); the guards, the row key and what a run would insert, update, revive or find gone are here.
import { MTR_COLS as M, type Cell } from "./engine";
import { cellOf, colLetters as col } from "./sheetInputs";
import { MONTH_NAMES, isoOf, serialOf } from "@/lib/domain/dates";

/** The MTR sheet ("Daily MTR Report SF01 To PF01"): row 1 is a title, row 2 the header, the MTRs from row 3. */
export const MTR_SHEET = { id: "1X1Cj4IuhlEVdzdHcT8M-Aw9D_8mkijqrhwxCYbaUs4c", name: "Daily MTR Report SF01 To PF01", tab: "Daily Report MTRs" } as const;
/** A:J, the columns the engine's 'mtr' rows hold (K, L: not read). */
const MTR_WIDTH = 10;
export const MTR_RANGE = `'${MTR_SHEET.tab}'!A2:J`;

/** Row 2 of the MTR sheet, A:J. */
export const MTR_HEADER = ["Date", "Month", "SOI#", "MSN#", "Product Name", "Product CODE", "MTR#", "MTR QTY", "MTR Status", "MO Number"] as const;
/** The columns read by place, whose header must stay exactly as above (trimmed): the engine's A (date), C (SOI), D (MSN),
 *  E (product), G (MTR#), H (qty), J (MO), and F (product code) of the row key. B (month) and I (status) are kept, not
 *  read. */
const MTR_USED_COLS = [0, 2, 3, 4, 5, 6, 7, 9] as const;
/** A row's key (Beda 10-12, chosen on the 9,249 rows of that day): MTR#, SOI#, MSN#, Product Name, Product CODE, each
 *  trimmed, then `#n`, the row's place among the stored rows with the same five (rowNo order; a new row: after them).
 *  Not the date nor the quantity: they are what gets corrected, and a corrected row is updated where it is (its rowNo
 *  kept) when that is unambiguous; else it is a new row and the old one is gone (kept, not counted). */
const MTR_KEY_COLS = [6, 2, 3, 4, 5] as const;

/** The guards (Beda 10-12): never fewer than this share of the live MTR rows stored (a filter or a cut range on the
 *  sheet), never more than this share of rows unreadable (no date the engine can count after the text dates are read,
 *  or a quantity that is not a number: Codex's review 10-12), never more rows than this. */
const MIN_PERCENT = 98;
const MAX_UNREADABLE_PERCENT = 10;
/** A date later than this many days after today is a typo (Beda 10-12: e.g. 23-12-2028). */
const DAYS_AHEAD = 7;
/** No date before this one is real (the MTR sheet starts in 2025): a number or a text date before it is a typo
 *  (Codex's review 10-12: a number in column A was taken as a day whatever it was, 20261210 or 5). */
const FIRST_DAY = serialOf("2020-01-01")!;
/** The origin of a stored MTR row the sheet no longer has (Codex's reviews 10-12): kept, never deleted, but never
 *  counted (one rule for every reader: COUNTED / counted() in ./inputs); back in the sheet, it is origin "sheet" again,
 *  in place. */
export { MTR_GONE } from "./inputs";
/** The most pairs of rows of one key compared cell by cell (pairUp; the most rows of one key on 10-12: 3). */
const PAIR_MAX = 10_000;
/** How far ahead of the server's clock n8n's `readAt` may be (two clocks). */
const CLOCK_DRIFT_MS = 5 * 60_000;
export const MAX_ROWS = 100_000;
/** At most this many keys listed per kind in a run's log (the counts are whole). */
export const LIST_MAX = 50;

/** Why a run was refused, as its log says it: `rejected:<reason>`. */
type MtrRefusalReason = "header" | "empty" | "too-many" | "below-98pct" | "unreadable" | "bad-body" | "too-big" | "no-inputs" | "sheet-moved" | "full" | "busy" | "stale";

/** A sync refused: nothing is written; `status` is the HTTP answer, `reason` the run log's, `counts` what was known. */
export class MtrSyncRefused extends Error {
  constructor(message: string, readonly status: number, readonly reason: MtrRefusalReason, readonly counts: Partial<MtrCounts> = {}) {
    super(message);
    this.name = "MtrSyncRefused";
  }
}

/** The rows read: the header row (row 2) and the MTR rows after it, each `MTR_WIDTH` cells wide, empty rows left out;
 *  `sheetRows` = each row's row number in the MTR sheet (what the run log names a row by, to fix it there). */
export interface MtrRead { header: string[]; rows: Cell[][]; sheetRows: number[] }

const isBlankRow = (r: readonly Cell[]) => r.every((c) => c === "");
/** Column A not a date serial: the engine counts the row only on a serial. */
const undated = (r: readonly Cell[]) => typeof r[M.date] !== "number";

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
  return split(raw.map((row, i) => Array.from({ length: MTR_WIDTH }, (_, j) => cellOf(row?.[j], shown[i]?.[j]))));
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
    return Array.from({ length: MTR_WIDTH }, (_, j) => bodyCell(row[j], j, i));
  }));
}

/** A full ISO 8601 time with its zone: `2026-12-10T05:00:03Z`, `2026-12-10T08:00:03.120+03:00` (seconds required). */
const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;

/** The time `v` names, strictly (Codex's third review): a full ISO 8601 date and time with its zone, every part a real
 *  one (no 2026-02-30, no 24:00, a zone within ±14:00), else null. No date only, no number, no `Date` guess. */
export function isoTimeOf(v: unknown): Date | null {
  const m = typeof v === "string" ? ISO_TIME.exec(v) : null;
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const local = new Date(Date.UTC(y, mo - 1, d, h, mi, s, Number((m[7] ?? "0").slice(0, 3).padEnd(3, "0"))));
  const real = local.getUTCFullYear() === y && local.getUTCMonth() === mo - 1 && local.getUTCDate() === d && local.getUTCHours() === h && local.getUTCMinutes() === mi && local.getUTCSeconds() === s;
  const [zh, zm] = m[8] === "Z" ? [0, 0] : [Number(m[10]), Number(m[11])];
  if (!real || zh > 14 || zm > 59 || (zh === 14 && zm > 0)) return null;
  return new Date(local.getTime() - (m[9] === "-" ? -1 : 1) * (zh * 60 + zm) * 60_000);
}

/** When the rows n8n sends were read (`readAt`, required: Codex's reviews 10-12): a run never takes rows read at or
 *  before those of the last run taken. Missing, not a full ISO 8601 time with its zone (isoTimeOf), or more than 5
 *  minutes after the server's clock: refused (400). */
export function mtrReadAtOf(body: unknown, now: Date): Date {
  const v = (body as { readAt?: unknown } | null)?.readAt;
  const t = isoTimeOf(v);
  if (!t) throw new MtrSyncRefused("readAt is required: when the rows were read, a full ISO 8601 time with its zone (e.g. 2026-12-10T05:00:03Z or 2026-12-10T08:00:03+03:00).", 400, "bad-body");
  if (t.getTime() > now.getTime() + CLOCK_DRIFT_MS) throw new MtrSyncRefused(`readAt ${String(v)} is later than the server's clock (${now.toISOString()}).`, 400, "bad-body");
  return t;
}

/** A quantity the engine can sum: a number (Codex's review 10-12: a text or blank one never overwrites a stored row). */
const badQty = (r: readonly Cell[]) => typeof r[M.qty] !== "number";
/** Why the engine cannot count a row read (its date after mtrDates, its quantity), or null. */
const unreadable = (r: readonly Cell[]) =>
  undated(r) ? `no date the engine can count ('${String(r[M.date])}')` : badQty(r) ? `MTR QTY '${String(r[M.qty])}' is not a number` : null;

/** Why these rows may not be taken against the `stored` ones (the live MTR rows held from the sheet), or null. */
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
  const bad = read.rows.filter((r) => unreadable(r) !== null).length;
  if (bad * 100 > n * MAX_UNREADABLE_PERCENT) {
    const dates = read.rows.filter(undated).length, qty = read.rows.filter(badQty).length;
    return { reason: "unreadable", message: `${bad} of the ${n} rows cannot be counted (${dates} with no date the engine can count, ${qty} with a quantity that is not a number), more than ${MAX_UNREADABLE_PERCENT}%: not taken (a column changed, or formatted values sent: send UNFORMATTED_VALUE, dates as SERIAL_NUMBER).` };
  }
  return null;
}

// ---------- dates typed as text (Beda 10-12, option 2: they count) ----------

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
  const mo = /\d/.test(name) ? +name : MONTH_NAMES.findIndex((x) => name.length >= 3 && x.toLowerCase().startsWith(name)) + 1;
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
  const day = rows.map((r) => { const d = r[M.date]; return typeof d === "number" ? d : textDay(String(d)); });
  // the sheet's earliest date serial in range: a text date before it is a typo
  const lo = rows.reduce((m, r) => { const d = r[M.date]; return typeof d === "number" && d >= FIRST_DAY && d <= hi ? Math.min(m, d) : m; }, Infinity);
  const from = lo === Infinity ? FIRST_DAY : lo;
  const fine = (i: number) => day[i] !== null && day[i]! >= from && day[i]! <= hi;
  const mtrOf = (i: number) => String(rows[i][M.mtrNo] ?? "").trim();
  // the plausible days of each MTR#, and of the nearest rows above and below each row
  const ofMtr = new Map<string, Set<number>>();
  for (let i = 0; i < n; i++) if (fine(i) && mtrOf(i)) (ofMtr.get(mtrOf(i)) ?? ofMtr.set(mtrOf(i), new Set()).get(mtrOf(i))!).add(day[i]!);
  const above: (number | null)[] = [], below: (number | null)[] = Array(n).fill(null);
  for (let i = 0, last: number | null = null; i < n; i++) { above.push(last); if (fine(i)) last = day[i]; }
  for (let i = n - 1, last: number | null = null; i >= 0; i--) { below[i] = last; if (fine(i)) last = day[i]; }

  const counts: MtrDateCounts = { textDates: 0, textDatesConverted: 0, datesCorrected: 0, datesSkipped: 0 };
  const corrected: MtrDateNote[] = [], skipped: MtrDateNote[] = [];
  const out = rows.map((r, i) => {
    const num = typeof r[M.date] === "number";
    if (num && fine(i)) return r;
    if (!num) counts.textDates++;
    const text = String(r[M.date]), note = { row: read.sheetRows[i], mtr: mtrOf(i), text };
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

/** The sheet's columns (letters) in which a row read differs from its stored cells ("width": only its length). */
export function mtrColsOf(a: readonly Cell[], b: readonly Cell[]): string[] {
  const cols = a.flatMap((c, n) => (c === b[n] ? [] : [col(n)]));
  return cols.length ? cols : ["width"];
}

/** The five cells of a row's key, trimmed (a number and the same text are one key; the cells still tell them apart). */
export const mtrKeyOf = (cells: readonly Cell[]) => MTR_KEY_COLS.map((j) => String(cells[j] ?? "").trim()).join(" | ");

const same = (a: readonly Cell[], b: readonly Cell[]) => a.length === b.length && a.every((c, j) => c === b[j]);

/** What a run does to the rows: `read` = MTR rows the sheet gave, `stored` = the live MTR rows held from it before (the
 *  guard's base), `added` inserted, `changed` live rows updated in place, `gone` live rows the sheet no longer has (now
 *  MTR_GONE), `revived` MTR_GONE rows back in the sheet (live again, in place), `missing` the MTR_GONE rows after the
 *  run (kept, not counted), `badQty` rows read whose quantity is not a number. */
interface MtrPlanCounts { read: number; stored: number; added: number; changed: number; gone: number; revived: number; missing: number; badQty: number }
/** A run's counts, as its log keeps them. */
export interface MtrCounts extends MtrPlanCounts, MtrDateCounts {}

/** The listed rows (LIST_MAX of each at most): added, changed (and in which columns), gone (with their cells), revived
 *  (with the cells they had; every one revived with other cells, whatever the number), held (rows read that the engine cannot count: their key's stored rows kept as they were);
 *  and the text dates corrected or left out. */
export interface MtrDetails {
  added: string[];
  changed: { rowNo: number; key: string; cols: string[] }[];
  gone: { rowNo: number; key: string; cells: Cell[] }[];
  revived: { rowNo: number; key: string; was: Cell[]; cols: string[] }[];
  held: { row: number; key: string; why: string }[];
  /** rows taken now that are dated after today (added, revived, or their date changed). A later day can take a row
   *  with no change in the sheet (one dated after today + DAYS_AHEAD is not counted till then; intended, D224); no
   *  run's holds are stored, so it is not said whether an earlier run held it */
  ahead: { row: number; key: string; date: string; why: string }[];
  corrected: MtrDateNote[];
  skipped: MtrDateNote[];
}

/** A stored MTR row from the sheet: live (origin "sheet") or gone (MTR_GONE). */
export interface MtrStored { rowNo: number; cells: Cell[]; gone?: boolean }

/** What a run does to the stored rows: `update` live rows changed in place and `revive` gone rows back (live again;
 *  both keep their rowNo), `gone` live rows the sheet no longer has (made MTR_GONE, never deleted), `insert` the new
 *  rows in sheet order (they go after the last stored row). */
interface MtrPlan {
  counts: MtrPlanCounts;
  details: Pick<MtrDetails, "added" | "changed" | "gone" | "revived" | "held" | "ahead">;
  update: { rowNo: number; cells: Cell[] }[];
  revive: { rowNo: number; cells: Cell[] }[];
  gone: number[];
  insert: Cell[][];
}

/** Which of the rows read (`a`) are which stored rows (`b`) of one key, their twins taken: [a's index, b's index]. A
 *  pair is made only when each is the other's one closest row (the most cells equal; rows exactly alike are one
 *  choice, not a tie), again as pairs are made. Nothing is paired by place or on a tie (Codex's review 10-12): a row
 *  read left over is new, a stored one left over is gone, so the rows counted are the sheet's whichever it was. */
function pairUp(a: readonly Cell[][], b: readonly Cell[][]): [number, number][] {
  const pairs: [number, number][] = [];
  if (!a.length || !b.length || a.length * b.length > PAIR_MAX) return pairs; // thousands of rows of one key: none surely one
  const ra = new Set(a.keys()), rb = new Set(b.keys());
  const score = a.map((x) => b.map((y) => x.reduce<number>((s, c, j) => s + (c === y[j] ? 1 : 0), 0)));
  /** The one index of `of` with the highest score (the first of rows alike), -1 on a tie. */
  const best = (of: Set<number>, s: (k: number) => number, cells: readonly Cell[][]) => {
    let top = -1, at = -1, tie = false;
    for (const k of of) {
      const v = s(k);
      if (v > top) [top, at, tie] = [v, k, false];
      else if (v === top && !same(cells[k], cells[at])) tie = true;
    }
    return tie ? -1 : at;
  };
  for (let found = true; found && ra.size && rb.size; ) {
    found = false;
    for (const i of [...ra]) {
      const j = best(rb, (k) => score[i][k], b);
      if (j < 0 || best(ra, (k) => score[k][j], a) !== i) continue;
      pairs.push([i, j]);
      ra.delete(i);
      rb.delete(j);
      found = true;
    }
  }
  return pairs;
}

/** The rows read against the stored ones (the MTR rows from the sheet, live and gone, in rowNo order), by key. Within the
 *  rows of one key (true duplicates, a split quantity, the same MTR line on two days): a row the sheet still has
 *  exactly is matched to its stored twin first (a live one before a gone one, which is revived); the rest pair up by
 *  their cells with the live rows left (none: the gone ones) only when as many are left on each side and the pairing
 *  is unambiguous (pairUp: updated, or revived);
 *  a row read left over is inserted, a live row left over is gone. So the live rows are always the sheet's rows (Codex's review 10-12). A key with a row the
 *  engine cannot count (no date, a quantity that is not a number) is held: its stored rows stay as they are, live or
 *  gone, nothing inserted, and the row is listed (`held`) until the sheet is set right. `sheetRows` = the rows' rows in
 *  the MTR sheet. `today` (the run's factory day serial) lists the rows taken now that are dated after it (`ahead`). */
export function mtrPlan(stored: readonly MtrStored[], read: readonly Cell[][], sheetRows: readonly number[] = [], today?: number): MtrPlan {
  type Held = { rowNo: number; cells: Cell[]; gone: boolean; key: string; taken: boolean };
  const groups = new Map<string, { held: Held[]; read: { at: number; cells: Cell[] }[] }>();
  const groupOf = (k: string) => groups.get(k) ?? groups.set(k, { held: [], read: [] }).get(k)!;
  for (const r of stored) {
    if (isBlankRow(r.cells)) continue;
    const k = mtrKeyOf(r.cells), g = groupOf(k);
    g.held.push({ rowNo: r.rowNo, cells: r.cells, gone: !!r.gone, key: `${k} #${g.held.length + 1}`, taken: false });
  }
  read.forEach((cells, at) => groupOf(mtrKeyOf(cells)).read.push({ at, cells }));
  const plan: MtrPlan = {
    counts: { read: read.length, stored: 0, added: 0, changed: 0, gone: 0, revived: 0, missing: 0, badQty: read.filter(badQty).length },
    details: { added: [], changed: [], gone: [], revived: [], held: [], ahead: [] }, update: [], revive: [], gone: [], insert: [],
  };
  /** A row taken now (not counted before, or its date changed) dated after today: listed (`ahead`). */
  const ahead = (at: number, key: string, cells: readonly Cell[]) => {
    const d = cells[M.date];
    if (today === undefined || typeof d !== "number" || d <= today) return;
    plan.details.ahead.push({ row: sheetRows[at] ?? at, key, date: isoOf(d), why: `taken, dated ${isoOf(d)} (after today, within today + ${DAYS_AHEAD})` });
  };
  const added: { at: number; cells: Cell[]; key: string }[] = [];
  for (const [k, g] of groups) {
    plan.counts.stored += g.held.filter((x) => !x.gone).length;
    const bad = g.read.flatMap((r) => { const why = unreadable(r.cells); return why ? [{ row: sheetRows[r.at] ?? r.at, key: k, why }] : []; });
    if (bad.length) { // held: the stored rows of this key as they are
      plan.details.held.push(...bad);
      plan.counts.missing += g.held.filter((x) => x.gone).length;
      continue;
    }
    // live rows first: a row read alike a live one and a gone one is the live one (none revived for nothing)
    const order = [...g.held.filter((x) => !x.gone), ...g.held.filter((x) => x.gone)];
    // a row the sheet still has as it is: its stored twin, untouched (a gone twin: revived as it was)
    const left = g.read.filter((r) => {
      const twin = order.find((x) => !x.taken && same(x.cells, r.cells));
      if (!twin) return true;
      twin.taken = true;
      if (twin.gone) {
        plan.revive.push({ rowNo: twin.rowNo, cells: r.cells });
        plan.details.revived.push({ rowNo: twin.rowNo, key: twin.key, was: twin.cells, cols: [] });
        ahead(r.at, twin.key, r.cells);
      }
      return false;
    });
    // the live rows left, or (none) the gone ones: a row gone long ago never stops its key's live rows being corrected
    // in place. As many rows left on each side, or no pair at all (Codex's review 10-12: a key that gained or lost a
    // row is not guessed at; its rows read are new, its stored ones gone, and the rows counted are still the sheet's)
    const liveLeft = order.filter((x) => !x.taken && !x.gone);
    const free = liveLeft.length ? liveLeft : order.filter((x) => !x.taken);
    const pairs = left.length === free.length ? pairUp(left.map((r) => r.cells), free.map((x) => x.cells)) : [];
    for (const [i, j] of pairs) {
      const was = free[j], { cells, at } = left[i];
      was.taken = true;
      if (was.gone || cells[M.date] !== was.cells[M.date]) ahead(at, was.key, cells);
      if (was.gone) {
        plan.revive.push({ rowNo: was.rowNo, cells });
        plan.details.revived.push({ rowNo: was.rowNo, key: was.key, was: was.cells, cols: mtrColsOf(cells, was.cells) });
      } else {
        plan.update.push({ rowNo: was.rowNo, cells });
        plan.details.changed.push({ rowNo: was.rowNo, key: was.key, cols: mtrColsOf(cells, was.cells) });
      }
    }
    const paired = new Set(pairs.map(([i]) => i));
    left.filter((_, i) => !paired.has(i)).forEach((r, i) => added.push({ ...r, key: `${k} #${g.held.length + i + 1}` }));
    for (const x of g.held) {
      if (x.taken) continue;
      plan.counts.missing++;
      if (x.gone) continue; // gone already: stays so
      plan.gone.push(x.rowNo);
      plan.details.gone.push({ rowNo: x.rowNo, key: x.key, cells: x.cells });
    }
  }
  added.sort((a, b) => a.at - b.at);
  for (const x of added) ahead(x.at, x.key, x.cells);
  plan.insert = added.map((x) => x.cells);
  const byRow = <T extends { rowNo: number }>(l: T[]) => l.sort((a, b) => a.rowNo - b.rowNo);
  byRow(plan.update);
  byRow(plan.revive);
  plan.gone.sort((a, b) => a - b);
  Object.assign(plan.counts, { added: plan.insert.length, changed: plan.update.length, gone: plan.gone.length, revived: plan.revive.length });
  plan.details = {
    added: added.slice(0, LIST_MAX).map((x) => x.key),
    changed: byRow(plan.details.changed).slice(0, LIST_MAX),
    gone: byRow(plan.details.gone).slice(0, LIST_MAX),
    // a row revived with other cells is listed whatever the number (its old cells are nowhere else); a twin, LIST_MAX
    revived: byRow(plan.details.revived).filter((x, i) => i < LIST_MAX || x.cols.length),
    held: plan.details.held.sort((a, b) => a.row - b.row).slice(0, LIST_MAX),
    ahead: plan.details.ahead.sort((a, b) => a.row - b.row).slice(0, LIST_MAX),
  };
  return plan;
}
