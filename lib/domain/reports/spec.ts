// A report on Reports (ADR 0107, #802): a definition stored as data, never code. It names its filters, its pages, the
// sections of a page and the blocks of a section; each block reads one report source (lib/domain/reports/sources.ts)
// through a query the runner (run.ts) filters, groups, aggregates and sorts. The screen, the Excel file and the API's
// run all read the runner's view, so what is seen is what is exported. A definition is checked by `checkReportSpec`
// (check.ts) before it is stored and again whenever it is read: only the catalogue's names pass, no code and no SQL.

import type { ChartForm } from "./charts";
import type { ProductLine } from "@/lib/domain/lines";

export const REPORT_SPEC_V = 1 as const;

/** How a value is written: the app's one format of each (lib/domain/format.ts). */
export const FORMATS = ["text", "int", "num", "pct", "day", "hours", "sign", "line"] as const;
export type Format = (typeof FORMATS)[number];

/** A colour a value takes: by its size (a share), its sign, or a fixed tone. */
export const TONES = ["pct", "sign", "bad", "ok", "warn", "muted", "status", "level"] as const;
export type Tone = (typeof TONES)[number];

/** Where a page, a section, a block or a table's column shows (#943): the screen only (and its print, the PDF) or the
 *  Excel file only; both when none. Two blocks, one each, give the screen and the file a different content or layout. */
export const OUTPUTS = ["screen", "excel"] as const;
export type Output = (typeof OUTPUTS)[number];

/** The filters a report may offer, each in the address. */
export const FILTER_KINDS = ["day", "period", "shift", "planMonth", "line", "field"] as const;
export type FilterKind = (typeof FILTER_KINDS)[number];
/** A period filter's starting choice: one of the date filter's quick picks (lib/domain/dateSlicer.ts). */
/** A period filter's default that opens on the newest recorded day alone (#1212: the Production report by period). */
export const NEWEST_DAY = "newest";
export const PERIOD_DEFAULTS = ["today", "yesterday", "last7", "thisWeek", "lastWeek", "last14", "thisMonth", "lastMonth", "last30"] as const;
/** A filter of the report's bar. Kind `field` (#828) = a slicer on any field: its choices are that field's values in
 *  `source`'s rows, its pick narrows every block whose rows hold the field (screen and Excel); in the address as `param`
 *  (the field's name when none). */
export interface FilterSpec { kind: FilterKind; label?: string; default?: string; field?: string; source?: string; param?: string }

export const CONDITION_OPS = ["eq", "ne", "in", "notIn", "gt", "gte", "lt", "lte", "empty", "notEmpty", "contains"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];
export interface Condition { field: string; op: ConditionOp; value?: string | number | boolean | (string | number)[] }

export const AGGS = ["sum", "count", "distinct", "avg", "min", "max", "first", "last", "ratio"] as const;
export type Agg = (typeof AGGS)[number];
/** One figure of a grouped query: an aggregate of a field, or `of` ÷ `to` (two measures of the same query). */
/** A measure; format = how its figure shows (else a count / distinct int, a ratio pct, the rest its field's), #1220. */
export interface Measure { id: string; agg: Agg; field?: string; of?: string; to?: string; label?: string; format?: Format }

export interface Sort { by: string; desc?: boolean }
export interface Query {
  source: string;
  where?: Condition[];
  /** The days ending on the filter's last day (a chart of the last 7 days on a one-day report); `"month"` = its month
   *  from the first day to that day (month to date, #900). */
  window?: number | "month";
  groupBy?: string[];
  measures?: Measure[];
  sort?: Sort[];
  limit?: number;
  /** Set by the runner only, never by a definition: the same query read for the recorded day (or the period of the same
   *  length) this many before (a tile's compare, #828). */
  offset?: number;
}

/** Where a figure leads: one of the app's screens by name (lib/domain/reports/links.ts), or a page of a report (a drill).
 *  Every other key is a parameter, a text with {field} and {$filter} slots filled from the row and the report's filters. */
export interface LinkSpec { screen: string; [param: string]: string }

