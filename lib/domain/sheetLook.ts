// The look of an Excel file the person gave as a model ("make it like this
// one"): its title lines, the header's colours and fonts, each column's
// width, number format and cell style, the banding, the frozen panes and the
// print direction — laid over a sheet the app writes (lib/excel/workbook.ts).
// Pure: the shape, and which of its columns a sheet's column takes.

/** One cell's style, as the writer lays it on. Colours are ARGB ("FF1A8150"). */
export interface CellLook {
  fill?: string;
  ink?: string;
  bold?: boolean;
  italic?: boolean;
  size?: number;
  font?: string;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  wrap?: boolean;
  /** A border all round the cell, and its colour. */
  border?: "thin" | "medium";
  borderInk?: string;
  numFmt?: string;
}

export interface LookColumn {
  /** Its heading in the model. */
  name: string;
  width?: number;
  header: CellLook;
  body: CellLook;
}

export interface SheetLook {
  /** Where it was read from — "October plan.xlsx". */
  from: string;
  /** The model's title lines: the row each is on, its text and style. */
  titles: { row: number; text: string; cell: CellLook }[];
  /** The row its headings are on (1-based). */
  headerRow: number;
  headerHeight?: number;
  columns: LookColumn[];
  /** Every other row's fill, when the model bands its rows. */
  band?: string;
  frozen: boolean;
  freezeColumns: number;
  filter: boolean;
  landscape?: boolean;
  /** A right-to-left sheet (an Arabic one). */
  rtl?: boolean;
}

/** The model's column a sheet's column takes its style from: the one headed
 *  the same (case and spaces aside), else the one in its place, else the
 *  model's last — a sheet wider than its model keeps one look. */
export function lookColumnOf(look: SheetLook, name: string, index: number): LookColumn {
  const key = name.trim().toLowerCase();
  return look.columns.find((c) => c.name.trim().toLowerCase() === key) ?? look.columns[Math.min(index, look.columns.length - 1)];
}
