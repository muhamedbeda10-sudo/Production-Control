// The look of an Excel file the person gave as a model ("make it like this
// one"): its title lines, the header's colours and fonts, each column's
// width, number format and cell style, the banding, the frozen panes and the
// print direction — read off the model once (lib/server/ai/look.ts) and laid
// over any sheet the assistant makes after (lib/excel/workbook.ts), in the
// chat or kept with a saved report. Pure: the shape, its limits, a kept look
// read back, and which of its columns a sheet's column takes.

export const LOOK_LIMITS = {
  /** The model file's size — a look needs its header and a row or two, not its data. */
  bytes: 2 * 1024 * 1024,
  columns: 150,
  /** Title lines over the table, and the furthest row the header may be on. */
  titles: 4,
  headerRow: 12,
  text: 200,
} as const;

/** Office's default theme colours, by the index a cell names (light 1, dark 1, light 2, dark 2, accents 1–6). */
export const THEME_COLORS: readonly string[] = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47"];

/** A theme colour ("4472C4") lightened (tint > 0) or darkened (tint < 0), as Excel does. */
export function tinted(hex: string, tint: number): string {
  const ch = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    const t = tint < 0 ? v * (1 + tint) : v + (255 - v) * tint;
    return Math.round(Math.max(0, Math.min(255, t))).toString(16).padStart(2, "0").toUpperCase();
  };
  return ch(0) + ch(2) + ch(4);
}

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

const ARGB = /^[0-9A-F]{8}$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A cell's style read back: only what the writer knows, each value checked. */
function readCell(raw: unknown): CellLook {
  if (!isObj(raw)) return {};
  const color = (v: unknown) => (typeof v === "string" && ARGB.test(v) ? v : undefined);
  const one = <T extends string>(v: unknown, of: readonly T[]) => (of.includes(v as T) ? (v as T) : undefined);
  const out: CellLook = {
    fill: color(raw.fill), ink: color(raw.ink), borderInk: color(raw.borderInk),
    bold: raw.bold === true || undefined, italic: raw.italic === true || undefined, wrap: raw.wrap === true || undefined,
    size: typeof raw.size === "number" && raw.size >= 6 && raw.size <= 36 ? raw.size : undefined,
    font: typeof raw.font === "string" && raw.font.length <= 60 ? raw.font : undefined,
    align: one(raw.align, ["left", "center", "right"] as const), valign: one(raw.valign, ["top", "middle", "bottom"] as const),
    border: one(raw.border, ["thin", "medium"] as const),
    numFmt: typeof raw.numFmt === "string" && raw.numFmt.length <= 60 ? raw.numFmt : undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as CellLook;
}

/** A kept look read back (a saved report's, a chat's) — null when it is not one. */
export function readLook(raw: unknown): SheetLook | null {
  if (!isObj(raw) || !Array.isArray(raw.columns) || raw.columns.length === 0 || raw.columns.length > LOOK_LIMITS.columns) return null;
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, LOOK_LIMITS.text) : "");
  const columns: LookColumn[] = [];
  for (const c of raw.columns) {
    if (!isObj(c)) return null;
    columns.push({ name: text(c.name), ...(typeof c.width === "number" && c.width > 0 && c.width <= 120 ? { width: c.width } : {}), header: readCell(c.header), body: readCell(c.body) });
  }
  const headerRow = typeof raw.headerRow === "number" && Number.isInteger(raw.headerRow) && raw.headerRow >= 1 && raw.headerRow <= LOOK_LIMITS.headerRow ? raw.headerRow : 1;
  const titles = (Array.isArray(raw.titles) ? raw.titles : [])
    .filter(isObj)
    .map((t) => ({ row: Number(t.row), text: text(t.text), cell: readCell(t.cell) }))
    .filter((t) => Number.isInteger(t.row) && t.row >= 1 && t.row < headerRow && t.text)
    .sort((a, b) => a.row - b.row)
    .slice(0, LOOK_LIMITS.titles);
  return {
    from: text(raw.from),
    titles,
    headerRow,
    ...(typeof raw.headerHeight === "number" && raw.headerHeight > 0 && raw.headerHeight <= 200 ? { headerHeight: raw.headerHeight } : {}),
    columns,
    ...(typeof raw.band === "string" && ARGB.test(raw.band) ? { band: raw.band } : {}),
    frozen: raw.frozen === true,
    freezeColumns: typeof raw.freezeColumns === "number" ? Math.max(0, Math.min(5, Math.trunc(raw.freezeColumns))) : 0,
    filter: raw.filter === true,
    ...(typeof raw.landscape === "boolean" ? { landscape: raw.landscape } : {}),
    ...(raw.rtl === true ? { rtl: true } : {}),
  };
}

/** The model's column a sheet's column takes its style from: the one headed
 *  the same (case and spaces aside), else the one in its place, else the
 *  model's last — a sheet wider than its model keeps one look. */
export function lookColumnOf(look: SheetLook, name: string, index: number): LookColumn {
  const key = name.trim().toLowerCase();
  return look.columns.find((c) => c.name.trim().toLowerCase() === key) ?? look.columns[Math.min(index, look.columns.length - 1)];
}

/** What a result says of a look: where it is from and the headings it was made for. */
export function lookNote(look: SheetLook): string {
  return `the look of "${look.from}" — its headings, in order: ${look.columns.map((c) => c.name || "(blank)").join(", ")}`;
}
