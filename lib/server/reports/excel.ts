import "server-only";
import ExcelJS from "exceljs";
import { shareStyles } from "@/lib/excel/shareStyles";
import { fixSheetPr } from "@/lib/excel/sheetPr";
import { addNativeCharts, type NativeChart, type NativeSeries, type NativeShape, type NativeSparks, type SheetDrawing } from "@/lib/excel/nativeCharts";
import { columnLetter } from "@/lib/domain/sheetStyle";
import { isProductLine } from "@/lib/domain/lines";
import type { BlockView, Cell, CellTone, ChartView, ColumnView, DrawingView, TableView, TileView, TreeNode, TreeView } from "@/lib/domain/reports/run";
import type { Accent, CellRule, ExcelNav, Format, PrintSpec, Query, ReportLook, SheetSpec, XlColor, XlStyle } from "@/lib/domain/reports/spec";
import { cappedCalc, DAY_DATE, dateOfText, literal, periodField, rowCalc, srcFormula, type DataRefs, type Src } from "@/lib/domain/reports/formulas";
import { sourceOf } from "@/lib/domain/reports/sources";
import { OTHER_NAME } from "@/lib/domain/aiChart";
import { restOf } from "@/lib/domain/reports/charts";
import { inSlotOrder, NO_SLOT, seriesSlots } from "@/lib/domain/reports/seriesSlots";
import { isEmpty, type Row } from "@/lib/domain/reports/template";
import { accentHex, excelLookOf, zeroFormat, type ExcelLook } from "@/lib/domain/reports/look";
import type { SectionView } from "./view";

// A report's Excel file (ADR 0107, #802; Beda 15-12): one sheet per page, written from the same views the screen draws,
// so the file holds what the tab shows (every row of a table, not only its first page). House look: a green title band
// with the report's filters, each section under its ruled heading, tiles as cards, tables with ATC green heads, banded
// rows, their colours and a Total row, numbers as numbers in the app's formats; a chart as its figures and Excel's own
// chart over them (bar, line, area, combo, pie). A figure's link to a screen leads to the app; a link to a page of the
// same report (a drill: a figure to the records behind it) leads inside the file, to that page's sheet and the rows of
// its table the link's filter words pick (selected as a range when they stand together).

// Its look (font, sizes, colours, row heights) is the definition's (`look.excel`, lib/domain/reports/look.ts, #823):
// a change of it is an API edit; its defaults are the app's one Excel theme (#1103: hairlines under the rows, light heads,
// – for a zero, tiles as cards). The tones (a share's heat, a level, a status) keep their fixed colours.
const MUTED = "6B7280", INK = "111827", REST = "A6A6A6"; // REST: what a chart sums as Other
const TONE_FILL: Partial<Record<CellTone, string>> = { "pct-0": "FBD9D3", "pct-1": "FDE5CF", "pct-2": "FFF2CC", "pct-3": "E6F0D8", "pct-4": "DCEFE4" };
const TONE_INK: Partial<Record<CellTone, string>> = { "pct-0": "9C2006", "pct-1": "9C2006", "pct-2": "7F6000", "pct-3": "136041", "pct-4": "136041", ok: "136041", bad: "9C2006", warn: "7F6000", muted: MUTED };
/** A finding's level cell (Blocked, Needs review, Ready). */
const LEVEL_FILL: Partial<Record<CellTone, string>> = { bad: "FBD9D3", warn: "FFF2CC", ok: "DCEFE4" };
const BADGE_INK: Record<string, string> = { danger: "9C2006", success: "136041", info: "1D4ED8", warning: "7F6000", neutral: "374151" };
const NUM_FMT: Partial<Record<Format, string>> = { int: "#,##0", num: "#,##0.##", pct: "0%", hours: '0.0" h"', sign: "+#,##0;-#,##0;0", day: "ddd d mmm yyyy" };


const argb = (hex: string) => `FF${hex}`;
/** A tree's nodes in order, each with its depth and whether it shows at first (every node above it open). */
function walk(nodes: readonly TreeNode[], depth = 0, shown = true): { n: TreeNode; depth: number; shown: boolean }[] {
  return nodes.flatMap((n) => [{ n, depth, shown }, ...walk(n.kids, depth + 1, shown && n.open)]);
}

/** A colour lightened toward white by `by` (0 = itself, 1 = white). */
const tint = (hex: string, by: number) => [0, 2, 4].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) + (255 - parseInt(hex.slice(i, i + 2), 16)) * by).toString(16).padStart(2, "0")).join("").toUpperCase();
const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });
const ruleOf = (hex: string): Partial<ExcelJS.Border> => ({ style: "medium", color: { argb: argb(hex) } });
/** A line round a cell (an input box, a card). */
const boxOf = (side: Partial<ExcelJS.Border>): Partial<ExcelJS.Borders> => ({ top: side, bottom: side, left: side, right: side });
/** A table cell's frame in the look (#1103): a hairline under the row, or round the cell. */
const frameOf = (L: ExcelLook): Partial<ExcelJS.Borders> => {
  const hair: Partial<ExcelJS.Border> = { style: "thin", color: { argb: argb(L.rule) } };
  return L.grid === "boxed" ? boxOf(hair) : { bottom: hair };
};
/** A figure's number format in the look: – for a zero when it asks (a day's is a date). */
const fmtOf = (L: ExcelLook, f: Format): string | undefined => { const n = NUM_FMT[f]; return n && f !== "day" ? zeroFormat(L, n) : n; };
/** An Excel sheet's name: at most 31 characters, none of \ / ? * [ ] :, unique in the file. */
const sheetName = (t: string, used: Set<string>) => {
  const base = t.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet";
  let n = base, k = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 28)} ${k++}`;
  used.add(n.toLowerCase());
  return n;
};
/** A link to the app as a HYPERLINK formula, so every viewer draws it in the cell's own font (a hyperlink field turns web
 *  blue and underlined in some); Excel takes at most 255 characters a text there, a longer address or text stays a hyperlink. */
const linkValue = (url: string, text: string): ExcelJS.CellValue =>
  url.length <= 250 && text.length <= 250 ? { formula: `HYPERLINK(${literal(url)},${literal(text)})`, result: text } : { text, hyperlink: url };
/** A tile's small line in the file (#832): one block character a point, its height by the point's place in the range. */
const BARS = "▁▂▃▄▅▆▇█";
const sparkText = (v: readonly (number | null)[] | undefined): string => {
  const nums = (v ?? []).filter((n): n is number => n !== null);
  if (nums.length < 2) return "";
  const lo = Math.min(...nums), hi = Math.max(...nums);
  return v!.map((n) => (n === null ? " " : BARS[hi === lo ? 3 : Math.round(((n - lo) / (hi - lo)) * 7)])).join("");
};
const quoted = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`;

/** Excel's paper size numbers (#948). */
const PAPER_SIZE = { A4: 9, A3: 8, letter: 1 } as const;
/** A print header / footer (#948): "left | centre | right", each part's {title} {sheet} {date} {page} {pages} as
 *  Excel's own codes, a small font, an "&" of the text doubled. */
export function headerFooterOf(template: string, title: string): string {
  const parts = template.split("|").map((x) => x.trim());
  const code = (t: string) => t.replace(/&/g, "&&").replace(/\{(title|sheet|date|page|pages)\}/g, (_m, k: string) =>
    k === "title" ? title.replace(/&/g, "&&") : k === "sheet" ? "&A" : k === "date" ? "&D" : k === "page" ? "&P" : "&N");
  const at = parts.length === 1 ? ["", parts[0], ""] : parts.length === 2 ? [parts[0], "", parts[1]] : parts.slice(0, 3);
  return ["&L", "&C", "&R"].map((p, i) => (at[i] ? `${p}&8${code(at[i])}` : "")).join("");
}
/** How many rows a search lists per page (#900), and its hidden sheet of running match counts. */
const SEARCH_HITS = 40, SEARCH_SHEET = "Search rows";

/** The file's inputs (#890, Beda 16-12: a Data sheet at the end of the file): each query's rows a figure reads, once, as
 *  its source gave them (a derived column a formula over its row), one block under the other; every figure of the
 *  pages is a formula over them (lib/domain/reports/formulas.ts). */
export const DATA_SHEET = "Data";
interface DataBlock { q: Query; rows: readonly Row[]; top: number; cols: string[]; at: Map<string, string>; idx: Map<Row, number>; refs: DataRefs }
class DataSheet {
  blocks = new Map<readonly Row[], DataBlock>();
  next = 1;
  /** The file's period cells (#948), when it has them: a period source's figures follow them. */
  period: { from: string; to: string } | null = null;
  constructor(readonly rowsOf: Map<Query, Row[]>) {}

  /** Where a query's rows sit (placed on first use), or null when it read none. */
  refs(q: Query): DataRefs | null {
    const rows = this.rowsOf.get(q);
    if (!rows?.length) return null;
    const had = this.blocks.get(rows);
    if (had) return had.refs;
    const src = sourceOf(q.source);
    const cols = [...(src?.columns.map((c) => c.id) ?? [])];
    for (const r of rows) for (const [k, v] of Object.entries(r)) if (!cols.includes(k) && (v === null || ["string", "number", "boolean"].includes(typeof v))) cols.push(k);
    // the day as a date, for the period cells (#948)
    const day = this.period ? periodField(q) : null;
    if (day && cols.includes(day)) cols.push(DAY_DATE);
    const top = this.next, first = top + 2, last = first + rows.length - 1;
    const at = new Map(cols.map((c, i) => [c, columnLetter(i + 1)]));
    const idx = new Map(rows.map((r, i) => [r, first + i]));
    const sheet = quoted(DATA_SHEET);
    const refs: DataRefs = {
      rows: rows.length,
      range: (f) => (at.has(f) ? `${sheet}!$${at.get(f)}$${first}:$${at.get(f)}$${last}` : null),
      cell: (r, f) => (at.has(f) && idx.has(r) ? `${sheet}!$${at.get(f)}$${idx.get(r)}` : null),
      ...(day && at.has(DAY_DATE) && this.period ? { period: { field: DAY_DATE, ...this.period } } : {}),
    };
    this.blocks.set(rows, { q, rows, top, cols, at, idx, refs });
    this.next = last + 3;
    return refs;
  }

  /** The sheet: each block under its source's name, its columns' heads, its rows; a derived column as its formula. */
  write(ws: ExcelJS.Worksheet, L: ExcelLook) {
    const widths: number[] = [];
    for (const b of this.blocks.values()) {
      const src = sourceOf(b.q.source);
      const title = ws.getCell(b.top, 1);
      title.value = `${src?.title ?? b.q.source}${b.q.window === "month" ? " · month to date" : b.q.window ? ` · last ${b.q.window} days` : ""}${b.q.offset ? ` · ${-b.q.offset} before` : ""}`;
      title.font = { bold: true, size: L.size + 1, color: { argb: argb(L.brand) } };
      b.cols.forEach((c, i) => {
        const h = ws.getCell(b.top + 1, i + 1), col = src?.columns.find((x) => x.id === c);
        h.value = c === DAY_DATE ? "Day (date)" : col?.label ?? c;
        h.font = { bold: true, size: L.size, color: { argb: argb(L.headInk) } };
        h.fill = solid(L.brand);
        h.border = frameOf(L);
        widths[i + 1] = Math.max(widths[i + 1] ?? 8, Math.min(30, (col?.label ?? c).length + 2));
      });
      b.rows.forEach((r, n) => {
        const R = b.top + 2 + n;
        b.cols.forEach((c, i) => {
          const x = ws.getCell(R, i + 1), v = r[c], col = src?.columns.find((y) => y.id === c);
          if (c === DAY_DATE) {
            const day = periodField(b.q), at = day ? b.at.get(day) : undefined;
            x.value = at ? ({ formula: dateOfText(`${at}${R}`), result: "" } as ExcelJS.CellFormulaValue) : null;
            x.numFmt = NUM_FMT.day!;
            x.font = { size: L.size, color: { argb: argb(L.brandDark) } };
            x.border = frameOf(L);
            return;
          }
          const ops = col?.calc?.of.map((o) => (b.at.has(o) ? `${b.at.get(o)}${R}` : null)) ?? [];
          const f = !col?.calc ? null : col.calc.op === "capped" ? cappedCalc(col.calc, r, b.refs) : ops.every(Boolean) ? rowCalc(col.calc, ops as string[]) : null;
          // a value as the runner reads it (a yes / no as its words): the conditions compare the same words
          const val = isEmpty(v) ? null : typeof v === "boolean" ? String(v) : (v as string | number);
          x.value = f ? ({ formula: f, result: typeof val === "number" ? val : "" } as ExcelJS.CellFormulaValue) : val;
          if (col && NUM_FMT[col.format] && col.format !== "day") x.numFmt = NUM_FMT[col.format]!;
          x.font = { size: L.size, ...(f ? { color: { argb: argb(L.brandDark) } } : {}) };
          x.border = frameOf(L);
          if (typeof val === "string") widths[i + 1] = Math.max(widths[i + 1] ?? 8, Math.min(40, val.length + 2));
        });
      });
    }
    widths.forEach((w, i) => { if (i > 0) ws.getColumn(i).width = w; });
    ws.eachRow((row) => row.eachCell((c) => { if (!c.font?.name) c.font = { ...c.font, name: L.font }; }));
  }
}

/** The shifts a Shift cell picks (#1099), in its formulas' order, and their words in the cell. */
export const SHIFTS = ["full", "day", "night"] as const;
export type Shift = (typeof SHIFTS)[number];
const SHIFT_WORD: Record<Shift, string> = { full: "Day + Night", day: "Day", night: "Night" };
/** The Day cell's first choice: the whole period (#1212). */
export const ALL_DAYS = "All days";

/** What a sheet's Day and Shift cells pick (#1099, #1212): the recorded days of the file's period (null: no Day cell;
 *  "" = all of them), whether it has a Shift cell, the pick its own views are, and the views of every pick by `pickKey`. */
export interface PagePicks { days: readonly string[] | null; shifts: boolean; own: { day: string; shift: Shift }; views: Record<string, SectionView[]>;
  /** Some of its tables read the state now (at risk, stopped work), the same whatever day is picked. */
  now?: boolean }
export const pickKey = (day: string, shift: Shift) => `${day}|${shift}`;
/** A page of the report as the file writes it. */
export interface BookPage { id: string; title: string; sheet?: SheetSpec; sections: SectionView[];
  /** The page's views for each pick of its sheet's Day / Shift cells: its tables' figures follow them. */
  picks?: PagePicks }

/** A recorded day as the Day cell lists it ("Thu 17-12"). */
const dayWord = (iso: string) => `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${iso.slice(8, 10)}-${iso.slice(5, 7)}`;
/** The hidden sheet holding the Day cell's list (longer than a list typed in the cell may be). */
const LISTS_SHEET = "Lists";
/** The hidden sheet of the figures whose picks are too long for one formula (Book.choose). */
const PICKS_SHEET = "Day picks";
/** The longest CHOOSE a cell holds: two of them (a link and its words) stay under Excel's 8,192 characters. */
const LONGEST = 3900;
/** A figure as a formula's operand: a number, a text, or "" (nothing). */
const operand = (c: Cell | null | undefined) => (!c || isEmpty(c.v) ? (c && c.t && c.t !== "—" ? words(c.t) : '""') : typeof c.v === "number" ? String(c.v) : words(c.t));
/** A text in a formula: Excel takes at most 255 characters of it. */
const words = (t: string) => literal(t.length > 250 ? `${t.slice(0, 249)}…` : t);
/** The value of the pick shown: a CHOOSE over the picks, its repeated values named once when that is much shorter (Excel
 *  takes a formula of at most 8,192 characters). */
function chooseOf(index: string, parts: readonly string[]): string {
  const plain = `CHOOSE(${index},${parts.join(",")})`;
  if (plain.length < 1500) return plain;
  const own = [...new Set(parts)], short = `CHOOSE(CHOOSE(${index},${parts.map((x) => own.indexOf(x) + 1).join(",")}),${own.join(",")})`;
  return short.length < plain.length ? short : plain;
}