export interface ColumnSpec {
  field: string;
  label?: string;
  format?: Format;
  tone?: Tone;
  /** A badge per value (status words): value → tone. */
  badge?: Record<string, "success" | "warning" | "danger" | "info" | "neutral">;
  link?: LinkSpec;
  /** A tapped cell sets this slicer (a field filter's param) to its value for the whole report (#832); in place of `link`. */
  pick?: string;
  /** A smaller line under the value (a template). */
  sub?: string;
  /** Its width in the Excel file, in characters (else measured from its values). */
  width?: number;
  /** What an empty value reads instead of "—" (a template: "{onTimeText}"). */
  empty?: string;
  hint?: string;
  /** A small bar under a share (a pct column). */
  meter?: boolean;
  /** Left out of the Excel file (a link-only column); the same as `show: "screen"`. */
  screenOnly?: boolean;
  /** Where it shows (#943): the screen or the Excel file only. */
  show?: Output;
  /** A heading over this column and the next ones of the same group (the Plan Tracker's stage over its parts). */
  group?: string;
  /** How its cells are coloured beyond its tone (#828): judged by the runner, drawn by the screen and Excel's own
   *  conditional formats. */
  rules?: CellRule[];
  /** Its cells' own look in the Excel file (#999): fill, font, alignment, border. */
  xl?: XlStyle;
  /** Folded in the Excel file when it opens (#1438): the + over the columns shows it; the screen shows it as ever. */
  folded?: boolean;
  /** A dot for each one of these number fields' count, in its colour (who came, who was absent), in place of the figure
   *  (#1343, the screen only: the file writes the field's figure). */
  dots?: { field: string; accent: Accent }[];
  /** The small drawing before its words: of the component, the line or the machine they name; none = no drawing. Without
   *  it a component's column draws its own (#1373, the screen only). */
  sign?: ColumnSign;
}
export const COLUMN_SIGNS = ["component", "line", "machine", "none"] as const;
export type ColumnSign = (typeof COLUMN_SIGNS)[number];

/** A colour of the Excel file's own keys (#999): one of the look's accents, or any colour as #RRGGBB. The screen keeps
 *  the design system's colours, so a free colour is for the file only. */
export type XlColor = Accent | `#${string}`;
export const XL_ALIGNS = ["left", "center", "right"] as const;
export const XL_VALIGNS = ["top", "middle", "bottom"] as const;
export const XL_BORDERS = ["none", "thin", "medium", "thick", "dashed", "double"] as const;
/** A cell's look in the Excel file (#999). */
export interface XlStyle {
  fill?: XlColor; color?: XlColor; bold?: boolean; italic?: boolean; underline?: boolean; size?: number;
  align?: (typeof XL_ALIGNS)[number]; wrap?: boolean; border?: (typeof XL_BORDERS)[number]; borderColor?: XlColor;
}

/** A column's colouring rule: a bar of the cell's size in its column, a colour scale low → high, an arrow / light icon by
 *  its third of the column, or a colour when the cell meets a condition. */
export const RULE_KINDS = ["bar", "scale", "icons", "when", "top"] as const;
export const ICON_SETS = ["arrows", "lights", "flags"] as const;
export type CellRule =
  /** `show: "screen"` = drawn on the screen only, the Excel file as it was (#1343). */
  | { kind: "bar"; accent?: Accent; show?: "screen" }
  | { kind: "scale"; low?: Accent; high?: Accent }
  | { kind: "icons"; set?: (typeof ICON_SETS)[number]; reverse?: boolean }
  | { kind: "when"; op: ConditionOp; value?: string | number | (string | number)[]; accent: Accent; field?: string }
  /** The n highest (lowest when `bottom`) cells of the range, or the n % of them when `percent` (#999). */
  | { kind: "top"; n?: number; bottom?: boolean; percent?: boolean; accent: Accent }

/** One of a pivot's values (#900): its field and heading, and its own cells' look as a column's (#1097, Beda 16-12: a
 *  component's Late coloured by how late, its Waiting on a badge): badge, Excel width, colouring rules, Excel look. */
export type PivotValue = { field: string; label: string } & Pick<ColumnSpec, "badge" | "width" | "rules" | "xl">;

export interface TableFilterSpec { field: string; label?: string; param?: string }

