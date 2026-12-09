// A worksheet of an .xlsx file as its XML text, cut into rows: just enough to rewrite cells of a file made elsewhere
// (the planning sheet's Excel export, the template of the report file) without losing what this code does not know
// (charts, conditional formats, merges, lists). Pure: strings in, strings out.

export type XCell = string | number | boolean | null | undefined;

export const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export function colName(c: number): string { // 1 -> A
  let s = "";
  for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function colNum(name: string): number { // A -> 1
  let n = 0;
  for (const ch of name) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** One cell as XML: a number, a text, a formula (text starting '=') or only a style (blank). */
export function cellXml(ref: string, v: XCell, s?: number | string): string {
  const st = s !== undefined && s !== "" ? ` s="${s}"` : "";
  if (v === null || v === undefined || v === "") return `<c r="${ref}"${st}/>`;
  if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}"${st}/>`;
  if (typeof v === "boolean") return `<c r="${ref}"${st} t="b"><v>${v ? 1 : 0}</v></c>`;
  if (v.startsWith("=") && v.length > 1) return `<c r="${ref}"${st} t="str"><f>${esc(v.slice(1))}</f></c>`;
  return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

export interface XRow { r: number; attrs: string; cells: Map<number, string> } // attrs: the row's own attributes (height…)

const ROW_RE = /<row r="(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
const CELL_RE = /<c r="([A-Z]+)(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;

/** A formula cell with the value it shows (so a reader that does not recalculate still shows it). */
export function formulaXml(ref: string, f: string, shown: XCell, s?: string): string {
  const st = s ? ` s="${s}"` : "", fx = `<f>${esc(f.replace(/^=/, ""))}</f>`;
  if (typeof shown === "number" && Number.isFinite(shown)) return `<c r="${ref}"${st}>${fx}<v>${shown}</v></c>`;
  if (typeof shown === "boolean") return `<c r="${ref}"${st} t="b">${fx}<v>${shown ? 1 : 0}</v></c>`;
  return `<c r="${ref}"${st} t="str">${fx}<v>${esc(shown == null ? "" : String(shown))}</v></c>`;
}
/** A text cell, even one that starts with '=' (the store keeps the engine's link text as text). */
export function textXml(ref: string, t: string, s?: string): string {
  const st = s ? ` s="${s}"` : "";
  return t === "" ? `<c r="${ref}"${st}/>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(t)}</t></is></c>`;
}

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

  /** A cell's raw XML put at another place (its references made its own). */
  copyCell(fromXml: string, r: number, c: number): void {
    const ref = colName(c) + r;
    const x = fromXml.replace(/^<c r="[A-Z]+\d+"/, `<c r="${ref}"`).replace(/(<f[^>]*\sref=")[A-Z]+\d+(?::[A-Z]+\d+)?"/, `$1${ref}"`).replace(/<v>[\s\S]*?<\/v>/, "");
    this.row(r).cells.set(c, x);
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
    const n = (this.tail.match(/<mergeCell /g) ?? []).length;
    this.tail = this.tail.replace(/<mergeCells count="\d+"/, `<mergeCells count="${n}"`);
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
  for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) out.push(unesc([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  return out;
}

/** What a cell shows when it is a plain value (a shared string, an inline string or a number); formulas give "". */
export function cellText(x: string | undefined, sst: string[]): string {
  if (!x || /<f[ >]/.test(x)) return "";
  const v = /<v>([\s\S]*?)<\/v>/.exec(x)?.[1];
  if (/\st="s"/.test(x)) return v !== undefined ? sst[+v] ?? "" : "";
  if (/\st="inlineStr"/.test(x)) return unesc([...x.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
  return v !== undefined ? unesc(v) : "";
}