/** A `when` rule over the cell's own value as an Excel formula over the range's first cell (#1225: Excel's own conditional
 *  format, so the colour follows the sheet's Day / Shift pick as the figure does), or null: it reads another field, a
 *  template or a list, which the runner judges and the cell is painted with. Same reading as the runner's `matches`:
 *  contains ignores case (SEARCH), a compare needs a number. */
export function liveWhen(rule: CellRule): ((cell: string) => string) | null {
  if (rule.kind !== "when" || rule.field) return null;
  const v = rule.value;
  if (Array.isArray(v) || (typeof v === "string" && v.includes("{"))) return null;
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
  const cmp = { gt: ">", gte: ">=", lt: "<", lte: "<=" } as const;
  switch (rule.op) {
    case "contains": return v === undefined || v === "" ? null : (c) => `NOT(ISERROR(SEARCH(${literal(String(v))},${c})))`;
    case "empty": return (c) => `LEN(${c}&"")=0`;
    case "notEmpty": return (c) => `LEN(${c}&"")>0`;
    case "eq": case "ne": {
      if (v === undefined) return null;
      const same = (c: string) => (n !== null ? `AND(ISNUMBER(${c}),${c}=${n})` : `(${c}&"")=${literal(String(v))}`);
      return rule.op === "eq" ? same : (c) => `NOT(${same(c)})`;
    }
    case "gt": case "gte": case "lt": case "lte": return n === null ? null : (c) => `AND(ISNUMBER(${c}),${c}${cmp[rule.op as keyof typeof cmp]}${n})`;
    default: return null;
  }
}

/** A link to a page of the same report, written once every sheet is (its rows are known then). */
interface Drill { ws: ExcelJS.Worksheet; r: number; col: number; v: unknown; t: string; page: string; params: [string, string][]; hash: string;
  /** The figure as a formula over its row (a column's calc, #883), shown by the link in place of the number. */
  expr?: string;
  /** Its sheet's Day / Shift cells (#1212): a drill to a figure's own rows leads to the rows of the pick shown. */
  pick?: { keys: string[]; index: string; own: string };
  /** On a row that holds another row in another day's pick (a day table): its rows in the file's own pick only. */
  ownOnly?: boolean }
/** A table as written: its page, its id, its filter words and each row's values of them with its sheet row (and its
 *  source row, which the report's slicers read, #1146). */
interface Written { page: string; id: string; params: string[]; head: number; cols: number; rows: { f: Record<string, string>; r: number; row?: Row }[];
  /** A day table: a row of the sheet holds another row in another day's pick. */
  moves?: boolean }
/** A report's field filter (a slicer): its address word and the field it narrows a source by. */
export interface Slicer { param: string; field: string }

/** What every sheet of one file shares: the app's address, the report's word, its pages' sheets and the links inside it. */
class Book {
  drills: Drill[] = [];
  tables: Written[] = [];
  /** The search blocks as written (#900): their sheet and the row of their input, filled once every sheet is. */
  searches: { ws: ExcelJS.Worksheet; r: number }[] = [];
  sheets = new Map<string, string>();
  /** The names of the sheets whose tab is hidden (#1440): Excel follows no link into one, so none is written. */
  hidden = new Set<string>();
  /** The report's pages as written (their views in every Day / Shift pick): a figure's own rows are read off them. */
  pages: readonly BookPage[] = [];
  readonly data: DataSheet;
  /** Picks too long for one formula: a row each on the hidden sheet, a column a pick. */
  private long = new Map<string, { r: number; parts: readonly string[] }>();
  constructor(readonly base: string, readonly slug: string, readonly look: ExcelLook, rowsOf: Map<Query, Row[]> = new Map(), readonly slicers: readonly Slicer[] = []) { this.data = new DataSheet(rowsOf); }

  /** The value of the pick shown: a CHOOSE in the cell, or (a month of days of long words) read off the hidden sheet. */
  choose(index: string, parts: readonly string[]): string {
    const f = chooseOf(index, parts);
    if (f.length <= LONGEST) return f;
    const key = JSON.stringify(parts), row = this.long.get(key) ?? { r: this.long.size + 1, parts };
    this.long.set(key, row);
    return `INDEX(${quoted(PICKS_SHEET)}!$A$${row.r}:$${columnLetter(parts.length)}$${row.r},${index})`;
  }

  /** The hidden sheet of the long picks; an empty one a formula too (INDEX reads a blank cell as 0). */
  writeLong(wb: ExcelJS.Workbook) {
    if (!this.long.size) return;
    const ws = wb.addWorksheet(PICKS_SHEET, { state: "hidden" });
    for (const { r, parts } of this.long.values()) parts.forEach((x, i) => { ws.getCell(r, i + 1).value = { formula: x } as ExcelJS.CellFormulaValue; });
  }

  /** A figure's formula over the Data sheet, or null (it stays the app's value). */
  formula(src: Src | undefined): string | null {
    if (!src) return null;
    const refs = this.data.refs(src.q);
    return refs ? srcFormula(src, refs) : null;
  }

  /** The page and filter words of a link to a page of this report, or null (a screen of the app). */
  inside(h: string): { page: string; params: [string, string][]; hash: string } | null {
    const u = new URL(h, "http://app.local");
    const page = u.searchParams.get("page");
    if (u.pathname !== `/reports/${this.slug}` || !page || !this.sheets.has(page)) return null;
    return { page, params: [...u.searchParams].filter(([k, v]) => k !== "page" && v !== ""), hash: u.hash.slice(1) };
  }

  /** Each drill to the rows its words pick on the target page: the table named by the link (else the first whose
   *  filters or source rows take its words), the matching rows as a range when they stand together, else the first; no
   *  match = the table. A slicer's word picks the rows whose field holds it, as on the screen (#1146). */
  resolve(wb?: ExcelJS.Workbook) {
    const slicer = new Map(this.slicers.map((s) => [s.param, s.field]));
    const figures = wb ? new FigureRows(wb, this, slicer) : null;
    // a word a table reads: one of its filters, or a slicer whose field its rows hold
    const reads = (t: Written, k: string) => t.params.includes(k) || (slicer.has(k) && !!t.rows[0]?.row && slicer.get(k)! in t.rows[0].row!);
    const valueOf = (t: Written, r: Written["rows"][number], k: string) => (t.params.includes(k) ? r.f[k] : String(r.row?.[slicer.get(k)!] ?? ""));
    for (const d of this.drills) {
      const sheet = this.sheets.get(d.page)!, tables = this.tables.filter((t) => t.page === d.page);
      const keys = d.params.map(([k]) => k);
      const t = (d.hash ? tables.find((x) => x.id === d.hash || x.id.startsWith(`${d.hash}-`)) : undefined)
        ?? tables.find((x) => keys.some((k) => reads(x, k))) ?? tables[0];
      const hitsOf = (x: Written) => { const want = d.params.filter(([k]) => reads(x, k)); return x.rows.filter((r) => want.every(([k, v]) => valueOf(x, r, k) === v)); };
      let at = "A1";
      if (t) {
        // no row of its table: the page's next table that reads its words and has them (#1225: a figure of pieces only
        // has no unit rows, its pieces are in the table of pieces short of a whole unit)
        let on = t, hits = hitsOf(t);
        if (!hits.length) for (const x of tables) {
          if (x === t || !keys.some((k) => reads(x, k))) continue;
          const h = hitsOf(x);
          if (h.length) { on = x; hits = h; break; }
        }
        const last = columnLetter(Math.max(1, on.cols)), a = hits[0]?.r, z = hits[hits.length - 1]?.r;
        // the rows between that are empty in the file's own Day / Shift pick (another pick's rows, #1212) keep the range
        const span = hits.length > 0 && on.rows.every((r) => r.r < a || r.r > z || hits.includes(r) || !r.row);
        at = !hits.length ? `A${t.head}` : span ? `A${a}:${last}${z}` : `A${a}`;
      }
      // a Daily Report figure (#1225 follow-up, Beda 21-12): its own block of rows, its units on top and its pieces under
      // them, as the app's drill shows them, in the Day / Shift pick the sheet shows
      const own = d.ownOnly ? null : figures?.links(d);
      if (own) {
        const x = d.ws.getCell(d.r, d.col), fig = d.expr ?? (typeof d.v === "number" ? String(d.v) : literal(d.t));
        x.value = { formula: `HYPERLINK(${own},${fig})`, result: typeof d.v === "number" ? d.v : d.expr && isEmpty(d.v) ? "" : d.t };
        continue;
      }
      const x = d.ws.getCell(d.r, d.col), to = `#${quoted(sheet)}!${at}`;
      if (this.hidden.has(sheet)) {
        // the figure stays in its own look: no link, nor a link's ink
        x.value = d.expr ? { formula: d.expr, result: typeof d.v === "number" ? d.v : isEmpty(d.v) ? "" : d.t } as ExcelJS.CellFormulaValue : typeof d.v === "number" ? d.v : d.t;
        if (x.font?.color?.argb === argb(this.look.brandDark)) { const font = { ...x.font }; delete font.color; x.font = font; }
        continue;
      }
      // the rows of a day table hold other rows in the other picks: the link leads to them in the file's own pick, else to the table
      const loc = d.pick && (d.ownOnly || t?.moves) ? `IF(${d.pick.index}=${d.pick.keys.indexOf(d.pick.own) + 1},${literal(to)},${literal(`#${quoted(sheet)}!A${t?.head ?? 1}`)})` : literal(to);
      // a formula's text is at most 255 characters: a longer one (a finding) stays a link of the cell
      x.value = typeof d.v !== "number" && d.t.length > 250 ? { text: d.t, hyperlink: to }
        : { formula: `HYPERLINK(${loc},${d.expr ?? (typeof d.v === "number" ? d.v : literal(d.t))})`, result: typeof d.v === "number" ? d.v : d.expr && isEmpty(d.v) ? "" : d.t };
    }
  }
}

/** The tables a figure's own rows are read from (Beda 21-12): its units (by MO; shot blasting by paper) and its pieces
 *  that made no whole unit (`day-pcs`, the source deptPieces). */
