import { isProductLine, type ProductLine } from "@/lib/domain/lines";
import type { Accent, ReportLook } from "./spec";

// A report's look (Beda 15-12, #823): what its Excel file and its screen take from the definition, so a change of colour,
// font, size, row height or how many findings show is an API edit, never a release. Every value has its default here;
// the screen's colours stay the design system's (docs/design-system.md), the Excel file's are these.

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
}

export const DEFAULT_EXCEL_LOOK: ExcelLook = {
  font: "Calibri", size: 10, titleSize: 16, tileSize: 20,
  brand: "1A8150", brandDark: "136041", headInk: "FFFFFF", band: "E3F2EA", zebra: "F9FAFB",
  rowHeight: 18, headHeight: 30, wrapAt: 48,
  series: ["1A8150", "2A78D6", "EB6834", "4A3AA7", "EDA100", "E87BA4"],
  lines: { TR: "1A8150", LV: "2A78D6", MB: "4A3AA7" },
  bands: false,
};

/** The limits of each number of the look. */
export const LOOK_RANGES = {
  size: [8, 14], titleSize: [10, 28], tileSize: [10, 36], rowHeight: [12, 40], headHeight: [15, 60], wrapAt: [20, 120],
} as const satisfies Record<string, readonly [number, number]>;

/** The definition's Excel look over the defaults. */
export function excelLookOf(look: ReportLook | undefined): ExcelLook {
  const x = look?.excel ?? {};
  return { ...DEFAULT_EXCEL_LOOK, ...x, series: x.series?.length ? x.series : DEFAULT_EXCEL_LOOK.series, lines: { ...DEFAULT_EXCEL_LOOK.lines, ...x.lines } };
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
