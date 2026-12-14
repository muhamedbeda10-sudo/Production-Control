// A plain table put in front of an existing .xlsx file (#628 phase 3, Beda 14-12: the Dashboard's Excel file is the one
// management gets, its KPIs first). The production report file is the sheet's own export edited in place (charts kept,
// lib/tracking/excelReport.ts), so this adds one worksheet part beside the others instead of rewriting the book: its own
// cell styles appended to styles.xml, inline strings (the shared strings stay as they are), the sheet first in
// workbook.xml (the sheet-scoped names moved one place along) and opened on.
import JSZip from "jszip";
import { colName, esc } from "./xlsxSheet";

export type FirstSheetFormat = "integer" | "percent" | "decimal1";
export interface FirstSheet {
  name: string;
  title: string;
  subtitle: string;
  columns: readonly string[];
  rows: readonly (readonly (string | number | null)[])[];
  /** A column's number format by its name; text and other numbers as they are. */
  formats: Readonly<Record<string, FirstSheetFormat>>;
  /** Columns kept in view when scrolling right. */
  freezeColumns?: number;
}

const BUILTIN = { integer: 3, percent: 9 } as const; // #,##0 · 0%
const SHEET_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml";
const REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet";

/** Appends `items` to the `<tag count="n">` list of styles.xml; the first new item's index. */
function appendTo(xml: string, tag: string, items: string[]): { xml: string; at: number } {
  const open = new RegExp(`<${tag}\\b([^>]*?)count="(\\d+)"([^>]*)>`), m = open.exec(xml);
  if (!m) throw new Error(`styles.xml has no <${tag}>`);
  const at = Number(m[2]), close = xml.indexOf(`</${tag}>`, m.index);
  return { xml: xml.slice(0, m.index) + `<${tag}${m[1]}count="${at + items.length}"${m[3]}>` + xml.slice(m.index + m[0].length, close) + items.join("") + xml.slice(close), at };
}