const UNIT_TABLES = ["units-mos", "shot-units"], PCS_TABLE = "day-pcs";
/** The sheet of the figures' own rows, the last one that shows. */
const FIGURE_SHEET = "Figure rows";
const LEFT = { horizontal: "left", vertical: "middle" } as const, CENTER = { horizontal: "center", vertical: "middle" } as const;
/** The empty rows between two blocks of it (#1438): more than a screen holds, so a figure opens on its own block alone. */
const FIGURE_GAP = 40;
/** The day and shift a figure's title ends with (the file's own); its block in another pick says that pick's instead. */
const FIGURE_WHEN = /\s+·\s+(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{2}-\d{2}-\d{4}(?:\s+·\s+(?:Day \+ Night|Day|Night))?\s*$/;

/** Each Daily Report figure's own rows (Beda 21-12: "like the app: a click gives a table of the units on top and the
 *  pieces under it, for what I clicked"): a block per figure and Day / Shift pick on the sheet Figure rows, its units
 *  table then its pieces table with their totals; the figure's link leads to the block of the pick its sheet shows. A
 *  figure whose link names no such table keeps the plain drill. */
class FigureRows {
  private ws: ExcelJS.Worksheet | null = null;
  private row = 1;
  private cols = 1;
  /** Blocks already written, by their words: a block is its figure in one pick, whose day and shift its title says. */
  private made = new Map<string, string>();
  private widths: number[] = [];
  private width(col: number, text: string) { this.widths[col] = Math.max(this.widths[col] ?? 14, Math.min(48, text.length + 3)); }
  constructor(private readonly wb: ExcelJS.Workbook, private readonly book: Book, private readonly slicer: Map<string, string>) {}

  /** The link location of the figure's blocks (a CHOOSE over its sheet's pick), or null: not such a figure. */
  links(d: Drill): string | null {
    const page = this.book.pages.find((p) => p.id === d.page);
    if (!page || (d.hash !== PCS_TABLE && !UNIT_TABLES.includes(d.hash)) || !this.tables(page, null, PCS_TABLE)) return null;
    const keys = d.pick?.keys ?? [null];
    const at = keys.map((k) => literal(`#${quoted(FIGURE_SHEET)}!${this.block(d, page, k)}`));
    return at.length === 1 || at.every((x) => x === at[0]) ? at[0] : `CHOOSE(${d.pick!.index},${at.join(",")})`;
  }

  /** The page's tables of an id (a split table's parts too) in a pick (null = the page's own views). */
  private tables(page: BookPage, key: string | null, id: string): TableView[] | null {
    const own = page.picks ? pickKey(page.picks.own.day, page.picks.own.shift) : null;
    const sections = key === null || key === own || !page.picks ? page.sections : page.picks.views[key] ?? [];
    const out = sections.flatMap((x) => x.views).filter((v): v is TableView => v.kind === "table" && (v.id === id || v.id.startsWith(`${id}-`)));
    return out.length ? out : null;
  }

  /** A table's rows the figure's words pick: each word its filter reads, or a slicer whose field its rows hold. */
  private rowsOf(d: Drill, ts: TableView[] | null): { t: TableView; rows: TableView["rows"] } | null {
    if (!ts) return null;
    const rows = ts.flatMap((t) => t.rows.filter((r) => {
      // its field's value: off its source row when the run traced it (the file's own pick), else its column's words
      const src = r.cells.map((c) => c.src).find((x) => !!x && "row" in x) as { row: Row } | undefined;
      const valueOf = (field: string) => (src && field in src.row ? String(src.row[field] ?? "") : (() => { const i = t.columns.findIndex((c) => c.key === field); return i < 0 ? null : r.cells[i]?.t ?? ""; })());
      return d.params.every(([k, v]) => {
        if (t.filters.some((f) => f.param === k)) return r.f[k] === v;
        const field = this.slicer.get(k), got = field ? valueOf(field) : null;
        return got === null || got === v;
      });
    }));
    return { t: ts[0], rows };
  }

  /** The block of the figure in a pick, written once: its range. */
  private block(d: Drill, page: BookPage, key: string | null): string {
    const units = d.hash === PCS_TABLE ? null : this.rowsOf(d, this.tables(page, key, d.hash)), pcs = this.rowsOf(d, this.tables(page, key, PCS_TABLE));
    const title = d.params.find(([k]) => k === "fig")?.[1] ?? d.t;
    const pick = key ? key.split("|") : null, when = pick ? `${pick[0] ? dayWord(pick[0]) : ALL_DAYS}  ·  ${SHIFT_WORD[pick[1] as keyof typeof SHIFT_WORD] ?? SHIFT_WORD.full}` : "";
    const parts = [units && { name: "Units", ...units }, pcs && { name: units ? "Pieces short of a whole unit" : "Pieces", ...pcs }].filter((x): x is NonNullable<typeof x> => !!x);
    const words = JSON.stringify([title, when, parts.map((p) => [p.name, p.rows.map((r) => r.cells.map((c) => c.t))])]);
    const had = this.made.get(words);
    if (had) return had;
    const ws = this.ws ??= this.wb.addWorksheet(FIGURE_SHEET, { views: [{ showGridLines: false }], properties: { tabColor: { argb: argb("9CA3AF") } } });
    const L = this.book.look, start = this.row;
    const t = ws.getCell(this.row++, 1);
    t.value = when ? `${title.replace(FIGURE_WHEN, "")}  ·  ${when}` : title;
    t.alignment = LEFT;
    t.font = { name: L.font, bold: true, size: L.size + 2, color: { argb: argb(L.brandDark) } };
    for (const p of parts) {
      const cols = p.t.columns.map((c, k) => ({ c, k })).filter(({ c }) => !c.screenOnly);
      this.cols = Math.max(this.cols, cols.length);
      const h = ws.getCell(this.row++, 1);
      h.value = `${p.name} (${p.rows.length})`;
      h.alignment = LEFT;
      h.font = { name: L.font, bold: true, size: L.size + 1, color: { argb: argb(L.brand) } };
      const head = this.row++;
      cols.forEach(({ c }, i) => {
        const x = ws.getCell(head, i + 1);
        x.value = c.label;
        this.width(i + 1, c.label);
        x.alignment = CENTER;
        x.font = { name: L.font, bold: true, size: L.size, color: { argb: argb(L.brandDark) } };
        x.fill = solid(L.band);
        x.border = { bottom: ruleOf(L.brand) };
      });
      if (!p.rows.length) { const x = ws.getCell(this.row++, 1); x.value = "none"; x.alignment = CENTER; x.font = { name: L.font, size: L.size, italic: true, color: { argb: argb(MUTED) } }; }
      const first = this.row;
      for (const r of p.rows) {
        cols.forEach(({ c, k }, i) => {
          const cell = r.cells[k], x = ws.getCell(this.row, i + 1);
          x.value = typeof cell?.v === "number" ? cell.v : cell?.t || null;
          if (typeof cell?.v === "number") { const nf = fmtOf(L, c.format); if (nf) x.numFmt = nf; }
          this.width(i + 1, cell?.t ?? "");
          x.alignment = CENTER;
          x.font = { name: L.font, size: L.size };
          x.border = { bottom: { style: "hair", color: { argb: argb("D1D5DB") } } };
        });
        this.row++;
      }
      // the total of each figure column the table totals
      if (p.rows.length && p.t.total) {
        cols.forEach(({ c, k }, i) => {
          const x = ws.getCell(this.row, i + 1), tot = p.t.total![k];
          if (i === 0) x.value = "Total";
          else if (c.numeric && tot && typeof tot.v === "number") x.value = { formula: `SUM(${columnLetter(i + 1)}${first}:${columnLetter(i + 1)}${this.row - 1})`, result: p.rows.reduce((a, r) => a + (typeof r.cells[k]?.v === "number" ? (r.cells[k].v as number) : 0), 0) } as ExcelJS.CellFormulaValue;
          x.alignment = CENTER;
          x.font = { name: L.font, bold: true, size: L.size, color: { argb: argb(L.brandDark) } };
          x.fill = solid(L.total);
        });
        this.row++;
      }
      this.row++;
    }
    const range = `A${start}:${columnLetter(Math.max(this.cols, 1))}${this.row - 2}`;
    this.row += FIGURE_GAP - 1;
    this.widths.forEach((w, i) => { ws.getColumn(i).width = w; });
    this.made.set(words, range);
    return range;
  }
}

class SheetWriter {
  row = 1;
  widths: number[] = [];
  charts: NativeChart[] = [];
  /** Its shapes and sparklines (#999), drawn after ExcelJS wrote the file. */
  shapes: NativeShape[] = [];
  sparks: NativeSparks[] = [];
  /** Rows dressed once the sheet's width is known: the title band and the sections' ruled headings. */
  bands: { r: number; kind: "title" | "sub" | "section"; accent?: string }[] = [];
  /** A figure's address in the pick shown, by its cell (a day table's row that is another row in another pick). */
  private locs = new Map<string, string>();
  /** Rows holding a wrapped text: Excel sizes them; every other table row is the look's height. */
  wrapped = new Set<number>();
  /** Table rows, sized once the sheet is written (a compact table's a little lower). */
  bodyRows: { r: number; compact: boolean }[] = [];
  /** Columns the definition folds, and the last column a table shows unfolded (#1438). */
  folds = new Set<number>();
  shown = 0;
  /** Columns a definition gave a width (characters): they keep it. */
  fixed: number[] = [];
  /** A finding's words, spread from their column to the sheet's last and wrapped (its lines counted then). */
  spreads: { r: number; col: number; text: string }[] = [];
  readonly L: ExcelLook;
  /** The sheet's Day / Shift cells (#1099, #1212): every pick's key in its formulas' order, the index of the pick as
   *  a formula over the cells, and the key of its own views. */
  pick: { keys: string[]; index: string; own: string; days: boolean } | null = null;
  /** The block being written in the other picks (set per view by the book), by pick key. */
  alt: Record<string, BlockView | undefined> | null = null;
  /** A table cell's frame in the look. */
  readonly frame: Partial<ExcelJS.Borders>;
  constructor(readonly ws: ExcelJS.Worksheet, readonly book: Book, public page: string) { this.L = book.look; this.frame = frameOf(this.L); }

  /** The Day cell (#1212: All days or one recorded day, its list on the hidden Lists sheet) and the Shift cell (#1099:
   *  Day + Night / Day / Night) on the row under the title; the tables below follow them. */
  pickCells(p: PagePicks, list: string | null) {
    const r = this.row++, L = this.L;
    let col = 1;
    const put = (name: string, value: string, formula: string, error: string) => {
      const label = this.ws.getCell(r, col), x = this.ws.getCell(r, col + 1);
      label.value = name; label.font = { bold: true, size: L.size, color: { argb: argb(L.brandDark) } };
      label.alignment = { horizontal: "right", vertical: "middle" };
      x.value = value;
      x.dataValidation = { type: "list", allowBlank: false, formulae: [formula], showErrorMessage: true, errorTitle: name, error };
      x.font = { bold: true, size: L.size, color: { argb: argb(L.brandDark) } };
      x.fill = solid("FFF2CC"); x.border = boxOf(ruleOf(L.brand)); x.alignment = { horizontal: "center", vertical: "middle" };
      x.protection = { locked: false };
      this.width(col + 1, value);
      col += 2;
      return `$${columnLetter(col - 1)}$${r}`;
    };
    const days = p.days && list ? ["", ...p.days] : null, shifts = p.shifts ? [...SHIFTS] : [p.own.shift];
    const dayRef = days ? put("Day", p.own.day ? dayWord(p.own.day) : ALL_DAYS, list!, "Pick All days or a day of the list") : null;
    const shiftRef = p.shifts ? put("Shift", SHIFT_WORD[p.own.shift], `"${SHIFTS.map((k) => SHIFT_WORD[k]).join(",")}"`, "Pick Day + Night, Day or Night") : null;
    const at = this.ws.getCell(r, col), note = this.ws.getCell(r, col + 1);
    note.value = `pick ${[dayRef ? "a day" : "", shiftRef ? "a shift" : ""].filter(Boolean).join(" and ")}: every table on this sheet shows it${p.now && dayRef ? " (at risk, stopped work, work in progress and kits: always as they stand now)" : ""}`;
    note.font = { italic: true, size: L.size - 1, color: { argb: argb(MUTED) } };
    this.ws.getRow(r).height = 20;
    const dayAt = dayRef ? `MATCH(${dayRef},${list},0)` : null;
    const shiftAt = shiftRef ? `MATCH(${shiftRef},{${SHIFTS.map((x) => `"${SHIFT_WORD[x]}"`).join(",")}},0)` : null;
    this.pick = {
      keys: (days ?? [p.own.day]).flatMap((d) => shifts.map((s) => pickKey(d, s))),
      index: `$${columnLetter(col)}$${r}`,
      own: pickKey(p.own.day, p.own.shift), days: !!days,
    };
    // the pick's number, once, unseen beside the cells: every figure's CHOOSE and every day row's colour read it
    at.value = { formula: dayAt && shiftAt ? `(${dayAt}-1)*${SHIFTS.length}+${shiftAt}` : (dayAt ?? shiftAt)!, result: this.pick.keys.indexOf(this.pick.own) + 1 } as ExcelJS.CellFormulaValue;
    at.numFmt = ";;;";
  }

  width(col: number, text: string, cap = 48) { this.widths[col] = Math.max(this.widths[col] ?? 8, Math.min(cap, text.length + 2)); }

  /** The title band; `back` = an empty band under it, for the way back to the index. Nothing says when the file was made
   *  or by whom (Beda 28-12, #1438): Change history keeps it. */
  title(text: string, back: boolean) {
    const c = this.ws.getCell(this.row, 1);
    c.value = text;
    c.font = { bold: true, size: this.L.titleSize, color: { argb: argb(this.L.headInk) } };
    c.alignment = this.L.titleAlign === "center" ? { horizontal: "center", vertical: "middle" } : { vertical: "middle", indent: 1 };
    this.ws.getRow(this.row).height = Math.max(24, this.L.titleSize * 1.9);
    this.bands.push({ r: this.row++, kind: "title" });
    if (!back) return;
    this.ws.getRow(this.row).height = 18;
    this.bands.push({ r: this.row++, kind: "sub" });
  }

  section(text: string, note?: string, accent?: string) {
    const c = this.ws.getCell(this.row, 1);
    c.value = this.L.bands ? text.toUpperCase() : text;
    c.font = { bold: true, size: this.L.size + (this.L.bands ? 1 : 3), color: { argb: argb(this.L.bands ? this.L.headInk : accent ?? INK) } };
    if (this.L.bands) c.alignment = { vertical: "middle", indent: 1 };
    this.ws.getRow(this.row).height = 22;
    this.bands.push({ r: this.row++, kind: "section", ...(accent ? { accent } : {}) });
    if (note) { const n = this.ws.getCell(this.row++, 1); n.value = note; n.font = { italic: true, size: this.L.size - 1, color: { argb: argb(MUTED) } }; }
    this.row++;
  }

  heading(text: string) {
    const c = this.ws.getCell(this.row++, 1);
    c.value = text;
    c.font = { bold: true, size: this.L.size + 1, color: { argb: argb(this.L.brand) } };
  }

  /** One figure in its format, its tone and its link (a screen of the app, or a page of the report: a drill). */
  cell(r: number, col: number, c: Cell, format: Format, zebra = false, alt?: Record<string, Cell | null>, day = false, moves = false) {
    const x = this.ws.getCell(r, col);
    const empty = c.v === null || c.v === undefined || c.v === "";
    const inside = c.h && !empty ? this.book.inside(c.h) : null;
    const url = c.h && !inside ? `${this.book.base}${c.h}` : null;
    // a figure from its source: a formula over the Data sheet (#890), the app's figure its cached result
    // (an empty figure that reads words of its own, "no target", keeps them)
    const expr = typeof c.v === "number" || (empty && (c.t === "—" || c.t === "")) ? this.book.formula(c.src) : null;
    if (empty && expr) {
      x.value = { formula: url ? `HYPERLINK(${literal(url)},${expr})` : expr, result: "" } as ExcelJS.CellFormulaValue;
      const nf = fmtOf(this.L, format); if (nf) x.numFmt = nf;
    } else if (empty) x.value = c.t === "—" ? null : c.t;
    else if (typeof c.v === "number") {
      const f = expr ?? String(c.v);
      x.value = url ? { formula: `HYPERLINK(${literal(url)},${f})`, result: c.v } : expr ? { formula: expr, result: c.v } : c.v;
      const nf = fmtOf(this.L, format); if (nf) x.numFmt = nf;
    } else if (format === "day" && typeof c.v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.v)) {
      x.value = new Date(`${c.v}T00:00:00Z`);
      x.numFmt = NUM_FMT.day!;
    } else x.value = url ? linkValue(url, c.t) : c.t;
    // the figure in each day x shift, picked by the sheet's Day / Shift cells (#1099, #1212); left as is when they agree
    let shifted: string | null = null;
    if (alt && this.pick) {
      const { own, keys, index } = this.pick, cur = x.value as ExcelJS.CellValue;
      const main = inside ? (expr ?? operand(c)) : cur && typeof cur === "object" && "formula" in cur ? cur.formula ?? operand(c) : operand(c);
      const parts = keys.map((k) => (k === own ? main : operand(alt[k])));
      // a day table's link: the screen of the app of the pick shown, whatever the figure reads
      const to = day && !inside ? keys.map((k) => { const h = k === own ? c.h : alt[k]?.h; return h && !this.book.inside(h) ? words(`${this.book.base}${h}`) : '""'; }) : [];
      if (to.some((u) => u !== to[0])) {
        const loc = this.book.choose(index, to);
        this.locs.set(`${r},${col}`, loc);
        shifted = `HYPERLINK(${loc},${this.book.choose(index, keys.map((k) => (k === own ? expr ?? operand(c) : operand(alt[k]))))})`;
      } else if (keys.some((k, i) => k !== own && parts[i] !== operand(c))) shifted = this.book.choose(index, parts);
      if (shifted && !inside) x.value = { formula: shifted, result: typeof c.v === "number" ? c.v : empty ? "" : c.t } as ExcelJS.CellFormulaValue;
      // a figure only another pick holds keeps the column's number format
      if (shifted && keys.some((k) => typeof alt[k]?.v === "number")) { const nf = fmtOf(this.L, format); if (nf) x.numFmt = nf; }
    }
    if (inside) this.book.drills.push({ ws: this.ws, r, col, v: c.v, t: c.t, ...inside, ...(shifted ?? expr ? { expr: shifted ?? expr! } : {}), ...(this.pick ? { pick: this.pick } : {}), ...(moves ? { ownOnly: true } : {}) });
    const linked = !!(url || inside);
    const ink = c.b ? BADGE_INK[c.b] : c.n ? TONE_INK[c.n] : linked ? this.L.brandDark : undefined;
    x.font = { size: this.L.size, ...(ink ? { color: { argb: argb(ink) } } : {}), ...(c.b || c.n === "ok" || c.n === "bad" || (linked && typeof c.v === "number") ? { bold: true } : {}) };
    if (c.n && TONE_FILL[c.n]) x.fill = solid(TONE_FILL[c.n]!);
    else if (zebra && this.L.zebra !== "FFFFFF") x.fill = solid(this.L.zebra);
    x.border = this.frame;
    const long = typeof c.v !== "number" && c.t.length > this.L.wrapAt;
    x.alignment = { horizontal: typeof c.v === "number" ? "center" : "left", vertical: "middle", wrapText: long, indent: typeof c.v === "number" ? 0 : 1 };
    if (long) this.wrapped.add(r);
    this.width(col, format === "day" && !empty ? `${c.t} 0000` : c.t); // a day is written with its year in Excel
  }

  head(r: number, labels: string[]) {
    labels.forEach((l, i) => {
      const x = this.ws.getCell(r, i + 1);
      x.value = l;
      // light heads (#1103): the band's fill, dark words, a brand rule under them; solid: brand fill, headInk words
      const light = this.L.heads === "light";
      x.font = { bold: true, size: this.L.size, color: { argb: argb(light ? this.L.brandDark : this.L.headInk) } };
      x.fill = solid(light ? this.L.band : this.L.brand);
      x.border = light ? { ...(this.L.grid === "boxed" ? this.frame : {}), bottom: ruleOf(this.L.brand) } : this.frame;
      x.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      this.width(i + 1, l.slice(0, 22));
    });
    this.ws.getRow(r).height = this.L.headHeight;
  }

  /** A table on a sheet with a Day cell (Beda 22-12, #1241): each day's rows from the top, its first column and its
   *  groups' headings too, so a day shows its own rows only. The rows of every pick laid one over another (the n-th row of
   *  the sheet = the n-th row of the pick shown), a group's heading a row among them, the columns of every pick; null = a
   *  table whose groups fold (its outline is the sheet's, one for every pick) or that draws a trend. */
  dayForm(own: TableView): { v: TableView; alts: Map<TableView["rows"][number], Record<string, (Cell | null)[]>>; paints: Map<TableView["rows"][number], string[][]>; totals: Record<string, (Cell | null)[]> | null } | null {
    const pick = this.pick;
    if (!pick?.days || !this.alt) return null;
    const views = Object.fromEntries(pick.keys.map((k) => { const x = k === pick.own ? own : this.alt![k]; return [k, x?.kind === "table" ? x : null]; })) as Record<string, TableView | null>;
    const all = Object.values(views).filter((x): x is TableView => !!x);
    if (all.some((t) => t.spark || t.groups?.some((g) => !g.open))) return null;
    // the columns of every pick: one only another day has, after the column it follows there
    const columns = [...own.columns];
    for (const t of all) t.columns.forEach((c, i) => {
      if (columns.some((x) => x.key === c.key)) return;
      const before = t.columns.slice(0, i).reverse().find((x) => columns.some((y) => y.key === x.key));
      columns.splice(before ? columns.findIndex((x) => x.key === before.key) + 1 : 0, 0, c);
    });
    const none = (): Cell => ({ v: null, t: "" });
    type Item = { row: TableView["rows"][number]; paint: string[] };
    const itemsOf = (t: TableView): Item[] => {
      const at = columns.map((c) => t.columns.findIndex((x) => x.key === c.key)), out: Item[] = [];
      let g = -1;
      for (const r of t.rows) {
        if (t.groups && r.g !== undefined && r.g !== g) {
          g = r.g;
          const label = `${t.groups[g].label} (${t.rows.filter((x) => x.g === g).length})`, total = t.groups[g].total;
          out.push({ row: { cells: columns.map((_, i) => { const c = at[i] < 0 ? undefined : total?.[at[i]]; return i === 0 ? { v: label, t: label } : typeof c?.v === "number" ? { v: c.v, t: c.t } : none(); }), f: {}, s: "" }, paint: columns.map(() => "group") });
        }
        const cells = at.map((i) => (i < 0 ? none() : r.cells[i]));
        out.push({ row: { cells, f: r.f, s: r.s }, paint: cells.map((c, i) => {
          const live = c.x?.accent && columns[i].rules?.some((rule) => rule.kind === "when" && rule.accent === c.x!.accent && liveWhen(rule) !== null);
          return c.x?.accent && !live ? `accent ${c.x.accent}` : c.n && TONE_FILL[c.n] ? `tone ${c.n}` : c.b && BADGE_INK[c.b] ? `badge ${c.b}` : c.n && TONE_INK[c.n] ? `tone ${c.n}` : t.band && (r.g ?? 0) % 2 === 1 ? "band" : "";
        }) });
      }
      if (!out.length) out.push({ row: { cells: columns.map((_, i) => (i === 0 ? { v: t.empty, t: t.empty } : none())), f: {}, s: "" }, paint: columns.map(() => "") });
      return out;
    };
    const items = Object.fromEntries(pick.keys.map((k) => [k, views[k] ? itemsOf(views[k]!) : []]));
    const n = Math.max(1, ...Object.values(items).map((x) => x.length));
    const alts = new Map<TableView["rows"][number], Record<string, (Cell | null)[]>>(), paints = new Map<TableView["rows"][number], string[][]>();
    const rows = Array.from({ length: n }, (_, i) => {
      const row = items[pick.own][i]?.row ?? { cells: columns.map(none), f: {}, s: "" };
      alts.set(row, Object.fromEntries(pick.keys.map((k) => [k, items[k][i]?.row.cells ?? columns.map(() => null)])));
      paints.set(row, columns.map((_, c) => pick.keys.map((k) => items[k][i]?.paint[c] ?? "")));
      return row;
    });
    // the Total row: over the rows, or (a table whose groups' subtotals stand among them) each pick's own total
    const totalOf = (t: TableView | null) => columns.map((c) => { const i = t?.columns.findIndex((x) => x.key === c.key) ?? -1; return i < 0 ? null : t!.total?.[i] ?? null; });
    const subs = all.some((t) => t.groups?.some((g) => g.total)), has = all.some((t) => t.total);
    const totals = has ? Object.fromEntries(pick.keys.map((k) => [k, totalOf(views[k])])) : null;
    const total = totals ? columns.map((_, i): Cell => {
      const c = totals[pick.own][i];
      const some = Object.values(totals).map((x) => x[i]).find((x) => typeof x?.v === "number");
      return typeof c?.v === "number" || !some ? c ?? (i === 0 ? { v: "Total", t: "Total" } : none()) : { v: 0, t: "0" };
    }) : null;
    return { v: { ...own, columns, rows, total, groups: undefined, band: undefined }, alts, paints, totals: subs ? totals : null };
  }

  /** The look of a day row's cell that changes with the pick (a group's heading, a status' colour), and nothing for the
   *  rows the day has not: Excel's own conditional formats over the pick's number. */
  dayPaint(paints: Map<string, string[]>, first: number, last: number, cols: number) {
    const L = this.L, Z = columnLetter(cols);
    const white: Partial<ExcelJS.Border> = { style: "thin", color: { argb: argb("FFFFFF") } };
    this.ws.addConditionalFormatting({ ref: `A${first}:${Z}${last}`, rules: [{ type: "expression", priority: 1, formulae: [`COUNTBLANK($A${first}:$${Z}${first})=${cols}`], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: argb("FFFFFF") } }, border: { top: white, left: white, bottom: white, right: white } } } as ExcelJS.ConditionalFormattingRule] });
    for (const [key, cells] of paints) {
      const [paint, picks] = key.split("|"), [kind, word] = paint.split(" ");
      const hex = kind === "accent" ? accentHex(L, word as Accent) : null;
      const fill = kind === "group" ? L.band : kind === "band" ? tint(L.brand, 0.86) : hex ? tint(hex, 0.82) : kind === "tone" ? TONE_FILL[word as keyof typeof TONE_FILL] : undefined;
      const ink = kind === "group" ? L.brandDark : hex ?? (kind === "tone" ? TONE_INK[word as keyof typeof TONE_INK] : kind === "badge" ? BADGE_INK[word] : undefined);
      const at = picks.split(",").map((k) => `${this.pick!.index}=${k}`);
      this.ws.addConditionalFormatting({ ref: cells.join(" "), rules: [{ type: "expression", priority: 2, formulae: [at.length > 1 ? `OR(${at.join(",")})` : at[0]],
        style: { ...(fill ? { fill: { type: "pattern", pattern: "solid", bgColor: { argb: argb(fill) } } } : {}), font: { ...(kind === "band" ? {} : { bold: true }), ...(ink ? { color: { argb: argb(ink) } } : {}) } } } as ExcelJS.ConditionalFormattingRule] });
    }
  }

  table(own: TableView) {
    const day = this.dayForm(own);
    if (day) return this.write(day.v, day.v, (row, k) => Object.fromEntries(this.pick!.keys.map((s) => [s, day.alts.get(row)![s][k]])), () => undefined, day);
    // the same table in the other picks (#1099, #1212): a row by its group and its first cell's words, a cell by its
    // column's key; when the first cell names several rows (Sources' Line), by its leading text cells (MO, stage …: a
    // status further on changes by day), else by all its text columns (#1146). Rows of the same words pair in order (a
    // day's row is never read twice), and a row only another pick holds (a week's MO of an earlier day) joins the
    // table, empty in the picks without it.
    type Body = TableView["rows"][number];
    const groupOf = (t: TableView, row: Body) => (row.g !== undefined ? t.groups?.[row.g]?.label ?? "" : "");
    const lead = own.columns.findIndex((c) => c.numeric);
    const ways = [[0], own.columns.slice(0, lead < 0 ? undefined : lead).map((_, i) => i), own.columns.flatMap((c, i) => (c.numeric ? [] : [i]))];
    const wordsOf = (t: TableView, row: Body, at: number[]) => [groupOf(t, row), ...at.map((i) => row.cells[i]?.t ?? "")].join("\u0000");
    const by = ways.find((at) => new Set(own.rows.map((row) => wordsOf(own, row, at))).size === own.rows.length) ?? ways[2];
    const others = this.pick && this.alt ? this.pick.keys.map((s) => {
      const t = this.alt![s];
      const rows = new Map<string, Body[]>();
      if (t?.kind === "table") for (const row of t.rows) { const k = wordsOf(t, row, by); rows.set(k, [...(rows.get(k) ?? []), row]); }
      return { s, t: t?.kind === "table" ? t : null, rows, at: new Map(t?.kind === "table" ? t.columns.map((c, i) => [c.key, i] as const) : []) };
    }) : [];
    // a grouped table's row joins its group by its label, a group only another pick holds after the table's own
    const groups = own.groups ? [...own.groups] : undefined;
    const extra: Body[] = [];
    if (others.length) {
      const has = new Map<string, number>();
      for (const row of own.rows) { const k = wordsOf(own, row, by); has.set(k, (has.get(k) ?? 0) + 1); }
      for (const o of others) for (const [k, rows] of o.rows) {
        for (const row of rows.slice(has.get(k) ?? 0)) {
          let g: number | undefined;
          if (groups && o.t && row.g !== undefined) {
            const label = groupOf(o.t, row);
            g = groups.findIndex((x) => x.label === label);
            // its subtotals: the other pick's, so the heading's SUBTOTAL over its rows is written (and follows the cells)
            const og = o.t.groups?.[row.g], total = og?.total ? own.columns.map((c) => { const j = o.at.get(c.key); return j === undefined ? { v: null, t: "" } : og.total![j] ?? { v: null, t: "" }; }) : null;
            if (g < 0) { groups.push({ label, open: og?.open ?? false, total }); g = groups.length - 1; }
            else if (!groups[g].total && total) groups[g] = { ...groups[g], total };
          }
          // its words where its columns are this table's, the rest filled in by the picks
          extra.push({ cells: own.columns.map((c, i) => { const j = o.at.get(c.key); return by.includes(i) && j !== undefined ? { v: row.cells[j]?.v ?? null, t: row.cells[j]?.t ?? "" } : { v: null, t: "" }; }), f: row.f, s: "", ...(g !== undefined ? { g } : {}) });
          has.set(k, (has.get(k) ?? 0) + 1);
        }
      }
    }
    // a row of the other picks stands beside the rows it shares the most leading words with (the same line, component,
    // stage: a drill's rows stay one range, #1146), a group's rows together
    const merged = [...own.rows];
    const partsOf = (row: Body) => [String(row.g ?? 0), ...by.map((i) => row.cells[i]?.t ?? "")];
    for (const row of extra) {
      const p = partsOf(row);
      let at = -1, best = 0;
      merged.forEach((x, i) => {
        const q = partsOf(x);
        if (q[0] !== p[0]) return;
        let n = 1; while (n < p.length && q[n] === p[n]) n++;
        if (n >= best) { best = n; at = i; }
      });
      merged.splice(at < 0 ? merged.length : at + 1, 0, row);
    }
    if (groups) merged.sort((a, b) => (a.g ?? 0) - (b.g ?? 0));
    const v: TableView = extra.length ? { ...own, rows: merged, ...(groups ? { groups } : {}) } : own;
    const nth = new Map<Body, number>(), seen = new Map<string, number>();
    for (const row of v.rows) { const k = wordsOf(v, row, by); nth.set(row, seen.get(k) ?? 0); seen.set(k, (seen.get(k) ?? 0) + 1); }
    const byKey = (row: Body, key: string) => (others.length
      ? Object.fromEntries(others.map((a) => { const x = a.rows.get(wordsOf(v, row, by))?.[nth.get(row) ?? 0], i = a.at.get(key); return [a.s, x && i !== undefined ? x.cells[i] ?? null : null]; })) as Record<string, Cell | null>
      : undefined);
    // a group's heading in the other picks: its label and how many rows it holds there (#1212)
    const groupAlt = (label: string) => (others.length && this.pick ? Object.fromEntries(this.pick.keys.map((k) => {
      const t = this.alt![k];
      if (!t || t.kind !== "table") return [k, null];
      const n = t.rows.filter((row) => groupOf(t, row) === label).length;
      return [k, n ? { v: `${label} (${n})`, t: `${label} (${n})` } : null];
    })) as Record<string, Cell | null> : undefined);
    this.write(v, own, (row, k) => (k === 0 ? undefined : byKey(row, v.columns[k].key)), groupAlt, null);
  }

  /** The table on the sheet: its heads, its rows (a cell's figure in the other picks by `altOf`), its Total. */
  write(v: TableView, own: TableView, altOf: (row: TableView["rows"][number], k: number) => Record<string, Cell | null> | undefined, groupAlt: (label: string) => Record<string, Cell | null> | undefined, day: ReturnType<SheetWriter["dayForm"]>) {
    const groupOf = (t: TableView, row: TableView["rows"][number]) => (row.g !== undefined ? t.groups?.[row.g]?.label ?? "" : "");
    if (v.title) this.heading(v.title);
    // a column's detail line (the SOI under the MO) goes in its own column beside it
    const cols: { c: ColumnView; k: number; sub: boolean }[] = [];
    v.columns.forEach((c, k) => { if (c.screenOnly) return; cols.push({ c, k, sub: false }); if (v.rows.some((r) => r.cells[k].s || (day && Object.values(day.alts.get(r)!).some((x) => x[k]?.s)))) cols.push({ c, k, sub: true }); });
    // the heads over the columns of a group (#828): one merged cell over each run of a group
    if (cols.some(({ c }) => c.group)) {
      const r = this.row;
      let start = 0;
      cols.forEach(({ c }, i) => {
        const next = cols[i + 1]?.c.group;
        if (next !== undefined && next === c.group) return;
        if (c.group) {
          const x = this.ws.getCell(r, start + 1);
          x.value = c.group;
          x.font = { bold: true, size: this.L.size, color: { argb: argb(this.L.headInk) } };
          x.alignment = { horizontal: "center", vertical: "middle" };
          for (let k = start; k <= i; k++) { const y = this.ws.getCell(r, k + 1); y.fill = solid(this.L.heads === "light" ? this.L.brand : this.L.brandDark); y.border = boxOf({ style: "thin", color: { argb: argb("FFFFFF") } }); }
          if (i > start) this.ws.mergeCells(r, start + 1, r, i + 1);
        }
        start = i + 1;
      });
      this.ws.getRow(r).height = this.L.rowHeight + 4;
      this.row++;
    }
    const head = this.row;
    this.head(head, cols.map(({ c, sub }) => (sub ? `${c.label} · detail` : c.label)));
    cols.forEach(({ c }, i) => { if (c.folded) this.folds.add(i + 1); else this.shown = Math.max(this.shown, i + 1); });
    cols.forEach(({ c, sub }, i) => { if (c.width && !sub) this.fixed[i + 1] = Math.max(this.fixed[i + 1] ?? 0, c.width); });
    const written: Written = { page: this.page, id: v.id, params: v.filters.map((f) => f.param), head, cols: cols.length, rows: [], ...(day ? { moves: v.rows.some((r) => movesOf(day.alts.get(r)!)) } : {}) };
    this.book.tables.push(written);
    const paints = new Map<string, string[]>();
    this.row++;
    if (!v.rows.length) { this.ws.getCell(this.row, 1).value = v.empty; this.ws.getCell(this.row, 1).font = { italic: true, color: { argb: argb(MUTED) } }; this.row++; }
    const bodyAt: number[] = [], groupAt: { r: number; total: Cell[] | null; rows: number[] }[] = [];
    let group = -1;
    v.rows.forEach((r, n) => {
      // a group's heading row, its subtotals beside it; its rows one outline level in, folded unless it opens (#828)
      if (v.groups && r.g !== undefined && r.g !== group) {
        group = r.g;
        const g = v.groups[group], count = own.rows.filter((x) => groupOf(own, x) === g.label).length;
        groupAt.push({ r: this.row, total: g.total, rows: [] });
        cols.forEach(({ c, k, sub }, i) => {
          const t = g.total?.[k];
          this.cell(this.row, i + 1, i === 0 ? (count ? { v: `${g.label} (${count})`, t: `${g.label} (${count})` } : { v: null, t: "" }) : t && !sub && typeof t.v === "number" ? t : { v: null, t: "" }, i === 0 ? "text" : c.format, false, i === 0 ? groupAlt(g.label) : undefined);
          const x = this.ws.getCell(this.row, i + 1);
          x.font = { ...x.font, bold: true };
          x.fill = solid(this.L.band);
        });
        this.row++;
      }
      // a day table's row that is another row in another pick: its links are that row's own
      const moves = !!day && movesOf(day.alts.get(r)!);
      cols.forEach(({ c, k, sub }, i) => {
        // a colour that changes with the pick is a conditional format, the cell itself plain
        const looks = day?.paints.get(r)![k] ?? [], paint = looks.every((x) => x === looks[0]) ? looks[0] ?? "" : null;
        const cell = paint === null ? { ...r.cells[k], n: undefined, b: undefined, x: undefined } : r.cells[k], alt = altOf(r, k);
        if (sub) this.cell(this.row, i + 1, { v: cell.s ?? null, t: cell.s ?? "" }, "text", n % 2 === 1, day && alt ? Object.fromEntries(Object.entries(alt).map(([s, x]) => [s, x?.s ? { v: x.s, t: x.s } : null])) : undefined);
        else this.cell(this.row, i + 1, cell, cell.f ?? c.format, !v.band && n % 2 === 1, alt, !!day, moves);
        if (day && !sub) {
          const x = this.ws.getCell(this.row, i + 1), texts = Object.values(alt ?? {}).map((a) => a?.t ?? "");
          for (const t of texts) this.width(i + 1, t);
          if (c.numeric && isEmpty(cell.v)) x.alignment = { ...x.alignment, horizontal: "center", indent: 0 };
          if (!c.numeric && texts.some((t) => t.length > this.L.wrapAt)) { x.alignment = { ...x.alignment, wrapText: true }; this.wrapped.add(this.row); }
          if (paint === "group" || paint === "band") { x.fill = solid(paint === "group" ? this.L.band : tint(this.L.brand, 0.86)); if (paint === "group") x.font = { ...x.font, bold: true }; }
          if (paint === null) for (const look of new Set(looks)) if (look) {
            const key = `${look}|${looks.flatMap((y, q) => (y === look ? [q + 1] : [])).join(",")}`;
            paints.set(key, [...(paints.get(key) ?? []), `${columnLetter(i + 1)}${this.row}`]);
          }
        }
        // every other group's rows tinted (#1051), a tone's own fill kept
        if (v.band && (r.g ?? 0) % 2 === 1 && !(cell.n && TONE_FILL[cell.n])) this.ws.getCell(this.row, i + 1).fill = solid(tint(this.L.brand, 0.86));
        if (!sub && c.xl) this.styled(this.ws.getCell(this.row, i + 1), c.xl);
        // a condition over the cell's own value is Excel's own format (it follows the Day / Shift pick, #1225), not paint
        if (!sub && cell.x?.accent && !c.rules?.some((rule) => rule.kind === "when" && rule.accent === cell.x!.accent && liveWhen(rule) !== null)) {
          const x = this.ws.getCell(this.row, i + 1), hex = accentHex(this.L, cell.x.accent);
          x.fill = solid(tint(hex, 0.82));
          x.font = { ...x.font, bold: true, color: { argb: argb(hex) } };
        }
      });
      if (v.groups) {
        const row = this.ws.getRow(this.row);
        row.outlineLevel = 1;
        if (!v.groups[r.g ?? 0]?.open) row.hidden = true;
      }
      bodyAt.push(this.row);
      groupAt.at(-1)?.rows.push(this.row);
      const src = r.cells.map((c) => c.src).find((x) => !!x && "row" in x), row = src && "row" in src ? src.row : undefined;
      written.rows.push({ f: r.f, r: this.row, ...(row ? { row } : {}) });
      this.bodyRows.push({ r: this.row, compact: v.density === "compact" });
      this.row++;
    });
    if (v.groups) this.ws.properties.outlineProperties = { summaryBelow: false, summaryRight: false };
    this.rules(cols, bodyAt);
    if (day && bodyAt.length) this.dayPaint(paints, bodyAt[0], bodyAt.at(-1)!, cols.length);
    if (v.spark) this.trend(v, cols, head, bodyAt);
    // Excel's filter buttons only on the table that asks for them (its column filters; Beda 16-12: no filter arrows on
    // every head; a sheet holds one AutoFilter)
    if (v.rows.length > 1 && v.autoFilter) this.ws.autoFilter = { from: { row: head, column: 1 }, to: { row: this.row - 1, column: cols.length } };
    let totalAt: number | null = null;
    if (v.total) {
      totalAt = this.row;
      cols.forEach(({ c, k, sub }, i) => {
        this.cell(this.row, i + 1, sub ? { v: null, t: "" } : v.total![k], c.format, false, day?.totals && !sub && i > 0 ? Object.fromEntries(Object.entries(day.totals).map(([s, x]) => [s, x[k]])) : undefined);
        const x = this.ws.getCell(this.row, i + 1);
        x.font = { ...x.font, bold: true, ...(x.font?.color ? {} : { color: { argb: argb(this.L.brandDark) } }) };
        x.fill = solid(this.L.total);
        x.border = { ...this.frame, top: ruleOf(this.L.brand) };
      });
      this.row++;
    }
    this.formulas(v, cols, bodyAt, groupAt, day?.totals ? null : totalAt, !!day);
    this.row++;
  }

  /** The table's figures that derive from its own cells as Excel formulas (#883), so a figure changed in the file
   *  carries: a column's `calc` on each row over the row's cells, a group's subtotal and the Total row as SUBTOTAL over
   *  their rows (an AutoFilter leaves out the hidden rows, as the screen's total does; SUBTOTAL skips the groups'
   *  subtotals inside the range), the Total row's derived column as its calc over the Total row. Each keeps the app's
   *  figure as its cached result; a cell with a link keeps its link and shows the formula's figure. */
  formulas(v: TableView, cols: { c: ColumnView; k: number; sub: boolean }[], bodyAt: readonly number[], groupAt: readonly { r: number; total: Cell[] | null; rows: number[] }[], totalAt: number | null, day = false) {
    const at = new Map(cols.flatMap(({ c, sub }, i) => (sub ? [] : [[c.key, columnLetter(i + 1)] as const])));
    const calcOf = (c: ColumnView, r: number) => {
      const refs = c.calc?.of.map((f) => at.get(f));
      if (!c.calc || !refs?.length || refs.some((x) => !x)) return null;
      return rowCalc(c.calc, refs.map((L) => `${L}${r}`));
    };
    const put = (r: number, col: number, formula: string, cell: Cell, format: Format) => {
      const x = this.ws.getCell(r, col);
      x.value = { formula, result: typeof cell.v === "number" ? cell.v : "" } as ExcelJS.CellFormulaValue;
      const nf = fmtOf(this.L, format); if (nf) x.numFmt = nf;
    };
    const sum = (L: string, rows: readonly number[]) => `SUBTOTAL(9,${L}${rows[0]}:${L}${rows.at(-1)})`;
    v.rows.forEach((row, n) => cols.forEach(({ c, k, sub }, i) => {
      const cell = row.cells[k], r = bodyAt[n], own = sub ? null : calcOf(c, r);
      if (!own) return;
      // a day table's row may be empty in the pick shown: its derived figure too
      const f = day ? `IF(COUNT(${c.calc!.of.map((x) => `${at.get(x)}${r}`).join(",")})=0,"",${own})` : own;
      const loc = this.locs.get(`${r},${i + 1}`);
      if (loc) return put(r, i + 1, `HYPERLINK(${loc},${f})`, cell, cell.f ?? c.format);
      if (!cell.h) return put(r, i + 1, f, cell, cell.f ?? c.format);
      // a linked figure: the link stays, its shown figure becomes the formula (a drill's is written once the sheets are)
      const drill = this.book.drills.find((d) => d.ws === this.ws && d.r === r && d.col === i + 1);
      if (drill) drill.expr = f;
      else put(r, i + 1, `HYPERLINK(${literal(`${this.book.base}${cell.h}`)},${f})`, cell, cell.f ?? c.format);
    }));
    // a subtotal row (a group's, the Total): a derived column as its calc over that row when its operands are summed
    // there too, else the sum of its rows
    const summary = (r: number, total: readonly Cell[], rows: readonly number[]) => cols.forEach(({ c, k, sub }, i) => {
      const t = total[k];
      if (sub || i === 0 || typeof t?.v !== "number") return;
      const operands = c.calc?.of.every((f) => typeof total[v.columns.findIndex((x) => x.key === f)]?.v === "number");
      put(r, i + 1, (operands && calcOf(c, r)) || sum(columnLetter(i + 1), rows), t, c.format);
    });
    for (const g of groupAt) if (g.rows.length && g.total) summary(g.r, g.total, g.rows);
    if (totalAt !== null && bodyAt.length) summary(totalAt, v.total!, bodyAt);
  }

  /** A column's rules as Excel's own conditional formats over its body cells (#828): a data bar, a colour scale, an icon
   *  set; a condition's colour is written on its cells (it may read another field). */
  rules(cols: { c: ColumnView; sub: boolean }[], at: readonly number[]) {
    if (!at.length) return;
    // the body's runs of rows (a group's heading row breaks a run), as one reference
    const runs: [number, number][] = [];
    for (const r of at) { const last = runs.at(-1); if (last && last[1] === r - 1) last[1] = r; else runs.push([r, r]); }
    // a pivot's value columns read as one range (a heat map, #832): one format over all of them
    const shared = cols.map((x, i) => (!x.sub && x.c.shared && x.c.rules?.length ? i : -1)).filter((i) => i >= 0);
    const ranges: { ref: string; rules: CellRule[] }[] = [];
    if (shared.length) {
      const A = columnLetter(shared[0] + 1), Z = columnLetter(shared.at(-1)! + 1);
      ranges.push({ ref: runs.map(([a, b]) => `${A}${a}:${Z}${b}`).join(" "), rules: cols[shared[0]].c.rules! });
    }
    cols.forEach(({ c, sub }, i) => {
      if (sub || !c.rules?.length || c.shared) return;
      const L = columnLetter(i + 1);
      ranges.push({ ref: runs.map(([a, b]) => `${L}${a}:${L}${b}`).join(" "), rules: c.rules });
    });
    for (const { ref, rules } of ranges) {
      // one format of the range holding its rules in their order: a range given twice keeps only its last one
      const live: ExcelJS.ConditionalFormattingRule[] = [], add = (r: unknown) => live.push({ ...(r as ExcelJS.ConditionalFormattingRule), priority: live.length + 1 });
      for (const rule of rules) {
        if (rule.kind === "bar") add({ type: "dataBar", minLength: 0, maxLength: 100, gradient: false, border: false, cfvo: [{ type: "min" }, { type: "max" }], color: { argb: argb(tint(accentHex(this.L, rule.accent ?? "brand"), 0.45)) } });
        else if (rule.kind === "scale") add({ type: "colorScale", cfvo: [{ type: "min" }, { type: "max" }], color: [{ argb: argb(tint(accentHex(this.L, rule.low ?? "bad"), 0.7)) }, { argb: argb(tint(accentHex(this.L, rule.high ?? "ok"), 0.7)) }] });
        else if (rule.kind === "top") {
          const hex = accentHex(this.L, rule.accent);
          add({ type: "top10", rank: rule.n ?? 10, percent: !!rule.percent, bottom: !!rule.bottom, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: argb(tint(hex, 0.82)) } }, font: { bold: true, color: { argb: argb(hex) } } } });
        }
        else if (rule.kind === "when") {
          const test = liveWhen(rule);
          if (test === null) continue;
          const hex = accentHex(this.L, rule.accent), tl = ref.split(/[ :]/)[0];
          add({ type: "expression", formulae: [test(tl)], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: argb(tint(hex, 0.82)) } }, font: { bold: true, color: { argb: argb(hex) } } } });
        }
        else if (rule.kind === "icons") add({ type: "iconSet", iconSet: rule.set === "lights" ? "3TrafficLights1" : rule.set === "flags" ? "3Flags" : "3Arrows", reverse: !!rule.reverse, showValue: true, cfvo: [{ type: "percent", value: 0 }, { type: "percent", value: 33.34 }, { type: "percent", value: 66.67 }] });
      }
      if (live.length) this.ws.addConditionalFormatting({ ref, rules: live });
    }
  }

  /** A tree as Excel's outline (#828): a row per node, its title indented by its level, its badge coloured, its figures
   *  beside it; each level one outline level in, folded unless it shows at first. */
  tree(v: TreeView) {
    if (v.title) this.heading(v.title);
    if (!v.nodes.length) { this.ws.getCell(this.row, 1).value = v.empty; this.ws.getCell(this.row, 1).font = { italic: true, color: { argb: argb(MUTED) } }; this.row += 2; return; }
    const stats = [...new Set(walk(v.nodes).flatMap(({ n }) => n.stats.map((s) => s.label)))].slice(0, 6);
    this.head(this.row++, ["Item", "Status", ...stats, "Detail"]);
    for (const { n, depth, shown } of walk(v.nodes)) {
      const r = this.row;
      this.cell(r, 1, { v: n.t, t: n.t, ...(n.h ? { h: n.h } : {}) }, "text", false);
      const a = this.ws.getCell(r, 1);
      a.alignment = { ...a.alignment, indent: 1 + depth * 2 };
      if (depth === 0) a.font = { ...a.font, bold: true };
      this.cell(r, 2, { v: n.b ?? null, t: n.b ?? "", ...(n.n ? { n: n.n } : {}) }, "text", false);
      if (n.n && LEVEL_FILL[n.n]) this.ws.getCell(r, 2).fill = solid(LEVEL_FILL[n.n]!);
      stats.forEach((label, i) => {
        const s = n.stats.find((x) => x.label === label);
        // a node's figure: the sum of its rows on the Data sheet (#890), in its words' format
        if (s?.src && typeof s.v === "number") this.cell(r, 3 + i, { v: s.v, t: s.t, src: s.src }, /%$/.test(s.t) ? "pct" : "num", false);
        else this.cell(r, 3 + i, { v: s?.t ?? null, t: s?.t ?? "" }, "text", false);
        this.ws.getCell(r, 3 + i).alignment = { horizontal: "center", vertical: "middle" };
      });
      this.cell(r, 3 + stats.length, { v: n.sub ?? null, t: n.sub ?? "" }, "text", false);
      const row = this.ws.getRow(r);
      if (depth) { row.outlineLevel = Math.min(depth, 7); if (!shown) row.hidden = true; }
      if (depth === 0) for (let c = 1; c <= 3 + stats.length; c++) this.ws.getCell(r, c).fill = solid(this.L.band);
      this.bodyRows.push({ r, compact: true });
      this.row++;
    }
    this.ws.properties.outlineProperties = { summaryBelow: false, summaryRight: false };
    this.widths[1] = Math.max(this.widths[1] ?? 8, 36);
    this.row++;
  }

  /** Tiles as cards side by side: the label over the figure over its detail, each card boxed under a green rule. */
  /** (The screen's separate cards and joined strip are one row of boxed tiles here: the sheet's columns are its tables'.) */
  tiles(items: TileView[]) {
    const r = this.row;
    // a tile in the other picks (#1212): the same label's figure and detail line there
    const others = this.pick && this.alt ? Object.fromEntries(this.pick.keys.map((k) => { const x = this.alt![k]; return [k, x?.kind === "tiles" ? x.items : []]; })) : null;
    const detailOf = (t: TileView) => [sparkText(t.sp?.v), t.d && t.d.t !== "—" ? `${t.d.way > 0 ? "▲" : t.d.way < 0 ? "▼" : "■"} ${t.d.t} ${t.d.label}` : "", t.sub, t.alert].filter(Boolean).join(" · ");
    items.forEach((t, i) => {
      const alt = others ? Object.fromEntries(Object.entries(others).map(([k, xs]) => { const x = xs.find((y) => y.label === t.label); return [k, x ? { v: x.v, t: x.t } : null]; })) as Record<string, Cell | null> : undefined;
      const altDetail = others ? Object.fromEntries(Object.entries(others).map(([k, xs]) => { const x = xs.find((y) => y.label === t.label), d = x ? detailOf(x) : ""; return [k, { v: d || null, t: d }]; })) as Record<string, Cell | null> : undefined;
      const col = i + 1;
      const accent = t.accent ? accentHex(this.L, t.accent) : this.L.brand;
      const label = this.ws.getCell(r, col);
      label.value = t.label;
      label.font = { bold: true, size: this.L.size - 1, color: { argb: argb(MUTED) } };
      label.fill = solid(this.L.card);
      label.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      this.cell(r + 1, col, { v: t.v, t: t.t, ...(t.h ? { h: t.h } : {}), n: t.n, ...(t.src ? { src: t.src } : {}) }, t.format, false, alt);
      const v = this.ws.getCell(r + 1, col);
      // the figure big in its accent's colour (#1103: the reference file's cards), a tone's own ink kept
      v.font = { ...v.font, bold: true, size: this.L.tileSize, ...(t.n ? {} : { color: { argb: argb(t.accent ? accent : this.L.brandDark) } }) };
      v.alignment = { horizontal: "center", vertical: "middle" };
      const detail = detailOf(t);
      this.cell(r + 2, col, { v: detail || null, t: detail }, "text", false, altDetail);
      const s = this.ws.getCell(r + 2, col);
      s.font = { size: this.L.size - 1, color: { argb: argb(t.alert ? "9C2006" : MUTED) } };
      s.alignment = { horizontal: "center", vertical: "top", wrapText: true };
      // a card: its fill, its accent's rule over it, a white gap to the next card
      const gap: Partial<ExcelJS.Border> = { style: "medium", color: { argb: argb("FFFFFF") } };
      label.border = { left: gap, right: gap, top: { style: "thick", color: { argb: argb(accent) } } };
      v.border = { left: gap, right: gap };
      v.fill = solid(this.L.card);
      s.fill = solid(this.L.card);
      s.border = { left: gap, right: gap, bottom: { style: "thin", color: { argb: argb(this.L.rule) } } };
      this.widths[col] = Math.max(this.widths[col] ?? 8, 18);
    });
    this.ws.getRow(r).height = 28;
    this.ws.getRow(r + 1).height = Math.max(24, this.L.tileSize * 1.6);
    this.ws.getRow(r + 2).height = 30;
    this.row = r + 4;
  }

  /** A colour of the definition's Excel keys (#999): an accent of the look, or its own #RRGGBB. */
  hex(c: XlColor): string { return c.startsWith("#") ? c.slice(1).toUpperCase() : accentHex(this.L, c as Accent); }

  /** A column's own look on a cell (#999), over the table's. */
  styled(x: ExcelJS.Cell, st: XlStyle) {
    if (st.fill) x.fill = solid(this.hex(st.fill));
    if (st.color || st.bold !== undefined || st.italic || st.underline || st.size)
      x.font = { ...x.font, ...(st.color ? { color: { argb: argb(this.hex(st.color)) } } : {}), ...(st.bold !== undefined ? { bold: st.bold } : {}),
        ...(st.italic ? { italic: true } : {}), ...(st.underline ? { underline: true } : {}), ...(st.size ? { size: st.size } : {}) };
    if (st.align || st.wrap) x.alignment = { ...x.alignment, ...(st.align ? { horizontal: st.align } : {}), ...(st.wrap ? { wrapText: true } : {}) };
    if (st.border) {
      const side: Partial<ExcelJS.Border> = st.border === "none" ? {} : { style: st.border, color: { argb: argb(st.borderColor ? this.hex(st.borderColor) : INK) } };
      x.border = { top: side, bottom: side, left: side, right: side };
    }
  }

  /** A pivot's Trend column (#999): Excel's own sparkline over each body row's value cells. */
  trend(v: TableView, cols: { c: ColumnView; k: number; sub: boolean }[], head: number, at: readonly number[]) {
    const sp = v.spark!, on = cols.map((x, i) => (!x.sub && x.k >= sp.from && x.k <= sp.to ? i + 1 : 0)).filter(Boolean);
    if (on.length < 2 || !at.length) return;
    const col = cols.length + 1, A = columnLetter(on[0]), Z = columnLetter(on.at(-1)!), T = columnLetter(col);
    this.head(head, [...cols.map(({ c, sub }) => (sub ? `${c.label} · detail` : c.label)), sp.label ?? "Trend"]);
    for (const r of at) { const x = this.ws.getCell(r, col); x.border = this.frame; }
    this.widths[col] = Math.max(this.widths[col] ?? 8, 16);
    this.sparks.push({ kind: sp.kind ?? "line", color: sp.color ? this.hex(sp.color) : this.L.brand, markers: sp.markers ?? sp.kind !== "column",
      lines: at.map((r) => ({ range: `${A}${r}:${Z}${r}`, cell: `${T}${r}` })) });
  }

  /** Shapes and text boxes over the cells (#999): the block takes its rows on the sheet; a shape's `go` opens its page. */
  drawing(v: DrawingView) {
    if (v.title) this.heading(v.title);
    const top = this.row - 1; // 0-based row of the block's first row
    for (const s of v.items) {
      const to = s.go ? this.book.sheets.get(s.go) : undefined, go = to && !this.book.hidden.has(to) ? to : undefined;
      const none = (c: XlColor | "none" | undefined, d: string | null) => (c === "none" ? null : c ? this.hex(c) : d);
      this.shapes.push({
        shape: s.shape, at: { col: s.at.col, row: top + s.at.row, cols: s.at.cols, rows: s.at.rows },
        fill: s.shape === "textBox" ? none(s.fill, null) : none(s.fill, this.L.brand), line: s.shape === "line" ? none(s.line, INK) : none(s.line, null),
        ...(s.lineWidth ? { lineWidth: s.lineWidth } : {}), ...(s.shadow ? { shadow: true } : {}), ...(s.rotate ? { rotate: s.rotate } : {}),
        ...(s.text ? { text: s.text } : {}), ...(s.size ? { size: s.size } : {}), ...(s.bold ? { bold: true } : {}), ...(s.italic ? { italic: true } : {}),
        color: s.color ? this.hex(s.color) : s.shape === "textBox" ? INK : "FFFFFF", font: this.L.font,
        ...(s.align ? { align: s.align } : {}), ...(s.valign ? { valign: s.valign } : {}),
        ...(go ? { link: `${quoted(go)}!A1` } : {}),
      });
    }
    this.row += v.rows + 1;
  }

  chart(v: ChartView) {
    for (const ch of v.charts) {
      const title = ch.title || v.title || "Chart";
      this.heading(title);
      // a split by series is written wide (a column per series), as Excel's chart reads it
      const input = JSON.parse(ch.input) as { targets?: { value: number; label: string }[]; stacked?: unknown; horizontal?: boolean; labels?: boolean };
      let head = ch.head, data = ch.data, srcs = ch.srcs, rest = 0;
      if (ch.split) {
        const xs: string[] = [], ss: string[] = [], at = new Map<string, number | null>(), from = new Map<string, Src | null>();
        ch.data.forEach(([x, s, y], i) => { const a = String(x), b = String(s); if (!xs.includes(a)) xs.push(a); if (!ss.includes(b)) ss.push(b); at.set(`${a}\u0000${b}`, typeof y === "number" ? y : null); from.set(`${a}\u0000${b}`, ch.srcs?.[i]?.[2] ?? null); });
        // the things the screen sums as Other keep their columns, last, and the chart draws their sum
        const kept = input.stacked || v.form === "area" ? restOf(inSlotOrder(ss), (s) => xs.reduce((n, x) => n + (at.get(`${x}\u0000${s}`) ?? 0), 0)) : { own: inSlotOrder(ss), rest: [] };
        rest = kept.rest.length;
        ss.splice(0, ss.length, ...kept.own, ...kept.rest);
        head = [ch.head[0], ...ss];
        data = xs.map((x) => [x, ...ss.map((s) => at.get(`${x}\u0000${s}`) ?? null)]);
        srcs = ch.srcs ? xs.map((x) => [null, ...ss.map((s) => from.get(`${x}\u0000${s}`) ?? null)]) : undefined;
      }
      // a target line: its column beside the figures (a dashed line in Excel's chart)
      const targets = (input.targets ?? []).slice(0, 2);
      // a waterfall's steps as Excel draws them: an unseen base under each step's rise or fall (#828)
      const fall = v.form === "waterfall" ? waterfallOf(data.map((d) => (typeof d[1] === "number" ? d[1] : 0))) : null;
      const extra = fall ? ["Base", "Rise", "Fall"] : [...(rest ? [OTHER_NAME] : []), ...targets.map((t) => t.label)];
      const labels = [...head, ...extra];
      this.head(this.row, labels);
      const nameRow = this.row, from = ++this.row;
      data.forEach((d, n) => {
        [...d, ...(fall ? fall[n] : [...(rest ? [null] : []), ...targets.map((t) => t.value)])].forEach((x, i) => {
          const src = srcs?.[n]?.[i] ?? undefined;
          this.cell(this.row, i + 1, { v: x, t: x === null ? "" : String(x), ...(src ? { src } : {}) }, typeof x === "number" || src ? ch.format : "text", n % 2 === 1);
        });
        if (rest) {
          const cells = `${columnLetter(head.length - rest + 1)}${this.row}:${columnLetter(head.length)}${this.row}`, of = d.slice(head.length - rest).filter((x): x is number => typeof x === "number");
          this.ws.getCell(this.row, head.length + 1).value = { formula: `IF(COUNT(${cells})=0,"",SUM(${cells}))`, result: of.length ? of.reduce((a, b) => a + b, 0) : "" } as ExcelJS.CellFormulaValue;
        }
        // a waterfall's base, rise and fall over its step's figure and the steps before it (#890)
        if (fall) {
          const B = `B${this.row}`, before = n ? `SUM(B${from}:B${this.row - 1})` : "0", [b0, r0, f0] = fall[n];
          const at = head.length;
          this.ws.getCell(this.row, at + 1).value = { formula: `MIN(${before},${before}+N(${B}))`, result: b0 } as ExcelJS.CellFormulaValue;
          this.ws.getCell(this.row, at + 2).value = { formula: `IF(N(${B})>0,${B},"")`, result: r0 ?? "" } as ExcelJS.CellFormulaValue;
          this.ws.getCell(this.row, at + 3).value = { formula: `IF(N(${B})<0,-${B},"")`, result: f0 ?? "" } as ExcelJS.CellFormulaValue;
        }
        this.row++;
      });
      const native = v.native && !(ch.split && (v.form === "scatter" || v.form === "waterfall" || v.form === "funnel"));
      if (!native || !data.length) { this.row++; continue; }
      const colorAt = (i: number) => { const own = v.colors?.[i]; return own ? accentHex(this.L, own, ch.line) : i === NO_SLOT ? REST : this.L.series[i % this.L.series.length]; };
      const series: NativeSeries[] = [];
      let form: NativeChart["form"] = v.form === "pie" ? "doughnut" : v.form === "scatter" || v.form === "radar" ? v.form : v.form === "line" || v.form === "area" ? v.form : "bar";
      if (fall) {
        const at = head.length;
        series.push({ col: columnLetter(at + 1), nameRow, kind: "bar", color: "FFFFFF", hidden: true });
        series.push({ col: columnLetter(at + 2), nameRow, kind: "bar", color: accentHex(this.L, "ok") });
        series.push({ col: columnLetter(at + 3), nameRow, kind: "bar", color: accentHex(this.L, "bad") });
      } else if (form === "scatter") {
        series.push({ col: "C", xCol: "B", nameRow, kind: "line", color: colorAt(0) });
      } else {
        const drawn = rest ? [...head.slice(1, head.length - rest), OTHER_NAME] : head.slice(1), slots = seriesSlots(drawn); // the colours the screen gives them
        for (let i = 1; i <= drawn.length; i++) {
          const kind = v.form === "line" || v.form === "radar" ? "line" : v.form === "area" ? "area" : v.form === "combo" && series.length > 0 ? "line" : "bar";
          series.push({ col: columnLetter(rest && i === drawn.length ? head.length + 1 : i + 1), nameRow, kind, color: colorAt(slots[i - 1]) });
        }
        if (form !== "doughnut") targets.forEach((_, i) => series.push({ col: columnLetter(head.length + (rest ? 1 : 0) + i + 1), nameRow, kind: "line", color: INK, dashed: true }));
        if (form === "bar" && series.some((x) => x.kind === "line")) form = "combo";
      }
      const rows = v.xl?.rows ?? Math.max(14, Math.min(22, data.length + 6));
      this.charts.push({
        form, title, catCol: "A", from, to: this.row - 1, series, numFmt: NUM_FMT[ch.format] ?? "#,##0.##",
        stacked: fall ? true : input.stacked === "percent" ? "percent" : !!input.stacked,
        horizontal: v.form === "funnel" || !!input.horizontal, labels: input.labels !== false,
        ...(v.form === "funnel" ? { gap: 30 } : {}),
        ...(form === "doughnut" ? { colors: data.map((_, i) => colorAt(i)) } : {}),
        at: { col: labels.length + 1, row: nameRow - 1, cols: v.xl?.cols ?? 8, rows },
      });
      this.row = Math.max(this.row, nameRow - 1 + rows) + 1;
    }
  }

  /** A search (#900): its input and its places, filled once every sheet is written (Book.search). */
  search(title?: string) {
    if (title) this.heading(title);
    this.book.searches.push({ ws: this.ws, r: this.row });
    this.widths[1] = Math.max(this.widths[1] ?? 8, 18);
    this.row += 5 + SEARCH_HITS;
  }

  block(v: BlockView) {
    switch (v.kind) {
      case "search": return this.search(v.title);
      case "table": return this.table(v);
      case "tree": return this.tree(v);
      case "chart": return this.chart(v);
      case "drawing": return this.drawing(v);
      case "tiles": return this.tiles(v.items);
      case "cards": {
        if (this.pick?.days && this.alt) {
          // the day's own cards from the top, as a day table (#1241)
          const alt = this.alt, all = [v, ...Object.values(alt).flatMap((x) => (x?.kind === "cards" ? [x] : []))], proto = all.find((x) => x.cards.length)?.cards[0];
          const tableOf = (x: BlockView | undefined): TableView | undefined => (x?.kind !== "cards" ? undefined : { kind: "table", id: "cards", total: null, filters: [], search: null, pageSize: 0, empty: "none",
            columns: [{ key: "title", label: "", format: "text", numeric: false, xl: { bold: true } }, ...(proto?.stats ?? []).map((s) => ({ key: `s ${s.label}`, label: s.label, format: s.format, numeric: true })),
              ...(proto?.meters ?? []).map((m) => ({ key: `m ${m.label}`, label: m.label, format: "pct" as const, numeric: true })), { key: "notes", label: "Notes", format: "text", numeric: false }],
            rows: x.cards.map((c) => { const notes = [c.sub, c.badge?.t, ...c.notes, ...c.links.map((l) => l.t)].filter(Boolean).join(" · ");
              return { f: {}, s: "", cells: [{ v: c.title, t: c.title, ...(c.h ? { h: c.h } : {}) }, ...(proto?.stats ?? []).map((p): Cell => { const s = c.stats.find((y) => y.label === p.label); return s ? { v: s.v, t: s.t, n: s.n, ...(s.h ? { h: s.h } : {}), ...(s.src ? { src: s.src } : {}) } : { v: null, t: "" }; }),
                ...(proto?.meters ?? []).map((p): Cell => { const m = c.meters.find((y) => y.label === p.label); return m ? { v: m.v, t: m.t, ...(m.h ? { h: m.h } : {}), ...(m.src ? { src: m.src } : {}) } : { v: null, t: "" }; }), { v: notes || null, t: notes }] }; }) });
          this.alt = Object.fromEntries(Object.entries(alt).map(([k, x]) => [k, tableOf(x)]));
          this.table(tableOf(v)!);
          this.alt = alt;
          return;
        }
        const stats = v.cards[0]?.stats.map((s) => s.label) ?? [], meters = v.cards[0]?.meters.map((m) => m.label) ?? [];
        this.head(this.row, ["", ...stats, ...meters, "Notes"]); this.row++;
        // a card in the other picks (#1212): the same title's figures there
        const others = this.pick && this.alt ? Object.fromEntries(this.pick.keys.map((k) => { const x = this.alt![k]; return [k, x?.kind === "cards" ? x.cards : []]; })) : null;
        const altOf = (title: string, i: number) => (others ? Object.fromEntries(Object.entries(others).map(([k, cs]) => { const s = cs.find((y) => y.title === title)?.stats[i]; return [k, s ? { v: s.v, t: s.t } : null]; })) as Record<string, Cell | null> : undefined);
        v.cards.forEach((c, n) => {
          this.cell(this.row, 1, { v: c.title, t: c.title, ...(c.h ? { h: c.h } : {}) }, "text", n % 2 === 1);
          const t = this.ws.getCell(this.row, 1);
          t.font = { ...t.font, bold: true, ...(c.line && isProductLine(c.line) ? { color: { argb: argb(this.L.lines[c.line]) } } : {}) };
          c.stats.forEach((s, i) => this.cell(this.row, 2 + i, { v: s.v, t: s.t, ...(s.h ? { h: s.h } : {}), n: s.n, ...(s.src ? { src: s.src } : {}) }, s.format, n % 2 === 1, altOf(c.title, i)));
          c.meters.forEach((m, i) => this.cell(this.row, 2 + stats.length + i, { v: m.v, t: m.t, ...(m.h ? { h: m.h } : {}), ...(m.src ? { src: m.src } : {}) }, "pct", n % 2 === 1));
          const notes = [c.sub, c.badge?.t, ...c.notes, ...c.links.map((l) => l.t)].filter(Boolean).join(" · ");
          this.cell(this.row, 2 + stats.length + meters.length, { v: notes || null, t: notes }, "text", n % 2 === 1);
          this.row++;
        });
        this.row++;
        return;
      }
      case "meters":
        this.head(this.row, ["", "Share", "Figures", "Detail"]); this.row++;
        v.items.forEach((m, n) => {
          this.cell(this.row, 1, { v: m.label, t: m.label, ...(m.h ? { h: m.h } : {}) }, "text", n % 2 === 1);
          this.cell(this.row, 2, { v: m.v, t: m.t, n: m.n, ...(m.src ? { src: m.src } : {}) }, "pct", n % 2 === 1);
          this.cell(this.row, 3, { v: m.text ?? null, t: m.text ?? "" }, "text", n % 2 === 1);
          this.cell(this.row, 4, { v: m.sub ?? null, t: m.sub ?? "" }, "text", n % 2 === 1);
          this.row++;
        });
        this.row++;
        return;
      case "notes": {
        // the day's checks: a small table, the level in its colour, the area, the finding across the sheet (wrapped)
        if (!v.items.length) {
          if (v.empty) { const x = this.ws.getCell(this.row++, 1); x.value = `✓ ${v.empty}`; x.font = { bold: true, size: 10, color: { argb: argb(TONE_INK.ok!) } }; this.row++; }
          return;
        }
        const badge = v.items.some((n) => n.b), lead = v.items.some((n) => n.lead), at = 1 + (badge ? 1 : 0) + (lead ? 1 : 0);
        this.head(this.row, [...(badge ? ["Level"] : []), ...(lead ? ["About"] : []), "Finding"]);
        this.ws.getRow(this.row).height = 22;
        this.spreads.push({ r: this.row++, col: at, text: "" });
        v.items.forEach((n, k) => {
          const r = this.row++;
          if (badge) {
            this.cell(r, 1, { v: n.b ?? null, t: n.b ?? "", n: n.n }, "text");
            const fill = LEVEL_FILL[n.n]; if (fill) this.ws.getCell(r, 1).fill = solid(fill);
          }
          if (lead) { this.cell(r, badge ? 2 : 1, { v: n.lead ?? null, t: n.lead ?? "" }, "text", k % 2 === 1); const x = this.ws.getCell(r, badge ? 2 : 1); x.font = { ...x.font, bold: true }; }
          // a note in the other picks (#1212): the note at its place there
          const alt = this.pick && this.alt ? Object.fromEntries(this.pick.keys.map((p) => { const x = this.alt![p], m = x?.kind === "notes" ? x.items[k] : undefined; return [p, m ? { v: m.t, t: m.t } : null]; })) as Record<string, Cell | null> : undefined;
          this.cell(r, at, { v: n.t, t: n.t, ...(n.h ? { h: n.h } : {}) }, "text", k % 2 === 1, alt);
          const x = this.ws.getCell(r, at);
          x.font = { size: 10, color: { argb: argb(INK) } };
          x.alignment = { horizontal: "left", vertical: "middle", wrapText: true, indent: 1 };
          this.widths[at] = Math.max(this.widths[at] ?? 8, 12); // its width comes from the columns it spreads over
          this.spreads.push({ r, col: at, text: n.t });
        });
        this.row++;
        return;
      }
      case "text": {
        const x = this.ws.getCell(this.row, 1); x.value = v.t; x.font = { italic: true, size: 9, color: { argb: argb(MUTED) } }; x.alignment = { wrapText: false }; this.row += 2;
        return;
      }
    }
  }

  /** The title band and the sections' rules across the sheet's width, the columns' widths, the print set-up. */
  finish(title: string, o: { print?: PrintSpec; back?: string } = {}) {
    const last = Math.max(6, this.widths.length - 1);
    for (const b of this.bands)
      for (let c = 1; c <= last; c++) {
        const x = this.ws.getCell(b.r, c);
        // the old report file's look (#900): the title and each section's heading a dark band, an accent its left edge
        // and its bright underline (#1103)
        if (b.kind === "section" && this.L.bands) {
          x.fill = solid(this.L.brandDark);
          x.border = { bottom: { style: "thick", color: { argb: argb(this.L.accent) } }, ...(c === 1 && b.accent ? { left: { style: "thick", color: { argb: argb(b.accent) } } } : {}) };
        }
        else if (b.kind === "section") x.border = { bottom: ruleOf(b.accent ?? this.L.brand) };
        else x.fill = solid(b.kind === "title" ? (this.L.bands ? this.L.brandDark : this.L.brand) : this.L.band);
      }
    // a centred title spans the sheet's width (#1103)
    const titleRow = this.bands.find((b) => b.kind === "title")?.r;
    if (titleRow && this.L.titleAlign === "center" && last > 1) this.ws.mergeCells(titleRow, 1, titleRow, last);
    this.widths.forEach((wd, i) => { if (i > 0) this.ws.getColumn(i).width = this.fixed[i] ?? Math.max(wd, i === 1 ? 16 : 9); });
    this.fixed.forEach((wd, i) => { if (i > 0 && wd) this.ws.getColumn(i).width = wd; });
    for (const sp of this.spreads) {
      const to = Math.max(last, sp.col), room = Array.from({ length: to - sp.col + 1 }, (_, k) => this.ws.getColumn(sp.col + k).width ?? 9).reduce((a, b) => a + b, 0);
      if (to > sp.col) this.ws.mergeCells(sp.r, sp.col, sp.r, to);
      if (sp.text) this.ws.getRow(sp.r).height = Math.max(this.L.rowHeight, Math.ceil(sp.text.length / Math.max(20, room * 1.05)) * (this.L.size + 3) + 5);
    }
    for (const b of this.bodyRows) if (!this.wrapped.has(b.r)) this.ws.getRow(b.r).height = b.compact ? Math.max(12, this.L.rowHeight - 3) : this.L.rowHeight;
    // one font on every cell
    this.ws.eachRow((row) => row.eachCell((c) => { if (!c.font?.name) c.font = { ...c.font, name: this.L.font }; }));
    // the folded columns (#1438), none that another table of the sheet shows: the + stands over the column before them
    const folds = [...this.folds].filter((i) => i > this.shown);
    if (folds.length) {
      this.ws.properties.outlineLevelCol = 1;
      this.ws.properties.outlineProperties = { summaryBelow: this.ws.properties.outlineProperties?.summaryBelow ?? true, summaryRight: false };
      for (const i of folds) { const c = this.ws.getColumn(i); c.outlineLevel = 1; c.hidden = true; }
    }
    // the way back to the index (#948), at the right end of the band under the title
    if (o.back) {
      const x = this.ws.getCell(2, last);
      x.value = { formula: `HYPERLINK(${literal(`#${quoted(o.back)}!A1`)},${literal(`◂ ${o.back}`)})`, result: `◂ ${o.back}` } as ExcelJS.CellFormulaValue;
      x.font = { bold: true, underline: true, size: this.L.size - 1, color: { argb: argb(this.L.brandDark) } };
      x.alignment = { horizontal: "right", vertical: "middle" };
    }
    const pr = o.print ?? {};
    this.ws.pageSetup.orientation = pr.orientation ?? "landscape";
    this.ws.pageSetup.paperSize = PAPER_SIZE[pr.paper ?? "A4"] as unknown as ExcelJS.PaperSize;
    const wide = pr.fitWide ?? 1, tall = pr.fitTall ?? 0;
    this.ws.pageSetup.fitToPage = wide > 0 || tall > 0;
    this.ws.pageSetup.fitToWidth = wide;
    this.ws.pageSetup.fitToHeight = tall;
    this.ws.pageSetup.printArea = `A1:${columnLetter(last)}${Math.max(1, this.ws.rowCount)}`;
    if (pr.header) this.ws.headerFooter.oddHeader = headerFooterOf(pr.header, title);
    this.ws.headerFooter.oddFooter = headerFooterOf(pr.footer ?? "ATC Production Control | {title} | Page {page} of {pages}", title);
    this.ws.pageSetup.printTitlesRow = o.back ? "1:2" : "1:1";
  }
}

