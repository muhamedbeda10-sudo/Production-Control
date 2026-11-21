import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import SVGtoPDF from "svg-to-pdfkit";
import { PDF_CELL_LINES, fitColumns, isArabicChar, isNumberText, visualPieces, wrapText } from "@/lib/domain/reportPdf";
import { BAND_FILL, MARK_COLORS, MUTED_INK, SHEET_THEMES, WHITE } from "@/lib/domain/sheetStyle";
import { TOTAL_LABEL } from "@/lib/domain/sheetLayout";
import { TONE_LOOK } from "@/lib/domain/sheetBands";
import type { AiCellTone } from "@/lib/domain/aiTableBlock";

// A sheet as a PDF report, in the look of every report the app prints
// (components/PrintHeader.tsx, globals.css @page report): the ATC logo and
// the report's title over a green rule, each sheet as a table under a green
// header row that repeats on every page — under its bands when it is a table
// of the app's (a band's label in its colour under a bar of it, every value
// centred, a toned cell filled) — its Total row closing it, and the
// company art along the foot of each page. Drawn here, on the server, so the
// file is the same on every device — no print dialog involved. Latin text in
// Inter (the app's face), Arabic in Noto Sans Arabic, ordered right to left
// (lib/domain/reportPdf.ts).

export interface ReportSheet {
  name: string;
  header: string[];
  /** The rows under the header, a closing Total row apart (`foot`). */
  rows: string[][];
  foot: string[] | null;
  /** The rows the sheet holds, drawn or not — the Total row not counted. */
  count: number;
  /** The bands over its heads: the first column each covers (from 0) and how many. */
  bands?: { from: number; span: number; label: string; short: string | null; color: string }[];
  /** Every head and value centred under each other, as the app's tables read. */
  centered?: boolean;
  /** The cells a tone fills: the row's place in `rows`, the column's from 0. */
  tones?: { row: number; column: number; tone: AiCellTone }[];
}

export interface ReportInput {
  title: string;
  /** The line under the header: the scope, the rows, when it was made. */
  sub: string;
  /** A warning under it — rows left out of the PDF. */
  note?: string;
  sheets: ReportSheet[];
}

const MM = 72 / 25.4;
const SIDE = 9 * MM;
const TOP = 8 * MM;
const LOGO_H = 9 * MM;
/** The horizontal logo's own proportions (public/brand/atc-logo-horizontal.svg). */
const LOGO_W = (LOGO_H * 5268.65) / 634.64;
/** The company art's proportions (public/brand/report-banner.svg). */
const BANNER_RATIO = 120 / 1600;

// the app's tokens (app/globals.css), light theme — paper has no dark one
const INK = "#18212d"; // --foreground
const BORDER = "#e2e5ea"; // --border
const BORDER_STRONG = "#c8ced7"; // --border-strong
const WARN_INK = MARK_COLORS.amber.ink;
const BRAND = SHEET_THEMES.green.header;

type Face = "latin" | "latinBold" | "arabic" | "arabicBold";
const FONT_FILES: Record<Face, string> = {
  latin: "Inter-Regular.ttf",
  latinBold: "Inter-Bold.ttf",
  arabic: "NotoSansArabic-Regular.ttf",
  arabicBold: "NotoSansArabic-Bold.ttf",
};
const fontPath = (f: Face) => path.join(process.cwd(), "lib", "pdf", "fonts", FONT_FILES[f]);

let art: { logo: string; banner: string } | null = null;
function brandArt() {
  art ??= {
    logo: readFileSync(path.join(process.cwd(), "public", "brand", "atc-logo-horizontal.svg"), "utf8"),
    banner: readFileSync(path.join(process.cwd(), "public", "brand", "report-banner.svg"), "utf8"),
  };
  return art;
}

/** The table's type at its two sizes — a wide sheet takes the tighter one. */
const NORMAL = { size: 8, padX: 4, padY: 3, min: 30, max: 170 };
const TIGHT = { size: 6.5, padX: 2.5, padY: 2, min: 22, max: 130 };
type Type = typeof NORMAL;
const LINE = 1.25;
/** How many rows a column's width is measured over. */
const MEASURED_ROWS = 400;
/** The bar of a band's colour along its top. */
const BAND_BAR = 2;

