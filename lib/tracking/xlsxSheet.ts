// A worksheet of an .xlsx file as its XML text, cut into rows: just enough to rewrite cells of a file made elsewhere
// (the planning sheet's Excel export, the template of the report file) without losing what this code does not know
// (charts, conditional formats, merges, lists). Pure: strings in, strings out.

import { colLetters } from "./sheetInputs";

export type XCell = string | number | boolean | null | undefined;

const NEEDS_ESC = /[&<>"\u0000-\u0008\u000B\u000C\u000E-\u001F]/;
export const esc = (s: string) => !NEEDS_ESC.test(s) ? s : s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export const colName = (c: number): string => colLetters(c - 1); // 1 -> A
export function colNum(name: string): number { // A -> 1
  let n = 0;
  for (const ch of name) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** One cell as XML: a number, a text or only a style (blank). A text is always a text, even one starting '=':
 *  a formula is only ever written on purpose (formulaXml / setFormula), never made of a value (audit SEC-12). */
function cellXml(ref: string, v: XCell, s?: string): string {
  const st = s ? ` s="${s}"` : "";
  if (v === null || v === undefined || v === "") return `<c r="${ref}"${st}/>`;
  if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}"${st}/>`;
  if (typeof v === "boolean") return `<c r="${ref}"${st} t="b"><v>${v ? 1 : 0}</v></c>`;
  return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

export interface XRow { r: number; attrs: string; cells: Map<number, string> } // attrs: the row's own attributes (height…)

const ROW_RE = /<row r="(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
const CELL_RE = /<c r="([A-Z]+)(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;

/** The type attribute and value element of what a formula cell shows (so a reader that does not recalculate shows it). */
export function shownXml(shown: XCell): string {
  if (typeof shown === "number" && Number.isFinite(shown)) return `><v>${shown}</v>`;
  if (typeof shown === "boolean") return ` t="b"><v>${shown ? 1 : 0}</v>`;
  return ` t="str"><v>${esc(shown == null ? "" : String(shown))}</v>`;
}
/** A formula cell (fx = its <f> element) with the value it shows. */
const fCell = (ref: string, fx: string, shown: XCell, s?: string) => {
  const sv = shownXml(shown), cut = sv.indexOf(">") + 1;
  return `<c r="${ref}"${s ? ` s="${s}"` : ""}${sv.slice(0, cut)}${fx}${sv.slice(cut)}</c>`;
};
export const formulaXml = (ref: string, f: string, shown: XCell, s?: string) => fCell(ref, `<f>${esc(f.replace(/^=/, ""))}</f>`, shown, s);
/** A text cell, even one that starts with '=' (the store keeps the engine's link text as text). */
export function textXml(ref: string, t: string, s?: string): string {
  const st = s ? ` s="${s}"` : "";
  return t === "" ? `<c r="${ref}"${st}/>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(t)}</t></is></c>`;
}

/** A text cell kept in the shared strings: its index there. */
export const sharedXml = (ref: string, i: number, s?: string): string => `<c r="${ref}"${s ? ` s="${s}"` : ""} t="s"><v>${i}</v></c>`;

/** A sheet's XML cut at its rows: the text before them, the rows, the text after. */
export class XSheet {
  head: string;
  tail: string;
  rows = new Map<number, XRow>();

  constructor(xml: string) {
    const a = xml.indexOf("<sheetData");
    const selfClosed = xml.startsWith("<sheetData/>", a);
    const open = xml.indexOf(">", a) + 1;
    const close = selfClosed ? open : xml.indexOf("</sheetData>", open);
    this.head = selfClosed ? xml.slice(0, a) + "<sheetData>" : xml.slice(0, open);
    this.tail = selfClosed ? "</sheetData>" + xml.slice(open) : xml.slice(close);
    const body = xml.slice(open, close);
    for (const m of body.matchAll(ROW_RE)) {
      const r = +m[1], cells = new Map<number, string>();
      for (const c of (m[3] ?? "").matchAll(CELL_RE)) cells.set(colNum(c[1]), c[0]);
      this.rows.set(r, { r, attrs: m[2].replace(/\s*spans="[^"]*"/, ""), cells });
    }
  }

  get maxRow(): number { let m = 0; for (const r of this.rows.keys()) m = Math.max(m, r); return m; }

  row(r: number): XRow {
    let x = this.rows.get(r);
    if (!x) { x = { r, attrs: "", cells: new Map() }; this.rows.set(r, x); }
    return x;
  }

  /** The style id of a cell ("" when it has none). */
  styleAt(r: number, c: number): string {
    const x = this.rows.get(r)?.cells.get(c);
    return (x && /\ss="(\d+)"/.exec(x)?.[1]) ?? "";
  }

  cell(r: number, c: number): string | undefined { return this.rows.get(r)?.cells.get(c); }

  /** Writes a value, keeping the cell's style unless one is given. */
  set(r: number, c: number, v: XCell, s?: string): void {
    this.row(r).cells.set(c, cellXml(colName(c) + r, v, s ?? this.styleAt(r, c)));
  }

  setFormula(r: number, c: number, f: string, shown: XCell, s?: string): void {
    this.row(r).cells.set(c, formulaXml(colName(c) + r, f, shown, s ?? this.styleAt(r, c)));
  }

  /** Empties a cell, keeping its style. */
  clear(r: number, c: number): void {
    const s = this.styleAt(r, c);
    if (this.rows.get(r)?.cells.has(c)) this.row(r).cells.set(c, `<c r="${colName(c) + r}"${s ? ` s="${s}"` : ""}/>`);
  }

  /** One formula over a block of cells (with no relative references every cell computes the same text): written in
   *  every cell as its own formula, each cell with the value it shows and its style. Never as one shared formula:
   *  Excel refuses a shared formula that reads other sheets and drops the block when it repairs the file (#584). */
  fillFormula(r1: number, c1: number, r2: number, c2: number, f: string, shown: (r: number, c: number) => XCell, style: (r: number, c: number) => string): void {
    const fx = `<f>${esc(f.replace(/^=/, ""))}</f>`; // escaped once, the same in every cell
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) this.row(r).cells.set(c, fCell(colName(c) + r, fx, shown(r, c), style(r, c)));
  }

  /** Writes again the value a formula cell shows, its formula kept. */
  reshow(r: number, c: number, shown: XCell): void {
    const x = this.cell(r, c), m = x && /^<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)$/.exec(x);
    const fx = m && m[3] ? /<f[\s\S]*?(?:\/>|<\/f>)/.exec(m[3])?.[0] : undefined;
    if (!m || !fx) return;
    const s = /\ss="(\d+)"/.exec(m[2])?.[1];
    this.row(r).cells.set(c, fCell(m[1], fx, shown, s));
  }

  /** Brings the merge count up to date after merges were added or taken out of the tail. */
  recountMerges(): void {
    const n = (this.tail.match(/<mergeCell /g) ?? []).length;
    this.tail = this.tail.replace(/<mergeCells count="\d+"/, `<mergeCells count="${n}"`);
  }

  /** Moves every row from 'from' down by delta (rows are inserted above 'from', or removed above it when delta < 0),
   *  with the merges, conditional formats and lists of the sheet: a range that ends just above 'from' grows with it. */
  shiftRows(from: number, delta: number): void {
    if (!delta) return;
    if (delta < 0) for (let r = from + delta; r < from; r++) this.rows.delete(r);
    const moved = [...this.rows.values()].filter((x) => x.r >= from).sort((a, b) => (delta > 0 ? b.r - a.r : a.r - b.r));
    for (const x of moved) {
      this.rows.delete(x.r);
      x.r += delta;
      for (const [c, cx] of x.cells) x.cells.set(c, cx.replace(/^<c r="([A-Z]+)\d+"/, `<c r="$1${x.r}"`));
      this.rows.set(x.r, x);
    }
    const row = (r: number) => (r >= from ? r + delta : r);
    const range = (t: string) => t.replace(/(\$?[A-Z]{1,3}\$?)(\d+)(?::(\$?[A-Z]{1,3}\$?)(\d+))?/g, (m, c1: string, r1: string, c2?: string, r2?: string) => {
      if (!c2 || !r2) return c1 + row(+r1);
      const a = +r1, b = +r2, nb = b >= from - 1 ? b + delta : b; // a range ending just above 'from' takes the new rows
      return nb < row(a) ? "" : `${c1}${row(a)}:${c2}${nb}`;
    }).replace(/\s{2,}/g, " ").trim();
    this.tail = this.tail
      .replace(/(<mergeCell ref=")([^"]*)("\/>)/g, (_, a, t, b) => { const n = range(t); return n.includes(":") ? a + n + b : ""; })
      .replace(/(\ssqref=")([^"]*)(")/g, (_, a, t, b) => a + range(t) + b)
      .replace(/(<formula>)([\s\S]*?)(<\/formula>)/g, (_, a, t, b) => a + t.replace(/(\$?[A-Z]{1,3}\$?)(\d+)(?![\d(])/g, (m: string, c: string, r: string) => c + row(+r)) + b);
    this.recountMerges();
  }

  toXml(): string {
    const out: string[] = [this.head];
    for (const r of [...this.rows.keys()].sort((a, b) => a - b)) {
      const x = this.rows.get(r)!;
      const cells = [...x.cells.keys()].sort((a, b) => a - b).map((c) => x.cells.get(c)!).join("");
      out.push(cells ? `<row r="${r}"${x.attrs}>${cells}</row>` : `<row r="${r}"${x.attrs}/>`);
    }
    out.push(this.tail);
    return out.join("");
  }
}

/** The shared strings of a workbook (xl/sharedStrings.xml): cell values written as t="s" are their index here. */
export function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) out.push(unesc([...(m[1] ?? "").matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""))); // <si/>: an empty text keeps its place
  return out;
}

/** What a cell shows when it is a plain value (a shared string, an inline string or a number); formulas give "". */
export function xmlCellText(x: string | undefined, sst: string[]): string {
  if (!x || /<f[ >]/.test(x)) return "";
  const v = /<v>([\s\S]*?)<\/v>/.exec(x)?.[1];
  if (/\st="s"/.test(x)) return v !== undefined ? sst[+v] ?? "" : "";
  if (/\st="inlineStr"/.test(x)) return unesc([...x.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
  return v !== undefined ? unesc(v) : "";
}