/** The report's file: a sheet per page, the charts Excel's own, the drills inside the file. `base` = the app's address,
 *  for the figures' links to its screens; `slug` = the report's word, which names its own pages in a link. */
/** A waterfall's steps as stacked bars: each step's unseen base (the lower of the running total before and after it), its
 *  rise and its fall. */
export function waterfallOf(changes: readonly number[]): [number, number | null, number | null][] {
  let run = 0;
  return changes.map((d) => {
    const before = run; run += d;
    return [Math.min(before, run), d > 0 ? d : null, d < 0 ? -d : null];
  });
}

/** The file's search (#900, the old report file's Search tab): a word typed in its yellow cell lists, page by page, the
 *  rows that hold it, each a link to that row. A hidden sheet keeps, per page, the running count of the rows so far that
 *  hold the word (SEARCH over the row's cells); the n-th hit of a page is the row where that count reaches n. Formulas
 *  only, so Excel works it out as the word is typed. */
function writeSearch(wb: ExcelJS.Workbook, book: Book, pages: ExcelJS.Worksheet[], L: ExcelLook) {
  const helper = wb.addWorksheet(SEARCH_SHEET, { state: "hidden" });
  // each search its own run of the hidden sheet's columns
  for (const [si, { ws, r }] of book.searches.entries()) {
    const off = si * pages.length;
    const input = `${quoted(ws.name)}!$B$${r}`;
    const targets = pages.filter((p) => p !== ws);
    if (!targets.length) continue; // a one-page report has nothing to search
    const label = ws.getCell(r, 1);
    label.value = "Search  ▸";
    label.font = { bold: true, name: L.font, size: L.size + 1, color: { argb: argb(L.brandDark) } };
    const box = ws.getCell(r, 2);
    box.fill = solid("FFF2CC");
    box.border = boxOf(ruleOf(L.brand));
    box.font = { bold: true, name: L.font, size: L.size + 2 };
    if (targets.length > 2) ws.mergeCells(r, 2, r, Math.min(4, targets.length));
    const note = ws.getCell(r + 1, 1);
    note.value = "Type an MO, SOI, FG, BoM, part, machine or MTR number in the yellow box: each page below lists the rows that hold it; tap one to open it.";
    note.font = { italic: true, name: L.font, size: L.size - 1, color: { argb: argb(MUTED) } };
    const head = r + 3, count = r + 4, first = r + 5;
    targets.forEach((p, i) => {
      const col = i + 1, H = columnLetter(off + col), last = Math.max(1, p.rowCount), wide = columnLetter(Math.max(1, p.columnCount));
      const page = quoted(p.name);
      // the hidden sheet: row k+1 = the rows up to the page's row k that hold the word
      helper.getCell(1, off + col).value = 0;
      for (let k = 1; k <= last; k++)
        helper.getCell(k + 1, off + col).value = { formula: `IF(${input}="",0,${H}${k}+(SUMPRODUCT(--ISNUMBER(SEARCH(${input},${page}!A${k}:${wide}${k})))>0))`, result: 0 } as ExcelJS.CellFormulaValue;
      const hits = `${quoted(SEARCH_SHEET)}!$${H}$${last + 1}`, list = `${quoted(SEARCH_SHEET)}!$${H}$1:$${H}$${last + 1}`;
      const h = ws.getCell(head, col);
      h.value = { formula: `HYPERLINK(${literal(`#${page}!A1`)},${literal(`${p.name}  ▸`)})`, result: `${p.name}  ▸` } as ExcelJS.CellFormulaValue;
      h.font = { bold: true, name: L.font, size: L.size, color: { argb: argb(L.headInk) } };
      h.fill = solid(L.brand);
      h.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      h.border = frameOf(L);
      const c = ws.getCell(count, col);
      c.value = { formula: `IF(${input}="","",${hits}&" rows")`, result: "" } as ExcelJS.CellFormulaValue;
      c.font = { bold: true, name: L.font, size: L.size - 1, color: { argb: argb(L.brandDark) } };
      c.alignment = { horizontal: "center" };
      c.fill = solid(L.band);
      for (let n = 1; n <= SEARCH_HITS; n++) {
        const at = `(MATCH(${n},${list},0)-1)`;
        const words = `LEFT(TRIM(INDEX(${page}!$A$1:$A$${last},${at})&"  "&INDEX(${page}!$B$1:$B$${last},${at})&"  "&INDEX(${page}!$C$1:$C$${last},${at})),60)`;
        const x = ws.getCell(first + n - 1, col);
        x.value = { formula: `IF(OR(${input}="",${n}>${hits}),"",HYPERLINK("#${page.replace(/"/g, '""')}!A"&${at}&":${wide}"&${at},"row "&${at}&"   "&${words}))`, result: "" } as ExcelJS.CellFormulaValue;
        x.font = { name: L.font, size: L.size - 1, color: { argb: argb(L.brandDark) } };
        x.border = frameOf(L);
        if (n % 2 === 0 && L.zebra !== "FFFFFF") x.fill = solid(L.zebra);
      }
      ws.getColumn(col).width = Math.max(ws.getColumn(col).width ?? 9, 24);
    });
    ws.getRow(head).height = L.headHeight;
    const total = ws.getCell(r, Math.max(2, Math.min(4, targets.length)) + 1);
    total.value = { formula: `IF(${input}="","",SUM(${targets.map((p, i) => `${quoted(SEARCH_SHEET)}!$${columnLetter(off + i + 1)}$${Math.max(1, p.rowCount) + 1}`).join(",")})&" rows found")`, result: "" } as ExcelJS.CellFormulaValue;
    total.font = { bold: true, name: L.font, size: L.size, color: { argb: argb(L.brandDark) } };
  }
}

/** What a report's file is written from: plain values, so it can be written on another thread (bookThread.ts). */
export interface ReportBook { title: string; slug: string; scope: string; filters: string; pages: readonly BookPage[]; base: string; madeAt: Date; by: string | null; look?: ReportLook;
  nav?: ExcelNav; period?: { from: string; to: string }; slicers?: readonly Slicer[] }

export async function reportWorkbookOf(a: ReportBook): Promise<Uint8Array> {
  const look = excelLookOf(a.look), nav = a.nav ?? {};
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATC Production Control";
  wb.created = a.madeAt;
  if (a.by) wb.lastModifiedBy = a.by;
  wb.calcProperties.fullCalcOnLoad = true; // the formulas (#883) read afresh when Excel opens the file
  const rowsOf = new Map(a.pages.flatMap((p) => p.sections.flatMap((s) => [...(s.data ?? new Map<Query, Row[]>())])));
  const book = new Book(a.base, a.slug, look, rowsOf, a.slicers ?? []);
  book.pages = a.pages;
  const used = new Set<string>([DATA_SHEET.toLowerCase(), SEARCH_SHEET.toLowerCase(), LISTS_SHEET.toLowerCase(), PICKS_SHEET.toLowerCase(), FIGURE_SHEET.toLowerCase()]), charts = new Map<string, SheetDrawing>();
  // the sheets (#948): in the order the pages ask, a page written on another's sheet joining it
  // (a sheet's order first, then the page's place: one named 1 comes before the first page that names none)
  const order = [...a.pages].map((p, i) => ({ p, k: p.sheet?.order ?? i + 1, own: p.sheet?.order === undefined ? 1 : 0, i }))
    .sort((x, y) => x.k - y.k || x.own - y.own || x.i - y.i).map((x) => x.p);
  const hostOf = (p: BookPage) => { const to = p.sheet?.into; return to && to !== p.id && order.some((x) => x.id === to && !x.sheet?.into) ? to : p.id; };
  // the hidden sheets last, so the file opens on one that shows (a variant of hidden ones alone shows them)
  const own = order.filter((p) => hostOf(p) === p.id), shows = own.filter((p) => !p.sheet?.hidden);
  const hosts = shows.length ? [...shows, ...own.filter((p) => p.sheet?.hidden)] : own;
  const period = nav.period && a.period ? a.period : null;
  const indexName = nav.index || period ? sheetName(nav.index ?? "Index", used) : null;
  const index = indexName ? wb.addWorksheet(indexName, { views: [{ showGridLines: false }], properties: { tabColor: { argb: argb(look.brandDark) } } }) : null;
  if (index && period) book.data.period = { from: `${quoted(indexName!)}!$B$4`, to: `${quoted(indexName!)}!$B$5` };
  const names = hosts.map((p) => sheetName(p.sheet?.name ?? p.title, used));
  hosts.forEach((p, i) => book.sheets.set(p.id, names[i]));
  if (shows.length) hosts.slice(shows.length).forEach((p) => book.hidden.add(book.sheets.get(p.id)!));
  for (const p of order) if (hostOf(p) !== p.id) book.sheets.set(p.id, book.sheets.get(hostOf(p))!);
  const many = a.pages.length > 1;
  hosts.forEach((host, i) => {
    const guests = order.filter((p) => p !== host && hostOf(p) === host.id);
    const picks = [host, ...guests].find((p) => p.picks)?.picks;
    const sheet = host.sheet ?? {}, back = indexName !== null && nav.back !== false, top = back ? 2 : 1, rows = sheet.freeze?.rows ?? (picks ? top + 1 : top), cols = sheet.freeze?.cols ?? 0;
    const ws = wb.addWorksheet(names[i], {
      ...(book.hidden.has(names[i]) ? { state: "hidden" as const } : {}),
      views: [rows || cols ? { state: "frozen", ySplit: rows, xSplit: cols, showGridLines: false } : { showGridLines: false }],
      properties: { tabColor: { argb: argb(sheet.color ?? (i === 0 ? look.brand : "9CA3AF")) } },
      pageSetup: { margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 } },
    });
    const w = new SheetWriter(ws, book, host.id);
    // what narrows the file stands in its title (a line, a plan month, a shift the sheet has no cell for)
    const narrow = a.filters.split(" · ").filter((f) => f && !WHOLE.has(f) && !(picks?.shifts && f.endsWith(" shift"))).join(" · ");
    const head = `${a.title}${many ? ` · ${sheet.name ?? host.title}` : ""} — `, tail = narrow ? ` · ${narrow}` : "", title = `${head}${a.scope}${tail}`;
    w.title(title, back);
    if (picks) w.pickCells(picks, picks.days ? dayList(wb, picks.days) : null);
    // the title says the day the sheet shows (#1241)
    if (picks?.days) w.ws.getCell(1, 1).value = { formula: `${literal(head)}&IF($B$${top + 1}=${literal(ALL_DAYS)},${literal(picks.own.day ? ALL_DAYS : a.scope)},$B$${top + 1})${tail ? `&${literal(tail)}` : ""}`,
      result: `${head}${picks.own.day ? dayWord(picks.own.day) : a.scope}${tail}` } as ExcelJS.CellFormulaValue;
    if (!picks) w.row++;
    for (const p of [host, ...guests]) {
      w.page = p.id;
      if (p !== host) w.section(p.title);
      for (const [si, s] of p.sections.entries()) {
        if (s.title) w.section(s.title, s.note, s.accent ? accentHex(look, s.accent) : undefined);
        if (s.failed.length) { const x = ws.getCell(w.row++, 1); x.value = `Could not be read: ${s.failed.join(", ")}`; x.font = { bold: true, color: { argb: argb("9C2006") } }; }
        // a section's tabs one after another, each under its name (#828)
        let tab: string | undefined;
        const own = p.picks ? everyTable(s.views, Object.values(p.picks.views).map((x) => x[si]?.views ?? [])) : s.views;
        own.forEach((v) => {
          const vi = s.views.indexOf(v);
          if (v.tab && v.tab !== tab) w.heading(v.tab);
          tab = v.tab;
          w.alt = p.picks ? Object.fromEntries(Object.entries(p.picks.views).map(([k, x]) => [k, sameView(v, x[si]?.views ?? [], vi)])) : null;
          w.block(v);
        });
        w.alt = null;
      }
    }
    const print = { ...nav.print, ...sheet.print };
    w.finish(`${head}${a.scope}`, { ...(Object.keys(print).length ? { print } : {}), ...(indexName && nav.back !== false ? { back: indexName } : {}) });
    charts.set(names[i], { charts: w.charts, shapes: w.shapes, sparks: w.sparks });
  });
  if (index) writeIndex(index, { title: a.title, scope: a.scope, note: a.filters, period,
    sheets: hosts.flatMap((h, i) => (book.hidden.has(names[i]) ? [] : [{ name: names[i], holds: [h, ...order.filter((p) => p !== h && hostOf(p) === h.id)] }])) }, look);
  book.resolve(wb);
  const pageSheets = names.map((n) => wb.getWorksheet(n)!), inView = pageSheets.filter((w) => !book.hidden.has(w.name));
  // the figures' rows feed the presses alone: their sheet stands last (Beda 29-12, #1440), shown because Excel opens no hidden sheet
  const rowsSheet = wb.getWorksheet(FIGURE_SHEET);
  if (rowsSheet) putAfter(wb, rowsSheet, inView[inView.length - 1]);
  if (book.searches.length) writeSearch(wb, book, inView, look);
  // the inputs the figures read, last (#890)
  // hidden (Beda 20-12, #1212: the file opens on the report; Excel's Unhide shows it)
  book.writeLong(wb);
  const data = book.data.blocks.size ? wb.addWorksheet(DATA_SHEET, { state: "hidden", views: [{ showGridLines: false }], properties: { tabColor: { argb: argb("9CA3AF") } } }) : null;
  if (data) book.data.write(data, look);
  if (nav.protect) await protect(nav.protect.edit ?? [], { index, period: !!period, pages: pageSheets, data, blocks: book.data.blocks.values(), searches: book.searches });
  shareStyles(wb);
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  return addNativeCharts(await fixSheetPr(bytes), charts);
}