export interface TableBlock {
  kind: "table"; id?: string; title?: string; query: Query; columns: ColumnSpec[];
  /** Rows × columns of one value: rows by `rows`, a column per value of `cols` (in the order met), `value` in the cells. */
  pivot?: { rows: string[]; cols: string; value: string; format?: Format; formatField?: string; tone?: Tone; sub?: string; meter?: boolean; link?: LinkSpec; colLabel?: string;
    /** Fields of the row shown after the value columns (its group's first row: a department's target and achievement), drawn as `columns` name them. */
    after?: string[];
    /** The same, shown between the row fields and the value columns (#1440: an order's quantity and what is left of it, before its stages). */
    before?: string[];
    /** Colouring rules over all the value cells as one range: a scale makes a heat map (#832). */
    rules?: CellRule[];
    /** A heading over the value columns that share this field's value (#900: a plan's component over its stages). */
    group?: string;
    /** Several values, a group of columns each, in this order (#900: MO Items' Today and Done to date); `value` is the first. */
    values?: PivotValue[];
    /** With `values`: each column value a group holding the values side by side (#1083: a component's Due / Late / QTY),
     *  each value in its own field's format; else each value a group holding the column values. */
    nest?: boolean;
    /** A column after the values with each row's total over its number cells, under this heading (#1094); in Excel a SUM over the row. */
    rowTotal?: string;
    /** A Trend column after the values: Excel's own sparkline across each row's value cells (#999; the file only). */
    spark?: SparkSpec };
  /** A Total row: the sum of the named number columns (all number columns when true). */
  total?: boolean | string[];
  /** The fields the search box looks in (the address's ?q=, or `searchParam`). */
  search?: string[];
  searchParam?: string;
  /** A filter per field, its choices the values the rows hold. */
  filters?: TableFilterSpec[];
  /** The input a table's rows may carry: a Delayed MO's delay note (right report.delays, ADR 0101's rule), or a row of the
   *  Fast Action Meeting sheet (#1443). */
  rowAction?: RowAction;
  /** Rows shown before "more" (the screen); the Excel file holds them all. */
  pageSize?: number;
  /** Its rows' height: compact, or comfortable (the default). */
  density?: "compact" | "comfortable";
  /** One table per value of this field, its value as the table's title (the Sources page's blocks). */
  splitBy?: string;
  empty?: string;
  /** Rows grouped under a heading row per value of `by` that folds (the screen; Excel's outline): its subtotals when
   *  `total`, open at first when `open`; every other group's rows tinted when `band` (#1051: a BoM a coloured block). */
  groupRows?: { by: string; open?: boolean; total?: boolean; band?: boolean };
  /** A filter over every text column (the screen) and Excel's AutoFilter on its head. */
  columnFilters?: boolean;
  tab?: string;
}

/** The icons a tile may carry (the screen's own set). */
/** A colour a definition may give a section, a tile or a chart's series: the design system's own (screen) and the look's
 *  (Excel). `line` = the line the block is drawn for (a chart per line, a tile of a line). */
export const ACCENTS = ["brand", "TR", "LV", "MB", "line", "ok", "warn", "bad", "info", "neutral"] as const;
export type Accent = (typeof ACCENTS)[number];

export const TILE_ICONS = ["Cutting", "Bending", "Welding", "Painting", "machines", "stops", "people", "truck", "alert", "orders", "quality", "target", "clock"] as const;
export type TileIcon = (typeof TILE_ICONS)[number];

export interface TileSpec {
  label: string; icon?: TileIcon; query: Query; value: string; format?: Format; tone?: Tone;
  sub?: string; alert?: { when: string; text: string }; link?: LinkSpec; hint?: string;
  /** Its colour bar. */
  accent?: Accent;
  /** Its change against the recorded day before (offset -1) or the period of the same length before, an arrow coloured
   *  by the way that is better (#828). */
  compare?: { offset?: number; label?: string; better?: "up" | "down" };
  /** A small line of the same figure over its last `points` days (or periods), oldest first, ending on this one (#832). */
  spark?: { points?: number; accent?: Accent };
}
/** Tiles: one joined strip (the default) or separate cards. */
export interface TilesBlock { kind: "tiles"; items: TileSpec[]; style?: "strip" | "cards"; tab?: string }

export interface CardsBlock {
  kind: "cards"; query: Query; title: string; sub?: string; icon?: "line"; link?: LinkSpec;
  badge?: { text: string; when?: string; link?: LinkSpec; hint?: string };
  stats?: { label: string; value: string; format?: Format; tone?: Tone; link?: LinkSpec; hint?: string }[];
  meters?: { label: string; value: string; link?: LinkSpec; hint?: string }[];
  notes?: string[];
  links?: { text: string; link: LinkSpec; when?: string }[];
  tab?: string;
}

export interface MetersBlock {
  kind: "meters"; query: Query; label: string; value: string; text?: string; sub?: string; link?: LinkSpec; tone?: Tone; tab?: string;
  /** A card per value of this field, its shares standing side by side as columns that fill up (#1343, the screen). */
  each?: string;
}

