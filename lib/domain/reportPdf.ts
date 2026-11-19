import bidiFactory from "bidi-js";

// A sheet the assistant made, as a PDF report (lib/pdf/report.ts draws it):
// the pure parts — how a line of text is ordered for the page when it holds
// Arabic, how it wraps in a cell, and how the columns share the page's width.

/** The most rows a PDF carries — past that, paper is the wrong medium. */
export const PDF_ROWS = 2000;

/** The most columns of a sheet a PDF carries, and the most of a cell's text
 *  that is read — a sheet someone attached can be any size. */
export const PDF_COLUMNS = 40;
export const PDF_CELL_CHARS = 400;

/** The most lines one cell takes — the rest is cut with an ellipsis. */
export const PDF_CELL_LINES = 6;

const ELLIPSIS = "…";

/** Hebrew, Arabic and their presentation forms — text that runs right to left. */
const RTL_RE = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
/** Arabic letters, marks and punctuation — what the Arabic face draws. */
const ARABIC_RUN_RE = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-ﻼ]+/g;

const FIRST_LETTER_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/;

export const hasRtl = (text: string): boolean => RTL_RE.test(text);

/** A figure as a sheet shows it: 1,234.5, -3, 45%. */
export const isNumberText = (s: string): boolean => /^-?\d[\d,]*(\.\d+)?%?$/.test(s.trim());

/** The PDF's name for a sheet's: plan.xlsx → plan.pdf. */
export function pdfNameOf(name: string): string {
  return `${name.replace(/\.(xlsx|xls|csv)$/i, "") || "report"}.pdf`;
}

/** A stretch of a line as it is drawn: left to right on the page, its own
 *  characters in reading order — an Arabic stretch is shaped and turned by
 *  the font. */
/** Whether a character is one the Arabic face draws. */
export const isArabicChar = (ch: string): boolean => ARABIC_CHAR_RE.test(ch);

export interface TextPiece {
  text: string;
  arabic: boolean;
}

let bidi: ReturnType<typeof bidiFactory> | null = null;

/** One line (no line breaks in it) as the pieces to draw from the left edge
 *  on, and whether the line itself reads right to left. A line with no
 *  right-to-left text is one piece, as written. */
export function visualPieces(line: string): { pieces: TextPiece[]; rtl: boolean } {
  if (!hasRtl(line)) return { pieces: line ? [{ text: line, arabic: false }] : [], rtl: false };
  bidi ??= bidiFactory();
  // the line reads from the side of its first letter (a mark or a figure before it decides nothing)
  const rtl = RTL_RE.test(FIRST_LETTER_RE.exec(line)?.[0] ?? "");
  const emb = bidi.getEmbeddingLevels(line, rtl ? "rtl" : "ltr");
  const { levels } = emb;
  // the characters' places in visual order (the bidi algorithm's reordering)
  const order = bidi.getReorderedIndices(line, emb);
  const mirror = bidi.getMirroredCharacter;
  // runs of one direction, left to right on the page
  const pieces: TextPiece[] = [];
  let from = 0;
  for (let v = 1; v <= order.length; v++) {
    if (v < order.length && levels[order[v]] % 2 === levels[order[from]] % 2) continue;
    const run = order.slice(from, v);
    from = v;
    if (levels[run[0]] % 2 === 0) {
      // left to right as written — Arabic digits in it still take the Arabic face
      const ltr = run.map((i) => line[i]).join("");
      let done = 0;
      for (const m of ltr.matchAll(ARABIC_RUN_RE)) {
        if (m.index > done) pieces.push({ text: ltr.slice(done, m.index), arabic: false });
        pieces.push({ text: m[0], arabic: true });
        done = m.index + m[0].length;
      }
      if (done < ltr.length) pieces.push({ text: ltr.slice(done), arabic: false });
      continue;
    }
    // a right-to-left run, back in reading order: its Arabic words go to the
    // Arabic face whole (the font joins and turns them), what lies between —
    // spaces, brackets, dashes — is turned here, a bracket as its mirror
    const logical = [...run].reverse();
    const text = logical.map((i) => line[i]).join("");
    const turned = (a: number, b: number) => logical.slice(a, b).reverse().map((i) => mirror(line[i]) ?? line[i]).join("");
    const parts: TextPiece[] = [];
    let at = 0;
    for (const m of text.matchAll(ARABIC_RUN_RE)) {
      if (m.index > at) parts.push({ text: turned(at, m.index), arabic: false });
      parts.push({ text: m[0], arabic: true });
      at = m.index + m[0].length;
    }
    if (at < text.length) parts.push({ text: turned(at, text.length), arabic: false });
    pieces.push(...parts.reverse());
  }
  return { pieces, rtl };
}

/** A cell's text as the lines it takes in `width`, by the words — a word
 *  wider than the cell is cut where it fills it. At most `maxLines`, the last
 *  ending in an ellipsis when text is left over. */
export function wrapText(text: string, width: number, measure: (s: string) => number, maxLines = PDF_CELL_LINES): string[] {
  const lines: string[] = [];
  const read = text.length > PDF_CELL_CHARS ? text.slice(0, PDF_CELL_CHARS) + ELLIPSIS : text;
  for (const para of read.split(/\r?\n/)) {
    const clean = para.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    if (measure(clean) <= width) {
      lines.push(clean);
      continue;
    }
    let line = "";
    for (let word of clean.split(" ")) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= width) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      // a word too wide for the cell alone: as many characters as fit, line by line
      while (measure(word) > width && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n)) > width) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    if (line) lines.push(line);
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && measure(last + ELLIPSIS) > width) last = last.slice(0, -1);
  kept[maxLines - 1] = last + ELLIPSIS;
  return kept;
}

/** The columns' widths across `avail`, from the widths their text would take
 *  on one line. Room to spare is shared out in proportion (the table fills
 *  the page). Too little: the widest columns give way first — they wrap —
 *  down to `min`; when even that is too wide, all shrink alike. */
export function fitColumns(natural: readonly number[], avail: number, min: number): number[] {
  if (natural.length === 0) return [];
  const want = natural.map((w) => Math.max(w, min));
  const sum = want.reduce((a, b) => a + b, 0);
  if (sum <= avail) return want.map((w) => (w * avail) / sum);
  if (min * want.length >= avail) return want.map(() => avail / want.length);
  // the cap under which the columns fit: every column wider than it is cut to it
  const sorted = [...want].sort((a, b) => a - b);
  let below = 0;
  let cap = avail / want.length;
  for (let k = 0; k < sorted.length; k++) {
    const c = (avail - below) / (sorted.length - k);
    if (c <= sorted[k]) {
      cap = c;
      break;
    }
    below += sorted[k];
  }
  return want.map((w) => Math.min(w, cap));
}