/** What a file that is not narrowed says of its filters. */
const WHOLE = new Set(["Full day", "All lines"]);

/** A sheet moved to stand right after another (Excel shows them by `orderNo`). */
function putAfter(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, before: ExcelJS.Worksheet) {
  const all = wb.worksheets.filter((x) => x !== ws);
  all.splice(all.indexOf(before) + 1, 0, ws);
  all.forEach((x, i) => { (x as unknown as { orderNo: number }).orderNo = i + 1; });
}

/** Whether a day table's row holds another row in some pick: its first cell's words differ, or one of its links leads
 *  elsewhere than to the same figure on another day (a figure's own words change with the day, and say nothing). */
function movesOf(alts: Record<string, (Cell | null)[]>): boolean {
  const picks = Object.values(alts), first = picks.map((x) => x[0]?.t ?? "");
  if (first.some((t) => t !== first[0])) return true;
  return picks[0].some((_, i) => new Set(picks.flatMap((x) => (x[i]?.h ? [sameDay(x[i]!.h!)] : []))).size > 1);
}
/** A link without the day and shift it is read on. */
function sameDay(h: string): string {
  const u = new URL(h, "https://app");
  for (const k of ["from", "to", "day", "shift", "fig"]) u.searchParams.delete(k);
  return `${u.pathname}?${u.searchParams}`; // its table (the hash) follows the figure: units or pieces
}