/** An Excel sparkline (#999): a line, columns, or win / loss, in a colour. */
export const SPARK_KINDS = ["line", "column", "winloss"] as const;
export interface SparkSpec { kind?: (typeof SPARK_KINDS)[number]; color?: XlColor; label?: string; markers?: boolean }

export interface ChartBlock {
  kind: "chart"; id?: string; title?: string; form: ChartForm; query: Query;
  /** The category (bars' axis, a slice's name, a heatmap's column, a gantt's row). */
  x: string;
  /** The values drawn: measures or fields of the query's rows. */
  y: string[];
  /** Split the first value into one series per value of this field (a heatmap's rows). */
  series?: string;
  /** One small chart per value of this field (the Dashboard's last 7 days, one per line). */
  each?: string;
  /** A dashed line each: a fixed value, a row field's value, or avg = the mean over x of the summed first y (each small chart its own, #1220). */
  targets?: { value?: number; field?: string; avg?: true; label: string }[];
  stacked?: boolean | "percent"; horizontal?: boolean; labels?: boolean; curve?: "smooth" | "linear" | "step";
  unit?: string; height?: number;
  /** The series' colours, in order (else the chart palette's). */
  colors?: Accent[];
  /** A tapped category opens this (the day's papers). */
  link?: LinkSpec;
  /** A tapped category sets this slicer (a field filter's param) to it for the whole report, a second tap clears it
   *  (cross-filtering, #832); in place of `link`. */
  pick?: string;
  empty?: string;
  /** Its size in the Excel file, in columns and rows (#999). */
  xl?: { cols?: number; rows?: number };
  tab?: string;
}

/** A list of short findings (the day's checks). `lead` = a template written bold before the text (its area); `badge` = the
 *  field naming each item's level (Blocked, Needs review), which `tone` colours per item (tone `level`). */
export interface NotesBlock { kind: "notes"; query: Query; text: string; lead?: string; badge?: string; tone?: Tone; link?: LinkSpec; empty?: string;
  /** How many show on the screen before "Show … more" (5). */
  shown?: number; tab?: string }
/** `tab` on any block (#828): the blocks of a section that name a tab show one tab at a time (the screen), each tab's
 *  blocks under its name in the Excel file. */
export interface TextBlock { kind: "text"; text: string; tab?: string }
/** Excel's own shapes (#999, DrawingML preset names). */
export const SHAPES = ["rect", "roundRect", "ellipse", "triangle", "diamond", "rightArrow", "leftArrow", "upArrow", "downArrow", "leftRightArrow",
  "chevron", "homePlate", "star5", "ribbon2", "wedgeRectCallout", "wedgeRoundRectCallout", "flowChartProcess", "plaque", "line", "textBox"] as const;
export type ShapeKind = (typeof SHAPES)[number];
/** One shape of a drawing: where it sits on the block's grid (0-based column and row, its size in columns and rows),
 *  its fill and outline ("none" = none), its text (a template over the drawing's first row; lines by \n), and `go` = a
 *  page of the report its click opens (that page's sheet). */
export interface ShapeSpec {
  shape: ShapeKind; at: { col: number; row: number; cols: number; rows: number };
  fill?: XlColor | "none"; line?: XlColor | "none"; lineWidth?: number; shadow?: boolean; rotate?: number;
  text?: string; size?: number; bold?: boolean; italic?: boolean; color?: XlColor;
  align?: (typeof XL_ALIGNS)[number]; valign?: (typeof XL_VALIGNS)[number]; go?: string;
}
/** Shapes and text boxes drawn over the cells (#999): the Excel file only (the screen shows none). `rows` = the rows it
 *  takes on the sheet; `query` = where its texts' slots read (its first row). */
export interface DrawingBlock { kind: "drawing"; id?: string; title?: string; query?: Query; rows: number; items: ShapeSpec[]; tab?: string }
/** One search over the whole report (#900): the screen's box sets the address's `q`, which every table with `search`
 *  fields reads; the Excel file's sheet takes a word and lists, page by page, the rows that hold it (each a link). */
export interface SearchBlock { kind: "search"; title?: string; tab?: string }

/** A level of a tree: its nodes are the rows grouped by `by` under their parent node (#828, the BoM map's look): a title
 *  and a line under it (templates over the node's first row), a badge (a field's value), the node's colour by `tone` over the badge field (else `by`), up to three
 *  figures (a field summed over the node's rows) and a link. */