export async function reportPdfBytes(input: ReportInput): Promise<Uint8Array<ArrayBuffer>> {
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    font: "",
    autoFirstPage: false,
    bufferPages: true,
    info: { Title: input.title, Author: "Arabian Transformers Co.", Creator: "ATC ERP" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((resolve, reject) => {
    doc.on("end", resolve);
    doc.on("error", reject);
  });
  const pen = penOf(doc);
  // the widest sheet decides the paper: upright while it fits, else on its
  // side — and a smaller type when even that is too narrow
  const [a4w, a4h] = [595.28, 841.89];
  const wide = Math.max(0, ...input.sheets.map((s) => naturalWidths(pen, s, NORMAL).reduce((a, w) => a + Math.max(w, NORMAL.min), 0)));
  const landscape = wide > a4w - 2 * SIDE;
  const type = wide > (a4h - 2 * SIDE) * 1.1 ? TIGHT : NORMAL;
  const paper = { size: "A4", layout: landscape ? "landscape" : "portrait", margin: 0 } as const;
  doc.addPage(paper);
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const availW = pageW - 2 * SIDE;
  const bannerH = pageW * BANNER_RATIO;
  // the foot of a page: the company art, and the page's number over it
  const bottom = pageH - bannerH - 5 * MM;

  // ---- the header: logo left, title right, over the green rule
  SVGtoPDF(doc, brandArt().logo, SIDE, TOP, { width: LOGO_W, height: LOGO_H, preserveAspectRatio: "xMinYMid meet" });
  const titleW = availW - LOGO_W - 8 * MM;
  const titleLines = wrapText(input.title, titleW, (s) => pen.width(s, 15, true), 2);
  const titleLine = 15 * 1.2;
  const titleH = titleLines.length * titleLine;
  const headH = Math.max(LOGO_H, titleH);
  titleLines.forEach((l, i) => pen.line(l, SIDE + LOGO_W + 8 * MM, TOP + (headH - titleH) / 2 + i * titleLine + 15 * 0.95, titleW, "right", 15, true, INK));
  let y = TOP + headH + 3 * MM;
  doc.moveTo(SIDE, y).lineTo(pageW - SIDE, y).lineWidth(1.5).strokeColor(BRAND).stroke();
  y += 4 * MM;
  for (const [text, color] of [[input.sub, MUTED_INK], [input.note ?? "", WARN_INK]] as const) {
    for (const l of wrapText(text, availW, (s) => pen.width(s, 8.5, color === WARN_INK), 3)) {
      pen.line(l, SIDE, y + 8.5 * 0.8, availW, "left", 8.5, color === WARN_INK, color);
      y += 8.5 * 1.45;
    }
  }
  y += 1.5 * MM;

  const many = input.sheets.length > 1;
  const shown = input.sheets.filter((s) => s.rows.length > 0 || s.foot || !many);
  const pad = type.padX;
  const lineH = type.size * LINE;

  for (const s of shown) {
    const widths = fitColumns(naturalWidths(pen, s, type), availW, type.min);
    const xs = widths.map((_, c) => SIDE + widths.slice(0, c).reduce((a, w) => a + w, 0));
    const numeric = s.header.map((_, c) => s.rows.length > 0 && s.rows.every((r) => !r[c] || isNumberText(r[c])));
    // a row's toned cells, by column
    const tones = new Map<number, Map<number, AiCellTone>>();
    for (const t of s.tones ?? []) tones.set(t.row, (tones.get(t.row) ?? new Map<number, AiCellTone>()).set(t.column, t.tone));
    type Tones = ReadonlyMap<number, AiCellTone> | undefined;
    const boldAt = (bold: boolean, toned: Tones, c: number) => bold || (toned?.has(c) ? TONE_LOOK[toned.get(c)!].bold : false);
    const wrap = (cells: readonly string[], bold: boolean, toned?: Tones) =>
      s.header.map((_, c) => wrapText(cells[c] ?? "", widths[c] - 2 * pad, (t) => pen.width(t, type.size, boldAt(bold, toned, c)), PDF_CELL_LINES));
    const heightOf = (lines: string[][]) => Math.max(1, ...lines.map((l) => l.length)) * lineH + 2 * type.padY;
    const cells = (lines: string[][], top: number, bold: boolean, color: string, label?: number, toned?: Tones) =>
      lines.forEach((ls, c) =>
        ls.forEach((l, i) => pen.line(
          l, xs[c] + pad, top + type.padY + i * lineH + type.size * 0.95, widths[c] - 2 * pad,
          s.centered ? "center" : numeric[c] && c !== label ? "right" : "start", type.size, boldAt(bold, toned, c), toned?.has(c) ? TONE_LOOK[toned.get(c)!].ink : color,
        )));

    const headLines = wrap(s.header, true);
    const headRowH = heightOf(headLines);
    const bands = (s.bands ?? []).filter((b) => b.from < s.header.length);
    const bandRowH = lineH + 2 * type.padY + BAND_BAR;
    const tableHead = () => {
      if (bands.length > 0) {
        for (const b of bands) {
          const x = xs[b.from];
          const w = widths.slice(b.from, b.from + b.span).reduce((a, v) => a + v, 0);
          // a hair of white at its sides parts it from the band beside it
          doc.rect(x + 0.75, y, w - 1.5, bandRowH).fill(BAND_FILL);
          doc.rect(x + 0.75, y, w - 1.5, BAND_BAR).fill(b.color);
          const base = y + BAND_BAR + type.padY + type.size * 0.95;
          const room = w - 2 * pad;
          const shortW = b.short ? pen.width(`${b.short} `, type.size, true) : 0;
          const labelW = pen.width(b.label, type.size, false);
          if (b.short && shortW + labelW <= room) {
            // the short name in bold, then the label, the two centred as one
            const at = x + pad + (room - shortW - labelW) / 2;
            pen.line(b.short, at, base, shortW, "left", type.size, true, b.color);
            pen.line(b.label, at + shortW, base, labelW, "left", type.size, false, b.color);
          } else {
            const text = b.short && pen.width(b.label, type.size, true) > room ? b.short : b.label;
            pen.line(wrapText(text, room, (t) => pen.width(t, type.size, true), 1)[0] ?? "", x + pad, base, room, "center", type.size, true, b.color);
          }
        }
        y += bandRowH;
      }
      doc.rect(SIDE, y, availW, headRowH).fill(BRAND);
      cells(headLines, y, true, WHITE);
      y += headRowH;
    };
    const headH = headRowH + (bands.length > 0 ? bandRowH : 0);
    const newPage = () => {
      doc.addPage(paper);
      y = TOP;
    };

    // a sheet's name is never left alone at the foot of a page
    const nameH = many ? 11 * 1.3 + 1.5 * MM : 0;
    if (y + nameH + headH + lineH + 2 * type.padY > bottom) newPage();
    if (many) {
      const nameW = pen.width(s.name, 11, true);
      pen.line(s.name, SIDE, y + 11, availW, "left", 11, true, INK);
      pen.line(`${s.count.toLocaleString("en-US")} rows`, SIDE + nameW + 6, y + 11, availW - nameW - 6, "left", 8.5, false, MUTED_INK);
      y += nameH;
    }
    tableHead();

    s.rows.forEach((r, n) => {
      const toned = tones.get(n);
      const lines = wrap(r, false, toned);
      const h = heightOf(lines);
      if (y + h > bottom) {
        newPage();
        tableHead();
      } else if (n > 0) {
        doc.moveTo(SIDE, y).lineTo(SIDE + availW, y).lineWidth(0.5).strokeColor(BORDER).stroke();
      }
      // a toned cell is filled, under its text
      toned?.forEach((tone, c) => {
        const fill = TONE_LOOK[tone].fill;
        if (fill && c < widths.length) doc.rect(xs[c], y, widths[c], h).fill(fill);
      });
      cells(lines, y, false, INK, undefined, toned);
      y += h;
    });
    if (s.rows.length === 0 && !s.foot) {
      pen.line("No rows", SIDE + pad, y + type.padY + type.size * 0.95, availW, "left", type.size, false, MUTED_INK);
      y += lineH + 2 * type.padY;
    }
    if (s.foot) {
      const lines = wrap(s.foot, true);
      const h = heightOf(lines);
      if (y + h > bottom) {
        newPage();
        tableHead();
      }
      doc.rect(SIDE, y, availW, h).fill(BAND_FILL);
      doc.moveTo(SIDE, y).lineTo(SIDE + availW, y).lineWidth(0.8).strokeColor(BORDER_STRONG).stroke();
      cells(lines, y, true, INK, s.foot.indexOf(TOTAL_LABEL));
      y += h;
    }
    doc.moveTo(SIDE, y).lineTo(SIDE + availW, y).lineWidth(0.5).strokeColor(BORDER_STRONG).stroke();
    y += 5 * MM;
  }

  // ---- every page's foot: the company art, and the page's number when there are several
  const pages = doc.bufferedPageRange();
  for (let p = 0; p < pages.count; p++) {
    doc.switchToPage(pages.start + p);
    SVGtoPDF(doc, brandArt().banner, 0, pageH - bannerH, { width: pageW, height: bannerH, preserveAspectRatio: "xMidYMax slice" });
    if (pages.count > 1) pen.line(`Page ${p + 1} of ${pages.count}`, SIDE, pageH - bannerH - 1.5 * MM, availW, "right", 7, false, MUTED_INK);
  }
  doc.end();
  await done;
  const all = Buffer.concat(chunks);
  const out = new Uint8Array(all.length);
  out.set(all);
  return out;
}

/** The width each column's text takes on one line, padded — the header's and
 *  the first rows', no wider than the type's widest column. */
function naturalWidths(pen: Pen, s: ReportSheet, t: Type): number[] {
  const rows = s.rows.slice(0, MEASURED_ROWS);
  const widths = s.header.map((h, c) => {
    let w = pen.width(h, t.size, true);
    for (const r of rows) if (r[c]) w = Math.max(w, pen.width(r[c], t.size, false));
    if (s.foot?.[c]) w = Math.max(w, pen.width(s.foot[c], t.size, true));
    return Math.min(w + 2 * t.padX + 1, t.max);
  });
  // a band's label fits over its columns: they share what it lacks
  for (const b of s.bands ?? []) {
    const under = widths.slice(b.from, b.from + b.span);
    if (under.length === 0) continue;
    const lack = pen.width(`${b.short ? `${b.short} ` : ""}${b.label}`, t.size, true) + 2 * t.padX + 2 - under.reduce((a, w) => a + w, 0);
    if (lack > 0) for (let c = b.from; c < b.from + under.length; c++) widths[c] += lack / under.length;
  }
  return widths;
}

interface Pen {
  width(text: string, size: number, bold: boolean): number;
  /** One line of text on its baseline, in a box `width` wide from `x`:
   *  "start" is the side its language starts from. */
  line(text: string, x: number, baseline: number, width: number, align: "left" | "right" | "center" | "start", size: number, bold: boolean, color: string): void;
}

/** Text on a document: measured and drawn piece by piece, each in the face
 *  that has its letters. */
function penOf(doc: PDFKit.PDFDocument): Pen {
  for (const f of Object.keys(FONT_FILES) as Face[]) doc.registerFont(f, fontPath(f));
  // a character neither face has (an emoji, another script) is left out, not drawn as an empty box
  const glyphs = { latin: glyphTest(doc, "latin"), arabic: glyphTest(doc, "arabic") };
  const known = new Map<string, boolean>();
  const has = (ch: string) => {
    let k = known.get(ch);
    if (k === undefined) known.set(ch, (k = (isArabicChar(ch) ? glyphs.arabic : glyphs.latin)(ch.codePointAt(0)!)));
    return k;
  };
  const drawable = (text: string) => (PLAIN_RE.test(text) ? text : Array.from(text).filter(has).join(""));
  const widths = new Map<string, number>();
  const face = (arabic: boolean, bold: boolean): Face => (arabic ? (bold ? "arabicBold" : "arabic") : bold ? "latinBold" : "latin");
  const pieceWidth = (text: string, arabic: boolean, size: number, bold: boolean) => doc.font(face(arabic, bold)).fontSize(size).widthOfString(text);
  const width = (raw: string, size: number, bold: boolean) => {
    const text = drawable(raw);
    const key = `${bold ? "b" : "r"}${size}|${text}`;
    let w = widths.get(key);
    if (w === undefined) {
      w = visualPieces(text).pieces.reduce((a, p) => a + pieceWidth(p.text, p.arabic, size, bold), 0);
      if (widths.size > 20000) widths.clear();
      widths.set(key, w);
    }
    return w;
  };
  return {
    width,
    line(raw, x, baseline, boxW, align, size, bold, color) {
      const text = drawable(raw);
      const { pieces, rtl } = visualPieces(text);
      if (pieces.length === 0) return;
      const right = align === "right" || (align === "start" && rtl);
      let at = align === "center" ? x + Math.max(0, boxW - width(text, size, bold)) / 2 : right ? x + boxW - width(text, size, bold) : x;
      doc.fillColor(color);
      for (const p of pieces) {
        doc.font(face(p.arabic, bold)).fontSize(size).text(p.text, at, baseline, { lineBreak: false, baseline: "alphabetic" });
        at += pieceWidth(p.text, p.arabic, size, bold);
      }
    },
  };
}

/** Text every face draws: plain ASCII. */
const PLAIN_RE = /^[\x20-\x7E]*$/;

/** Whether a face has a character — by the font pdfkit opened for it; when
 *  that cannot be asked, every character is taken as drawn. */
function glyphTest(doc: PDFKit.PDFDocument, face: Face): (codePoint: number) => boolean {
  doc.font(face);
  const font = (doc as unknown as { _font?: { font?: { hasGlyphForCodePoint?: (cp: number) => boolean } } })._font?.font;
  return (cp) => cp <= 0x20 || (font?.hasGlyphForCodePoint ? font.hasGlyphForCodePoint(cp) : true);
}