/** A section's views with the tables of a split only another pick has (#1241: a line that made nothing on the file's own
 *  day), empty in its own pick. */
function everyTable(own: readonly BlockView[], picks: readonly (readonly BlockView[])[]): BlockView[] {
  const base = (v: TableView) => v.id.replace(/-\d+$/, ""), out = [...own];
  const titled = (v: BlockView): v is TableView & { title: string } => v.kind === "table" && !!v.title;
  for (const views of picks) for (const v of views) {
    if (!titled(v) || out.some((x) => titled(x) && x.title === v.title && base(x) === base(v))) continue;
    if (!views.some((x) => x !== v && titled(x) && base(x) === base(v)) && !own.some((x) => x.kind === "table" && base(x) === base(v))) continue;
    const at = out.findLastIndex((x) => x.kind === "table" && base(x) === base(v));
    out.splice(at + 1 || out.length, 0, { ...v, rows: [], groups: undefined, total: v.total ? v.total.map(() => ({ v: null, t: "" })) : null });
  }
  // the split's own "none" table, once it stands beside a line's table
  return out.filter((v) => !(v.kind === "table" && !v.title && !v.rows.length && out.some((x) => titled(x) && base(x) === base(v))));
}

/** A view in another pick's section (#1212): a split table by its title (a pick may lack a line's table), else the
 *  view at the same place. */