/** The new styles: title, subtitle, header, then a body cell per format (text, integer, percent, one decimal). */
function addStyles(xml: string): { xml: string; s: { title: number; sub: number; head: number; text: number; integer: number; percent: number; decimal1: number } } {
  const ids = [...xml.matchAll(/<numFmt [^>]*numFmtId="(\d+)"/g)].map((m) => Number(m[1]));
  const dec1 = Math.max(163, ...ids) + 1;
  let x = /<numFmts\b/.test(xml) ? appendTo(xml, "numFmts", [`<numFmt numFmtId="${dec1}" formatCode="0.0"/>`]).xml
    : xml.replace(/<fonts\b/, `<numFmts count="1"><numFmt numFmtId="${dec1}" formatCode="0.0"/></numFmts><fonts`);
  const f = appendTo(x, "fonts", ['<font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font>', '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>', '<font><i/><sz val="10"/><color rgb="FF595959"/><name val="Calibri"/><family val="2"/></font>']); x = f.xml;
  const fi = appendTo(x, "fills", ['<fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/><bgColor indexed="64"/></patternFill></fill>']); x = fi.xml;
  const side = (n: string) => `<${n} style="thin"><color rgb="FFBFBFBF"/></${n}>`;
  const b = appendTo(x, "borders", [`<border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border>`]); x = b.xml;
  const mid = '<alignment horizontal="center" vertical="center" wrapText="1"/>';
  const xf = (font: number, fill: number, border: number, fmt: number, align: string) =>
    `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${fmt ? ' applyNumberFormat="1"' : ""} applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
  const c = appendTo(x, "cellXfs", [
    xf(f.at, 0, 0, 0, '<alignment horizontal="left" vertical="center"/>'),
    xf(f.at + 2, 0, 0, 0, '<alignment horizontal="left" vertical="center"/>'),
    xf(f.at + 1, fi.at, b.at, 0, mid),
    xf(0, 0, b.at, 0, mid), xf(0, 0, b.at, BUILTIN.integer, mid), xf(0, 0, b.at, BUILTIN.percent, mid), xf(0, 0, b.at, dec1, mid),
  ]);
  const i = c.at;
  return { xml: c.xml, s: { title: i, sub: i + 1, head: i + 2, text: i + 3, integer: i + 4, percent: i + 5, decimal1: i + 6 } };
}

const str = (ref: string, s: number, t: string) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(t)}</t></is></c>`;

function sheetXml(t: FirstSheet, s: ReturnType<typeof addStyles>["s"], selected: boolean): string {
  const n = t.columns.length, fz = t.freezeColumns ?? 0, at = (c: number, r: number) => `${colName(c)}${r}`;
  const rows = [
    `<row r="1" ht="22" customHeight="1">${str("A1", s.title, t.title)}</row>`,
    `<row r="2">${str("A2", s.sub, t.subtitle)}</row>`,
    `<row r="3" ht="32" customHeight="1">${t.columns.map((h, j) => str(at(j + 1, 3), s.head, h)).join("")}</row>`,
    ...t.rows.map((row, k) => {
      const r = k + 4;
      return `<row r="${r}">${t.columns.map((col, j) => {
        const v = row[j], ref = at(j + 1, r);
        if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}" s="${s[t.formats[col] ?? "text"]}"><v>${v}</v></c>`;
        return v === null || v === undefined || v === "" ? `<c r="${ref}" s="${s.text}"/>` : str(ref, s.text, String(v));
      }).join("")}</row>`;
    }),
  ];
  const pane = fz ? `<pane xSplit="${fz}" ySplit="3" topLeftCell="${at(fz + 1, 4)}" activePane="bottomRight" state="frozen"/>` : '<pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>';
  const cols = t.columns.map((h, j) => `<col min="${j + 1}" max="${j + 1}" width="${j < fz ? 22 : Math.min(Math.max(h.length * 0.9, 11), 18)}" customWidth="1"/>`).join("");
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheetPr><tabColor rgb="FF1F4E79"/></sheetPr><dimension ref="A1:${at(n, Math.max(3, t.rows.length + 3))}"/>` +
    `<sheetViews><sheetView${selected ? ' tabSelected="1"' : ""} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>` +
    `<cols>${cols}</cols><sheetData>${rows.join("")}</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/></worksheet>`;
}

/** The file with `t` as its first sheet, the one it opens on. */
export const withFirstSheet = (bytes: Uint8Array, t: FirstSheet): Promise<Uint8Array> => withSheet(bytes, t, "first");

/** The file with `t` added as its first sheet (the one it opens on) or its last (the file still opens where it did). */
export async function withSheet(bytes: Uint8Array, t: FirstSheet, at: "first" | "last"): Promise<Uint8Array> {
  const first = at === "first";
  const zip = await JSZip.loadAsync(bytes), read = (p: string) => zip.file(p)!.async("string");
  const [wb, rels, types, styles] = await Promise.all([read("xl/workbook.xml"), read("xl/_rels/workbook.xml.rels"), read("[Content_Types].xml"), read("xl/styles.xml")]);
  if (new RegExp(`<sheet [^>]*name="${esc(t.name)}"`).test(wb)) throw new Error(`The file already has a sheet "${t.name}".`);
  const n = Math.max(0, ...Object.keys(zip.files).map((p) => Number(/^xl\/worksheets\/sheet(\d+)\.xml$/.exec(p)?.[1] ?? 0))) + 1;
  const sheetId = Math.max(0, ...[...wb.matchAll(/<sheet [^>]*sheetId="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  const rid = `rIdFirst${n}`, { xml: st, s } = addStyles(styles);
  zip.file(`xl/worksheets/sheet${n}.xml`, sheetXml(t, s, first));
  zip.file("xl/styles.xml", st);
  zip.file("xl/_rels/workbook.xml.rels", rels.replace("</Relationships>", `<Relationship Id="${rid}" Type="${REL_TYPE}" Target="worksheets/sheet${n}.xml"/></Relationships>`));
  zip.file("[Content_Types].xml", types.replace("</Types>", `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${SHEET_TYPE}"/></Types>`));
  const tag = `<sheet name="${esc(t.name)}" sheetId="${sheetId}" r:id="${rid}"/>`;
  if (!first) {
    zip.file("xl/workbook.xml", wb.replace(/<\/sheets>/, `${tag}</sheets>`));
    return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  }
  zip.file("xl/workbook.xml", wb
    .replace(/<sheets>/, `<sheets>${tag}`)
    .replace(/localSheetId="(\d+)"/g, (_, i: string) => `localSheetId="${Number(i) + 1}"`)
    .replace(/<workbookView\b[^>]*>/g, (tag) => tag.replace(/\s(?:activeTab|firstSheet)="\d+"/g, "")));
  // the other sheets are no longer the one opened on: a second selected tab would group them
  await Promise.all(Object.keys(zip.files).filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p) && p !== `xl/worksheets/sheet${n}.xml`).map(async (p) => {
    const x = await read(p);
    if (x.includes('tabSelected="1"')) zip.file(p, x.replace(/\stabSelected="1"/g, ""));
  }));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
