// A report copy's sheets as Excel shows them (#784, ADR 0102): the preview reads the very bytes the person downloads,
// never the engine again, so what is reviewed is what leaves. One sheet at a time (a daily file's store is megabytes of
// XML): its cells' shown values (a formula's cached value, as Excel opens it), number formats, merges, frozen panes,
// column widths; hidden rows and columns left out, as on screen. Pure: bytes in, a grid out.

import JSZip from "jszip";
import { XSheet, colNum, sharedStrings, unesc } from "./xlsxSheet";
import { isoOf } from "@/lib/domain/dates";
import { formatNumber } from "@/lib/domain/format";

/** A sheet of the file: its place, name, size and whether Excel shows it (a hidden one is the file's data). */
export interface PreviewSheetInfo { name: string; rows: number; cols: number; hidden: boolean }

/** A shown cell: its text as Excel draws it, whether it is a figure, and how far it spans (a merge). */
export interface PreviewCell { v: string; num?: true; cs?: number; rs?: number; /** Covered by a merge from a row above: drawn only while rows are filtered (then the merge's text is in its first column). */ up?: true }

/** A page of a sheet's rows. `cells[i][j]` is null where a merge on the same row covers the cell, `up` where one from a row above does. */
export interface PreviewGrid {
  name: string;
  /** Rows of the sheet (hidden ones left out) and the first one of this page (0-based). */
  total: number;
  from: number;
  /** Rows and columns frozen in Excel (the heads that stay in view). */
  frozenRows: number;
  frozenCols: number;
  /** Each column's width in characters, as the file sets it (null: Excel's default). */
  widths: (number | null)[];
  cells: (PreviewCell | null)[][];
}

interface Book { zip: JSZip; sheets: { name: string; path: string; hidden: boolean }[]; sst: string[]; formats: string[] }

/** Excel's own number formats a file names by id alone (the ones a report uses). */
const BUILT_IN: Record<number, string> = { 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 14: "yyyy-mm-dd", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 22: "yyyy-mm-dd hh:mm", 37: "#,##0", 38: "#,##0", 39: "#,##0.00", 40: "#,##0.00", 49: "@" };

const attr = (x: string, name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(x)?.[1];

async function bookOf(bytes: Uint8Array): Promise<Book> {
  const zip = await JSZip.loadAsync(bytes);
  const text = async (path: string) => (await zip.file(path)?.async("string")) ?? "";
  const [wb, rels, sst, styles] = await Promise.all([text("xl/workbook.xml"), text("xl/_rels/workbook.xml.rels"), text("xl/sharedStrings.xml"), text("xl/styles.xml")]);
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], "Id"), t = attr(m[0], "Target");
    if (id && t) target.set(id, t.startsWith("/") ? t.slice(1) : `xl/${t}`);
  }
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({
    name: unesc(attr(m[0], "name") ?? ""), path: target.get(attr(m[0], "r:id") ?? "") ?? "", hidden: /state="(?:very)?[hH]idden"/.test(m[0]),
  })).filter((s) => s.path);
  // a style's number format, by the style's place in cellXfs
  const codes = new Map<number, string>();
  for (const m of styles.matchAll(/<numFmt\b[^>]*>/g)) codes.set(Number(attr(m[0], "numFmtId")), unesc(attr(m[0], "formatCode") ?? ""));
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "";
  const formats = [...xfs.matchAll(/<xf\b[^>]*?(?:\/>|>)/g)].map((m) => { const id = Number(attr(m[0], "numFmtId") ?? 0); return codes.get(id) ?? BUILT_IN[id] ?? ""; });
  return { zip, sheets, sst: sharedStrings(sst), formats };
}

/** A number as a format code draws it: a percent, a date, grouped thousands, its decimals; else as it is (general). */
export function shownNumber(n: number, code: string): string {
  const f = code.split(";")[0].replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  const decimals = (part: string) => /\.(0+)/.exec(part)?.[1].length ?? 0;
  if (f.includes("%")) return `${formatNumber(n * 100, decimals(f))}%`;
  if (/[dyh]/i.test(f) && !/[0#]/.test(f)) { // a day (the reports keep ISO days), its time when the format has one
    const day = /[dy]/i.test(f) ? isoOf(Math.floor(n)) : "";
    if (!/h/i.test(f)) return day;
    const min = Math.round((n - Math.floor(n)) * 1440) % 1440, two = (k: number) => String(k).padStart(2, "0");
    return `${day} ${two(Math.floor(min / 60))}:${two(min % 60)}`.trim();
  }
  if (/[0#]/.test(f)) {
    const d = decimals(f);
    return f.includes(",") ? formatNumber(n, d) : formatNumber(n, d).replace(/,/g, ""); // "0": no thousands separator
  }
  return Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(10)));
}