function sameView(v: BlockView, views: readonly BlockView[], at: number): BlockView | undefined {
  if (v.kind !== "table" || !v.title) return views[at];
  const base = (id: string) => id.replace(/-\d+$/, "");
  return views.find((x) => x.kind === "table" && x.title === v.title && base(x.id) === base(v.id));
}

/** The Day cell's list (#1212): All days, then each recorded day, on the hidden Lists sheet (made once per file); its
 *  range as the cell's list and its MATCH read it. */
function dayList(wb: ExcelJS.Workbook, days: readonly string[]): string {
  const ws = wb.getWorksheet(LISTS_SHEET) ?? wb.addWorksheet(LISTS_SHEET, { state: "hidden" });
  if (!ws.getCell(1, 1).value) [ALL_DAYS, ...days.map(dayWord)].forEach((w, i) => { ws.getCell(i + 1, 1).value = w; });
  return `${quoted(LISTS_SHEET)}!$A$1:$A$${days.length + 1}`;
}

/** The index sheet (#948): the report's title band, its period cells when the file has them, then every sheet a link
 *  with what it holds (its pages, or its sections' headings). */
function writeIndex(ws: ExcelJS.Worksheet, a: { title: string; scope: string; note: string; period: { from: string; to: string } | null; sheets: { name: string; holds: BookPage[] }[] }, L: ExcelLook) {
  const band = (r: number, text: string, size: number, fill: string, ink: string) => {
    for (let c = 1; c <= 2; c++) ws.getCell(r, c).fill = solid(fill);
    const x = ws.getCell(r, 1); x.value = text; x.font = { bold: true, name: L.font, size, color: { argb: argb(ink) } }; x.alignment = { vertical: "middle", indent: 1 };
  };
  band(1, `${a.title} — ${a.scope}`, L.titleSize, L.bands ? L.brandDark : L.brand, L.headInk);
  ws.getRow(1).height = Math.max(24, L.titleSize * 1.9);
  band(2, a.note, L.size - 1, L.band, L.brandDark);
  let r = 4;
  if (a.period) {
    for (const [k, label, day] of [[4, "From", a.period.from], [5, "To", a.period.to]] as const) {
      const l = ws.getCell(k, 1); l.value = label; l.font = { bold: true, name: L.font, size: L.size + 1, color: { argb: argb(L.brandDark) } };
      const v = ws.getCell(k, 2); v.value = new Date(`${day}T00:00:00Z`); v.numFmt = NUM_FMT.day!;
      v.fill = solid("FFF2CC"); v.border = boxOf(ruleOf(L.brand));
      v.font = { bold: true, name: L.font, size: L.size + 1 };
    }
    const n = ws.getCell(6, 1);
    n.value = "Type other days in the yellow cells: every figure over the period's papers counts only the days between them (the rows listed stay as exported).";
    n.font = { italic: true, name: L.font, size: L.size - 1, color: { argb: argb(MUTED) } };
    r = 8;
  }
  for (const [c, h] of ["Sheet", "Holds"].entries()) {
    const x = ws.getCell(r, c + 1); x.value = h; x.fill = solid(L.brand); x.border = frameOf(L);
    x.font = { bold: true, name: L.font, size: L.size, color: { argb: argb(L.headInk) } };
  }
  for (const [n, s] of a.sheets.entries()) {
    const R = r + 1 + n, link = ws.getCell(R, 1);
    link.value = { formula: `HYPERLINK(${literal(`#${quoted(s.name)}!A1`)},${literal(s.name)})`, result: s.name } as ExcelJS.CellFormulaValue;
    link.font = { bold: true, underline: true, name: L.font, size: L.size, color: { argb: argb(L.brandDark) } };
    link.border = frameOf(L);
    const holds = s.holds.length > 1 ? s.holds.map((p) => p.title) : s.holds[0].sections.flatMap((x) => (x.title ? [x.title] : []));
    const h = ws.getCell(R, 2); h.value = holds.slice(0, 8).join(" · "); h.font = { name: L.font, size: L.size - 1 }; h.border = frameOf(L);
    if (n % 2 === 1 && L.zebra !== "FFFFFF") for (let c = 1; c <= 2; c++) ws.getCell(R, c).fill = solid(L.zebra);
  }
  ws.getColumn(1).width = 28; ws.getColumn(2).width = 80;
  ws.eachRow((row) => row.eachCell((c) => { if (!c.font?.name) c.font = { ...c.font, name: L.font }; }));
}

/** The sheets locked against a slip (#948, no password), the cell groups `edit` names left open: the Data sheet's
 *  values (the figures recalc over them, #883), the search boxes, the period cells. Folding rows, sorting and filtering
 *  stay allowed. */
async function protect(edit: readonly string[], a: { index: ExcelJS.Worksheet | null; period: boolean; pages: ExcelJS.Worksheet[]; data: ExcelJS.Worksheet | null; blocks: Iterable<DataBlock>; searches: { ws: ExcelJS.Worksheet; r: number }[] }) {
  const open = (c: ExcelJS.Cell) => { c.protection = { locked: false }; };
  // the Data sheet's source rows, not their heads, nor a derived column (a formula)
  if (edit.includes("data") && a.data)
    for (const b of a.blocks) for (let n = 0; n < b.rows.length; n++) for (let c = 1; c <= b.cols.length; c++) {
      const x = a.data.getCell(b.top + 2 + n, c);
      if (x.type !== ExcelJS.ValueType.Formula) open(x);
    }
  if (edit.includes("search")) for (const s of a.searches) open(s.ws.getCell(s.r, 2));
  if (edit.includes("period") && a.index && a.period) { open(a.index.getCell(4, 2)); open(a.index.getCell(5, 2)); }
  const opts: Partial<ExcelJS.WorksheetProtection> = { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true, autoFilter: true, sort: true };
  for (const ws of [a.index, ...a.pages, a.data]) if (ws) await ws.protect("", opts);
}