export interface TreeLevel {
  by: string; title?: string; sub?: string; badge?: string; tone?: Tone; link?: LinkSpec;
  stats?: { label: string; value: string; format?: Format }[];
}
/** Nodes of nodes, each level folding (the screen) or one outline level (Excel): an order → its components → its parts. */
export interface TreeBlock { kind: "tree"; id?: string; title?: string; query: Query; levels: TreeLevel[];
  /** How many levels show open at first (1: the first level's children shown). */
  open?: number; empty?: string; tab?: string }

export type Block = (TableBlock | TilesBlock | CardsBlock | MetersBlock | ChartBlock | NotesBlock | TextBlock | TreeBlock | SearchBlock | DrawingBlock) & { show?: Output };
export const BLOCK_KINDS = ["table", "tiles", "cards", "meters", "chart", "notes", "text", "tree", "search", "drawing"] as const;

/** A page's part: a heading over its blocks. `span` = its width in fifths of the page (5, the whole width, when none: two
 *  sections of 3 and 2 stand side by side); `cols` = its blocks side by side (1 to 3; a chart per line is one each). */
export interface SectionSpec { id?: string; title?: string; note?: string; span?: number; cols?: number;
  /** Drawn inside a card of its own (screen). */
  frame?: boolean;
  /** A colour bar before its heading (screen and Excel). */
  accent?: Accent;
  show?: Output;
  blocks: Block[] }
/** A page's sheet in the Excel file (#948): the screen ignores it. `into` = another page's id: this page's sections are
 *  written on that page's sheet, after its own (several pages, one sheet); `order` = the sheet's place in the file
 *  (lower first; else the page's place, one that names its order first); `freeze` = the rows from the top (2 = the title band, the default; 0 = none)
 *  and the columns from the left kept in view; `color` = its tab's colour (RRGGBB); `hidden` = the file holds the sheet with its tab hidden (Excel's
 *  Unhide shows it), and nothing in the file leads into it (#1440). */
export interface SheetSpec { name?: string; into?: string; order?: number; color?: string; hidden?: boolean; freeze?: { rows?: number; cols?: number }; print?: PrintSpec }

export const PAPERS = ["A4", "A3", "letter"] as const;
/** A sheet's print (#948): its paper and way round, how many pages wide / tall it is fitted to (0 = not fitted that
 *  way), and its header / footer: up to three parts "left | centre | right", each a text with {title} {sheet} {date}
 *  {page} {pages}. */
export interface PrintSpec { paper?: (typeof PAPERS)[number]; orientation?: "landscape" | "portrait"; fitWide?: number; fitTall?: number; header?: string; footer?: string }
/** A cell group a protected file leaves open (#948): the Data sheet's values, the search box, the period cells. */
export const OPEN_CELLS = ["data", "search", "period"] as const;
export const DATE_FORMATS = ["yyyy-mm-dd", "dd-mm-yyyy"] as const;
export interface PageSpec { id: string; title: string; show?: Output;
  /** Its tab stands last on the screen (#1254: the Search page); the Excel file keeps the definition's order. */
  screenLast?: boolean;
  sheet?: SheetSpec; sections: SectionSpec[] }

/** How the Excel file is walked (#948): `index` = the name of a first sheet listing every sheet as a link (none = no
 *  index), `back` = a "◂ index" link on every sheet back to it (on when there is an index). */
export interface ExcelNav {
  index?: string; back?: boolean;
  /** Every sheet's print, unless its page's sheet names its own. */
  print?: PrintSpec;
  /** From / To cells on the index sheet: every figure over a period source counts only the days between them (#948). */
  period?: boolean;
  /** A Shift cell (Day + Night / Day / Night) on top of each sheet whose tables read a shift (#1099, Beda 16-12): its
   *  tables' figures follow it (the file holds the three shifts' figures). A report with a shift filter only (a period file pairs it with its Day cell, #1212). */
  shift?: boolean;
  /** The sheets locked (no password: against a slip), the groups in `edit` left open to typing. */
  protect?: { edit?: (typeof OPEN_CELLS)[number][] };
  /** The file's name: a text with {title} {day} {from} {to} {variant}, its dates written as `dateFormat`. */
  fileName?: string; dateFormat?: (typeof DATE_FORMATS)[number];
}
/** One cut of the report's file (#948: a management summary, a detailed one): its id (the address's `variant`), its
 *  name and the pages its file holds, in the report's order. */