/** What a cell shows, from its XML: a shared, inline or formula text, a yes / no, an error, a formatted figure. */
function shown(x: string, book: Book): PreviewCell | null {
  const t = attr(x.slice(0, x.indexOf(">")), "t");
  const v = /<v>([\s\S]*?)<\/v>/.exec(x)?.[1];
  if (t === "inlineStr") return { v: unesc([...x.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join("")) };
  if (v === undefined) return null;
  if (t === "s") return { v: book.sst[Number(v)] ?? "" };
  if (t === "str" || t === "e") return { v: unesc(v) };
  if (t === "b") return { v: v === "1" ? "TRUE" : "FALSE" };
  const n = Number(v);
  if (!Number.isFinite(n)) return { v: unesc(v) };
  return { v: shownNumber(n, book.formats[Number(attr(x.slice(0, x.indexOf(">")), "s") ?? 0)] ?? ""), num: true };
}

const refOf = (ref: string) => { const m = /^([A-Z]+)(\d+)$/.exec(ref); return m ? { c: colNum(m[1]), r: Number(m[2]) } : null; };

/** The file's sheets in tab order, with their size and whether they are hidden. */
export async function previewSheets(bytes: Uint8Array): Promise<PreviewSheetInfo[]> {
  const book = await bookOf(bytes);
  return Promise.all(book.sheets.map(async (s) => {
    const xml = (await book.zip.file(s.path)?.async("string")) ?? "";
    const dim = /<dimension ref="(?:[A-Z]+\d+:)?([A-Z]+)(\d+)"/.exec(xml);
    const sheet = new XSheet(xml);
    let rows = 0, cols = 0;
    for (const [r, x] of sheet.rows) if (x.cells.size) { rows = Math.max(rows, r); cols = Math.max(cols, ...x.cells.keys()); }
    return { name: s.name, rows: rows || (dim ? Number(dim[2]) : 0), cols: cols || (dim ? colNum(dim[1]) : 0), hidden: s.hidden };
  }));
}

/** One sheet's rows `from` .. `from + count` (hidden rows and columns left out), or null when the file has no such sheet. */
export async function previewGrid(bytes: Uint8Array, name: string, from = 0, count = 500): Promise<PreviewGrid | null> {
  const book = await bookOf(bytes);
  const s = book.sheets.find((x) => x.name === name);
  const xml = s && (await book.zip.file(s.path)?.async("string"));
  if (!xml) return null;
  const sheet = new XSheet(xml);
  const pane = /<pane\b[^>]*>/.exec(xml)?.[0] ?? "";
  const frozen = /state="frozen"/.test(pane);
  const ySplit = frozen ? Number(attr(pane, "ySplit") ?? 0) : 0, xSplit = frozen ? Number(attr(pane, "xSplit") ?? 0) : 0;
  // the columns: their widths, and which are hidden
  const width = new Map<number, number>(), hiddenCols = new Set<number>();
  for (const m of xml.matchAll(/<col\b[^>]*>/g)) {
    const lo = Number(attr(m[0], "min")), hi = Number(attr(m[0], "max")), w = Number(attr(m[0], "width"));
    for (let c = lo; c <= Math.min(hi, lo + 200); c++) { if (Number.isFinite(w)) width.set(c, w); if (attr(m[0], "hidden") === "1") hiddenCols.add(c); }
  }
  let maxCol = 0;
  const rowNos = [...sheet.rows.keys()].sort((a, b) => a - b);
  for (const r of rowNos) for (const c of sheet.rows.get(r)!.cells.keys()) maxCol = Math.max(maxCol, c);
  const lastRow = rowNos.filter((r) => sheet.rows.get(r)!.cells.size).at(-1) ?? 0;
  const merges = [...xml.matchAll(/<mergeCell ref="([A-Z]+\d+):([A-Z]+\d+)"/g)].map((m) => ({ a: refOf(m[1])!, b: refOf(m[2])! })).filter((m) => m.a && m.b);
  for (const m of merges) maxCol = Math.max(maxCol, m.b.c);
  const cols = Array.from({ length: maxCol }, (_, i) => i + 1).filter((c) => !hiddenCols.has(c));
  const shownRows: number[] = [];
  for (let r = 1; r <= lastRow; r++) if (!/\shidden="(?:1|true)"/.test(sheet.rows.get(r)?.attrs ?? "")) shownRows.push(r);
  const page = shownRows.slice(from, from + count), rowAt = new Map(page.map((r, i) => [r, i]));
  const cells: (PreviewCell | null)[][] = page.map((r) => cols.map((c) => {
    const x = sheet.rows.get(r)?.cells.get(c);
    return (x ? shown(x, book) : null) ?? { v: "" };
  }));
  const colAt = new Map(cols.map((c, j) => [c, j]));
  // a merge: its first shown cell spans the shown rows and columns it covers on this page; the rest are covered. It is
  // cut where the frozen rows end (a span cannot run from the sheet's head into its body)
  for (const { a, b } of merges) {
    const all = page.filter((r) => r >= a.r && r <= b.r), cs = cols.filter((c) => c >= a.c && c <= b.c);
    if (!all.length || !cs.length) continue;
    const top = cells[rowAt.get(all[0])!][colAt.get(cs[0])!] ?? { v: "" };
    for (const rs of [all.filter((r) => r <= ySplit), all.filter((r) => r > ySplit)]) {
      if (!rs.length) continue;
      cells[rowAt.get(rs[0])!][colAt.get(cs[0])!] = { ...(rs[0] === all[0] ? top : { v: "" }), ...(cs.length > 1 && { cs: cs.length }), ...(rs.length > 1 && { rs: rs.length }) };
      for (const r of rs) for (const c of cs) {
        if (r === rs[0] && c === cs[0]) continue;
        cells[rowAt.get(r)!][colAt.get(c)!] = r === rs[0] ? null : { v: c === cs[0] ? top.v : "", up: true };
      }
    }
  }
  return {
    name, total: shownRows.length, from,
    frozenRows: shownRows.filter((r) => r <= ySplit).length, frozenCols: cols.filter((c) => c <= xSplit).length,
    widths: cols.map((c) => width.get(c) ?? null), cells,
  };
}
