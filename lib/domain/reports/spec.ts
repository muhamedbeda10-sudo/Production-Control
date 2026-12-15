// A report on Reports (ADR 0107, #802): a definition stored as data, never code. It names its filters, its pages, the
// sections of a page and the blocks of a section; each block reads one report source (lib/domain/reports/sources.ts)
// through a query the runner (run.ts) filters, groups, aggregates and sorts. The screen, the Excel file and the API's
// run all read the runner's view, so what is seen is what is exported. A definition is checked by `checkReportSpec`
// (check.ts) before it is stored and again whenever it is read: only the catalogue's names pass, no code and no SQL.

import type { ChartForm } from "./charts";

export const REPORT_SPEC_V = 1 as const;

/** How a value is written: the app's one format of each (lib/domain/format.ts). */
export const FORMATS = ["text", "int", "num", "pct", "day", "hours", "sign", "line"] as const;
export type Format = (typeof FORMATS)[number];

/** A colour a value takes: by its size (a share), its sign, or a fixed tone. */
export const TONES = ["pct", "sign", "bad", "ok", "warn", "muted", "status"] as const;
export type Tone = (typeof TONES)[number];

/** The filters a report may offer, each in the address. */
export const FILTER_KINDS = ["day", "period", "shift", "planMonth", "line"] as const;
export type FilterKind = (typeof FILTER_KINDS)[number];
/** A period filter's starting choice: one of the date filter's quick picks (lib/domain/dateSlicer.ts). */
export const PERIOD_DEFAULTS = ["today", "yesterday", "last7", "thisWeek", "lastWeek", "last14", "thisMonth", "lastMonth", "last30"] as const;
export interface FilterSpec { kind: FilterKind; label?: string; default?: string }

export const CONDITION_OPS = ["eq", "ne", "in", "notIn", "gt", "gte", "lt", "lte", "empty", "notEmpty", "contains"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];
export interface Condition { field: string; op: ConditionOp; value?: string | number | boolean | (string | number)[] }

export const AGGS = ["sum", "count", "distinct", "avg", "min", "max", "first", "last", "ratio"] as const;
export type Agg = (typeof AGGS)[number];
/** One figure of a grouped query: an aggregate of a field, or `of` ÷ `to` (two measures of the same query). */
export interface Measure { id: string; agg: Agg; field?: string; of?: string; to?: string; label?: string }

export interface Sort { by: string; desc?: boolean }
export interface Query {
  source: string;
  where?: Condition[];
  /** The days ending on the filter's last day (a chart of the last 7 days on a one-day report). */
  window?: number;
  groupBy?: string[];
  measures?: Measure[];
  sort?: Sort[];
  limit?: number;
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
  /** A smaller line under the value (a template). */
  sub?: string;
  /** What an empty value reads instead of "—" (a template: "{onTimeText}"). */
  empty?: string;
  hint?: string;
  /** A small bar under a share (a pct column). */
  meter?: boolean;
  /** Left out of the Excel file (a link-only column). */
  screenOnly?: boolean;
}

export interface TableFilterSpec { field: string; label?: string; param?: string }

export interface TableBlock {
  kind: "table"; id?: string; title?: string; query: Query; columns: ColumnSpec[];
  /** Rows × columns of one value: rows by `rows`, a column per value of `cols` (in the order met), `value` in the cells. */
  pivot?: { rows: string[]; cols: string; value: string; format?: Format; formatField?: string; tone?: Tone; sub?: string; meter?: boolean; link?: LinkSpec; colLabel?: string;
    /** Fields of the row shown after the value columns (its group's first row: a department's target and achievement), drawn as `columns` name them. */
    after?: string[] };
  /** A Total row: the sum of the named number columns (all number columns when true). */
  total?: boolean | string[];
  /** The fields the search box looks in (the address's ?q=, or `searchParam`). */
  search?: string[];
  searchParam?: string;
  /** A filter per field, its choices the values the rows hold. */
  filters?: TableFilterSpec[];
  /** The one input a table may carry: a Delayed MO's delay note (right report.delays, ADR 0101's rule). */
  rowAction?: "delayNote";
  /** Rows shown before "more" (the screen); the Excel file holds them all. */
  pageSize?: number;
  /** One table per value of this field, its value as the table's title (the Sources page's blocks). */
  splitBy?: string;
  empty?: string;
}

/** The icons a tile may carry (the screen's own set). */
export const TILE_ICONS = ["Cutting", "Bending", "Welding", "Painting", "machines", "stops", "people", "truck", "alert", "orders", "quality", "target", "clock"] as const;
export type TileIcon = (typeof TILE_ICONS)[number];

export interface TileSpec {
  label: string; icon?: TileIcon; query: Query; value: string; format?: Format; tone?: Tone;
  sub?: string; alert?: { when: string; text: string }; link?: LinkSpec; hint?: string;
}
export interface TilesBlock { kind: "tiles"; items: TileSpec[] }

export interface CardsBlock {
  kind: "cards"; query: Query; title: string; sub?: string; icon?: "line"; link?: LinkSpec;
  badge?: { text: string; when?: string; link?: LinkSpec; hint?: string };
  stats?: { label: string; value: string; format?: Format; tone?: Tone; link?: LinkSpec; hint?: string }[];
  meters?: { label: string; value: string; link?: LinkSpec; hint?: string }[];
  notes?: string[];
  links?: { text: string; link: LinkSpec; when?: string }[];
}

export interface MetersBlock {
  kind: "meters"; query: Query; label: string; value: string; text?: string; sub?: string; link?: LinkSpec; tone?: Tone;
}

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
  targets?: { value?: number; field?: string; label: string }[];
  stacked?: boolean | "percent"; horizontal?: boolean; labels?: boolean; curve?: "smooth" | "linear" | "step";
  unit?: string; height?: number;
  /** A tapped category opens this (the day's papers). */
  link?: LinkSpec;
  empty?: string;
}

export interface NotesBlock { kind: "notes"; query: Query; text: string; tone?: Tone; link?: LinkSpec; empty?: string }
export interface TextBlock { kind: "text"; text: string }

export type Block = TableBlock | TilesBlock | CardsBlock | MetersBlock | ChartBlock | NotesBlock | TextBlock;
export const BLOCK_KINDS = ["table", "tiles", "cards", "meters", "chart", "notes", "text"] as const;
export type BlockKind = Block["kind"];

/** A page's part: a heading over its blocks. `span` = its width in fifths of the page (5, the whole width, when none: two
 *  sections of 3 and 2 stand side by side); `cols` = its blocks side by side (1 to 3; a chart per line is one each). */
export interface SectionSpec { id?: string; title?: string; note?: string; span?: number; cols?: number; blocks: Block[] }
export interface PageSpec { id: string; title: string; sections: SectionSpec[] }

export interface ReportSpec {
  v: typeof REPORT_SPEC_V;
  title: string;
  about?: string;
  filters: FilterSpec[];
  pages: PageSpec[];
}

/** A stored report: its address word, its place among the tabs and its definition. */
export interface ReportDef { slug: string; title: string; position: number; spec: ReportSpec; updatedAt: string; updatedBy: string | null }

/** What a definition may hold at most: a page stays fast and its file stays light. */
export const REPORT_LIMITS = {
  pages: 12, sections: 24, blocks: 40, columns: 40, measures: 24, where: 16, groupBy: 6, tiles: 12, cardStats: 8, targets: 3,
  limit: 5000, pageSize: 500, window: 31, periodDays: 31, text: 2000, title: 80, slug: 40, specBytes: 200_000,
} as const;

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;