export interface VariantSpec { id: string; name: string; pages: string[] }

/** A report's look (#823): the Excel file's font, sizes, colours and row heights; every key optional over the defaults
 *  (lib/domain/reports/look.ts). Colours are RRGGBB. */
export interface ReportLook {
  excel?: Partial<{
    font: import("./look").LookFont; size: number; titleSize: number; tileSize: number;
    brand: string; brandDark: string; headInk: string; band: string; zebra: string;
    rowHeight: number; headHeight: number; wrapAt: number; series: string[];
    /** The title and each section's heading as a dark band, white words (#900: the old report file's look). */
    bands: boolean;
    /** The one Excel theme's framing (#1103, lib/domain/reports/look.ts). */
    grid: import("./look").ExcelGrid; rule: string; heads: import("./look").ExcelHeads; accent: string; card: string; total: string;
    zero: import("./look").ExcelZero; titleAlign: import("./look").ExcelAlign;
  }> & { lines?: Partial<Record<ProductLine, string>> };
}

export interface ReportSpec {
  v: typeof REPORT_SPEC_V;
  title: string;
  /** The report's card (#953): what the report is for, who it is for, and how it is used. */
  about?: string;
  audience?: string;
  kind?: ReportKind;
  look?: ReportLook;
  excelNav?: ExcelNav;
  /** Its Excel file is this form, not its pages' sheets (#1443). */
  form?: ExcelForm;
  variants?: VariantSpec[];
  filters: FilterSpec[];
  pages: PageSpec[];
  /** Saved filter sets (#832): a named pick of the filters and slicers, one tap away beside them. */
  presets?: PresetSpec[];
  /** When its Excel file goes out by itself (#832): read by Hermes over the API, which sends it on. */
  schedules?: ScheduleSpec[];
}

/** What a table's row may take in, and the source its rows are of. */
export const ROW_ACTIONS = { delayNote: "orders", fastAction: "fastAction" } as const;
export type RowAction = keyof typeof ROW_ACTIONS;
/** A report whose Excel file is a form of its own look (#1443), filled in from its source in place of the pages' sheets. */
export const EXCEL_FORMS = ["fastAction"] as const;
export type ExcelForm = (typeof EXCEL_FORMS)[number];

/** How a report is used (#953): followed on the screen, sent as its Excel file (by Beda, by hand), or both. */
export const REPORT_KINDS = ["follow", "send", "both"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** A saved filter set: its name and what it picks (a period by its quick pick, so it moves with the days). */
export interface PresetSpec {
  name: string; period?: (typeof PERIOD_DEFAULTS)[number]; shift?: "full" | "day" | "night"; line?: ProductLine; month?: string; page?: string;
  /** Slicers by their param. */
  picks?: Record<string, string>;
}

export const SCHEDULE_EVERY = ["day", "week", "month"] as const;
export const WEEKDAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;
export const SEND_TO = ["whatsapp", "email"] as const;
/** A report's file sent by itself: every working day, week (on its weekday) or month (on its day), at a Riyadh time, for
 *  a period by its quick pick (yesterday by default), with a saved filter set's picks when named. */
export interface ScheduleSpec {
  every: (typeof SCHEDULE_EVERY)[number]; at: string; weekday?: (typeof WEEKDAYS)[number]; monthDay?: number;
  period?: (typeof PERIOD_DEFAULTS)[number]; preset?: string; to: (typeof SEND_TO)[number][]; note?: string;
  /** The file of one of the report's variants (#948). */
  variant?: string;
}

/** A stored report: its address word, its place among the tabs and its definition. */
export interface ReportDef { slug: string; title: string; position: number; spec: ReportSpec; updatedAt: string; updatedBy: string | null }

/** What a definition may hold at most: a page stays fast and its file stays light. */
export const REPORT_LIMITS = {
  pages: 20, sections: 24, blocks: 40, columns: 40, measures: 24, where: 16, groupBy: 6, tiles: 12, cardStats: 8, targets: 3,
  limit: 5000, pageSize: 500, window: 31, periodDays: 31, text: 2000, title: 80, slug: 40, specBytes: 200_000, sparkPoints: 14, presets: 12, schedules: 6, shapes: 40,
} as const;

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;
/** Words no report takes: old screens of Reports' own whose address is sent on (/reports/catalog, #953, left with #1254). */
export const RESERVED_SLUGS: readonly string[] = ["catalog"];
