// A sheet dressed as the app draws its tables — what a table block (a ```table
// in an AI answer, lib/domain/aiTableBlock.ts) and a screen's grouped head
// carry past plain rows, so the Excel file reads like the printout: the bands
// over the heads (Core Frame · Top Cover · Tank over their stages, each in its
// product's colour), each head's own short name under its band, every value
// centred under its head, a tone on a cell or a row (late in red, done in
// green), a row in bold, the Total row whatever its label. Pure: which columns
// a band covers and what a tone looks like; the writing is lib/excel/workbook.ts.

import type { AiCellTone } from "./aiTableBlock";
import { MARK_COLORS, MUTED_INK } from "./sheetStyle";

/** A band over some of a sheet's heads. */
export interface SheetBand {
  label: string;
  /** Its short name, written in bold before the label ("CF Core Frame"). */
  short?: string | null;
  /** Its colour as "#rrggbb" — a plain grey band when left out. */
  color?: string | null;
  /** The columns it covers, by their keys in the sheet's rows. */
  columns: readonly string[];
}

/** A tone on one cell of a row (column) or on the whole row (column null), or the row in bold. */
export interface SheetMark {
  /** The row's place among the sheet's rows, from 0. */
  row: number;
  column: string | null;
  tone?: AiCellTone | null;
  bold?: boolean;
}

/** What a sheet carries past its rows. */
export interface SheetDress {
  bands?: readonly SheetBand[];
  /** The head a column shows where it is not its key ("CF · FAB" reads "FAB" under its band). */
  heads?: Readonly<Record<string, string>>;
  marks?: readonly SheetMark[];
  /** Every head and value centred, text and figures alike — as every table of the app reads. */
  centered?: boolean;
  /** The last row is the Total row, whatever its label reads. */
  totalRow?: boolean;
}

/** The app's colour tokens a band is named by (app/globals.css, light theme — a workbook has no dark one). */
const TOKEN_HEX: Readonly<Record<string, string>> = {
  "prod-1": "#2a78d6", "prod-2": "#eb6834", "prod-3": "#1baf7a", "prod-4": "#eda100", "prod-5": "#e87ba4",
  "prod-6": "#008300", "prod-7": "#4a3aa7", "prod-8": "#e34948", "prod-9": "#008c9e", "prod-other": "#8a938f",
  "viz-1": "#1a8150", "viz-2": "#2a78d6", "viz-3": "#eb6834", "viz-4": "#4a3aa7",
  "viz-5": "#eda100", "viz-6": "#e87ba4", "viz-7": "#e34948", "viz-8": "#1baf7a",
  "ok-fg": MARK_COLORS.green.ink, "warn-fg": MARK_COLORS.amber.ink, "bad-fg": MARK_COLORS.red.ink, "info-fg": "#1d5aa8", muted: MUTED_INK,
};
export const TOKEN_NAMES = Object.keys(TOKEN_HEX);

/** A colour the screen names by a token ("var(--prod-3)") as "#rrggbb" — a hex as it is; null for anything else. */
export function tokenHex(css: string | null | undefined): string | null {
  const s = css?.trim().toLowerCase() ?? "";
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  const m = /^var\(--([a-z0-9-]+)\)$/.exec(s);
  return m ? TOKEN_HEX[m[1]] ?? null : null;
}

/** How a tone is drawn: the cell's fill (none for a muted one), its text, and whether in bold — the app's badges. */
export const TONE_LOOK: Readonly<Record<AiCellTone, { fill: string | null; ink: string; bold: boolean }>> = {
  ok: { ...MARK_COLORS.green, bold: true },
  warn: { ...MARK_COLORS.amber, bold: true },
  bad: { ...MARK_COLORS.red, bold: true },
  info: { ...MARK_COLORS.blue, bold: false },
  muted: { fill: null, ink: MUTED_INK, bold: false },
};

/** The tone a cell's fill is ("#rrggbb", any case, with or without the #), read back off a made file — null for any other fill. */
export function toneOfFill(fill: string | null | undefined): AiCellTone | null {
  const hex = `#${(fill ?? "").replace(/^#/, "").slice(-6).toLowerCase()}`;
  const hit = (Object.keys(TONE_LOOK) as AiCellTone[]).find((t) => TONE_LOOK[t].fill === hex);
  return hit ?? null;
}

/** A band as it lies over a sheet's columns: from one place to another (1-based, both in). */
export interface BandRun {
  from: number;
  to: number;
  band: SheetBand;
}

/** The bands over the columns as the sheet has them now: a run for each
 *  stretch of neighbouring columns under one band — a column picked out, or
 *  moved away from its band's others, splits or drops the run. A column
 *  belongs to the first band that names it; a band with no label draws none. */
export function bandRuns(columns: readonly string[], bands: readonly SheetBand[] | undefined): BandRun[] {
  if (!bands || bands.length === 0) return [];
  const of = new Map<string, SheetBand>();
  for (const b of bands) {
    if (!b.label.trim()) continue;
    for (const c of b.columns) if (!of.has(c)) of.set(c, b);
  }
  const runs: BandRun[] = [];
  columns.forEach((c, i) => {
    const band = of.get(c);
    if (!band) return;
    const last = runs[runs.length - 1];
    if (last && last.band === band && last.to === i) last.to = i + 1;
    else runs.push({ from: i + 1, to: i + 1, band });
  });
  return runs;
}

/** A row's marks: its own tone and bold, and its cells' tones by their column's place (1-based). */
export interface RowMarks {
  tone: AiCellTone | null;
  bold: boolean;
  cells: Map<number, AiCellTone>;
}

/** The marks by row, each cell's by its column's place — a mark on a column the sheet has not is left out. */
export function markPlan(columns: readonly string[], marks: readonly SheetMark[] | undefined): Map<number, RowMarks> {
  const out = new Map<number, RowMarks>();
  if (!marks) return out;
  const place = new Map(columns.map((c, i) => [c, i + 1]));
  for (const m of marks) {
    if (!Number.isInteger(m.row) || m.row < 0) continue;
    const at = m.column === null ? 0 : place.get(m.column);
    if (at === undefined) continue;
    const row = out.get(m.row) ?? { tone: null, bold: false, cells: new Map<number, AiCellTone>() };
    if (at === 0) {
      if (m.tone) row.tone = m.tone;
      if (m.bold) row.bold = true;
    } else if (m.tone) row.cells.set(at, m.tone);
    out.set(m.row, row);
  }
  return out;
}

/** Whether any mark fills a cell — the rows' bands are then laid as fills too, under them. */
export function marksFill(marks: ReadonlyMap<number, RowMarks>): boolean {
  for (const m of marks.values()) {
    if (m.tone && TONE_LOOK[m.tone].fill) return true;
    for (const t of m.cells.values()) if (TONE_LOOK[t].fill) return true;
  }
  return false;
}
