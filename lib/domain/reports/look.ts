import { isProductLine, type ProductLine } from "@/lib/domain/lines";
import type { Accent, ReportLook } from "./spec";
import { EXCEL_THEME as T } from "@/lib/domain/excelTheme";

// A report's look (Beda 15-12, #823): what its Excel file and its screen take from the definition, so a change of colour,
// font, size, row height or how many findings show is an API edit, never a release. Every value has its default here;
// the screen's colours stay the design system's (docs/design-system.md), the Excel file's are these.
// The defaults ARE the app's one Excel theme (lib/domain/excelTheme.ts, #1103): every
// report's file and the screens' Excel buttons (lib/excel/workbook.ts) read it, so all the app's files look as one.

/** The fonts a file may name: each on Windows and Office as installed (Poppins: the old report file's, Excel falls back where it is not installed, #900). */
export const LOOK_FONTS = ["Calibri", "Aptos", "Arial", "Segoe UI", "Tahoma", "Verdana", "Poppins"] as const;
export type LookFont = (typeof LOOK_FONTS)[number];

/** The Excel file's look, every value filled. Colours are RRGGBB. */
export interface ExcelLook {
  font: LookFont;
  /** A table cell's size; headings and tiles scale from their own. */
  size: number;
  titleSize: number;
  tileSize: number;
  /** The title band, table heads, tiles' and sections' rules. */
  brand: string;
  /** A figure that opens its rows, the tiles' labels, the band under the title. */
  brandDark: string;
  /** The table heads' words. */
  headInk: string;
  /** The band under the title and the tiles' labels. */
  band: string;
  /** Every other table row's fill; "FFFFFF" = none. */
  zebra: string;
  rowHeight: number;
  headHeight: number;
  /** A text longer than this wraps in its cell. */
  wrapAt: number;
  /** The charts' series colours, in order; a line's own colour for its small chart. */
  series: string[];
  lines: Record<ProductLine, string>;
  /** The title and the sections' headings as dark bands (brandDark, headInk words). */
  bands: boolean;
  /** How table cells are framed (#1103): "rows" = a hairline under each row only, "boxed" = a line round every cell. */
  grid: ExcelGrid;
  /** The hairline's colour. */
  rule: string;
  /** Table heads: "light" = the band's fill, brandDark words, a brand rule under them; "solid" = brand fill, headInk words. */
  heads: ExcelHeads;
  /** The dark bands' underline. */
  accent: string;
  /** A tile's card fill. */
  card: string;
  /** The Total row's fill. */
  total: string;
  /** A zero figure: "dash" = shown as –, "zero" = 0. */
  zero: ExcelZero;
  /** The title band's words. */
  titleAlign: ExcelAlign;
}

export const EXCEL_GRIDS = ["rows", "boxed"] as const;
export const EXCEL_HEADS = ["light", "solid"] as const;
export const EXCEL_ZEROS = ["dash", "zero"] as const;
export const EXCEL_ALIGNS = ["center", "left"] as const;
export type ExcelGrid = (typeof EXCEL_GRIDS)[number];
export type ExcelHeads = (typeof EXCEL_HEADS)[number];
export type ExcelZero = (typeof EXCEL_ZEROS)[number];
export type ExcelAlign = (typeof EXCEL_ALIGNS)[number];
/** The look's colour keys (RRGGBB each). */
export const LOOK_COLORS = ["brand", "brandDark", "headInk", "band", "zebra", "rule", "accent", "card", "total"] as const;

export const DEFAULT_EXCEL_LOOK: ExcelLook = {
  font: T.font, size: T.size, titleSize: 16, tileSize: 20,
  brand: T.brand, brandDark: T.brandDark, headInk: "FFFFFF", band: T.band, zebra: T.zebra,
  rowHeight: 18, headHeight: 30, wrapAt: 48,
  series: ["1A8150", "2E75B6", "EB6834", "7030A0", "EDA100", "E87BA4", "8A4A12", "00A3A3"],
  lines: { TR: "1A8150", LV: "2E75B6", MB: "7030A0" },
  bands: true,
  grid: "rows", rule: T.rule, heads: "light", accent: T.accent, card: T.card, total: T.total, zero: "dash", titleAlign: "center",
};

/** A figure's Excel number format in the look: a zero shown as – when the look asks (a format with its own sections kept). */
export function zeroFormat(look: ExcelLook, fmt: string): string {
  return look.zero === "dash" && !fmt.includes(";") ? `${fmt};-${fmt};"–"` : fmt;
}

/** The limits of each number of the look. */
export const LOOK_RANGES = {
  size: [8, 14], titleSize: [10, 28], tileSize: [10, 36], rowHeight: [12, 40], headHeight: [15, 60], wrapAt: [20, 120],
} as const satisfies Record<string, readonly [number, number]>;

/** The definition's Excel look over the defaults. */
export function excelLookOf(look: ReportLook | undefined): ExcelLook {
  const x = look?.excel ?? {};
  return { ...DEFAULT_EXCEL_LOOK, ...x, // a look that names fewer colours than the palette has takes the rest from it
    series: [...(x.series ?? []), ...DEFAULT_EXCEL_LOOK.series.slice(x.series?.length ?? 0)], lines: { ...DEFAULT_EXCEL_LOOK.lines, ...x.lines } };
}

/** The tones' own colours in the file (a level, a status): fixed, as the screen's are. */
const TONE_HEX = { ok: "1A8150", warn: "C98A00", bad: "C0392B", info: "2A78D6", neutral: "6B7280" } as const;

/** A definition's colour (a section's, a tile's, a chart series') in the file; `line` = the block's line, else the brand. */
export function accentHex(look: ExcelLook, a: Accent, line?: string): string {
  if (a === "brand") return look.brand;
  if (a === "line") return line && isProductLine(line) ? look.lines[line] : look.brand;
  if (isProductLine(a)) return look.lines[a];
  return TONE_HEX[a];
}
