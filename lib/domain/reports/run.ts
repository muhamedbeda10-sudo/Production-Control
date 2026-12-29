// The one runner of a report (ADR 0107, #802): a block's query over its source's rows (filter, group, aggregate, sort,
// cut), then the block's view, every figure already in words with its link. Pure: the server hands it the rows its
// loaders read (lib/server/reports/sources.ts), the screen draws the view and the Excel file writes it, so both show
// the same figures; nothing here computes a figure of the factory, it only sums what the sources hold.

import { chartInputOf, NATIVE_FORMS, type ChartForm } from "./charts";
import { hrefOf, pickHref } from "./links";
import { sourceOf, type Calc, type Reach } from "./sources";
import { progressTone } from "@/lib/domain/tone";
import type { Accent, Block, CardsBlock, CellRule, ChartBlock, ColumnSign, ColumnSpec, Condition, Format, LinkSpec, MetersBlock, NotesBlock, Query, RowAction, ShapeSpec, SparkSpec, TableBlock, TileIcon, TilesBlock, TileSpec, Tone, TreeBlock, XlStyle } from "./spec";
import { fill, fillRaw, formatValue, holds, isEmpty, type Ctx, type Row } from "./template";
import { totalOf } from "./total";
import { resolvedWhere, type Src } from "./formulas";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const key = (v: unknown) => (isEmpty(v) ? "" : String(v));

// ------------------------------------------------------------------ the query

function cmp(a: unknown, b: unknown): number {
  const x = num(a), y = num(b);
  if (x !== null && y !== null) return x - y;
  return key(a).localeCompare(key(b), "en", { numeric: true });
}

function matches(row: Row, c: Condition, ctx: Ctx): boolean {
  const v = row[c.field];
  const want = (w: unknown): unknown => (typeof w === "string" ? fillRaw(w, row, ctx) || (w.includes("{") ? "" : w) : w);
  const val = Array.isArray(c.value) ? c.value.map(want) : want(c.value);
  switch (c.op) {
    case "empty": return isEmpty(v);
    case "notEmpty": return !isEmpty(v);
    case "eq": return key(v) === key(val);
    case "ne": return key(v) !== key(val);
    case "in": return Array.isArray(val) && val.some((w) => key(w) === key(v));
    case "notIn": return !Array.isArray(val) || !val.some((w) => key(w) === key(v));
    case "contains": return key(v).toLowerCase().includes(key(val).toLowerCase());
    case "gt": return num(v) !== null && num(val) !== null && num(v)! > num(val)!;
    case "gte": return num(v) !== null && num(val) !== null && num(v)! >= num(val)!;
    case "lt": return num(v) !== null && num(val) !== null && num(v)! < num(val)!;
    case "lte": return num(v) !== null && num(val) !== null && num(v)! <= num(val)!;
  }
}

/** The query's rows: kept by `where`, grouped by `groupBy` with its measures (one row of the whole when only measures),
 *  sorted and cut to `limit`. */
export function runQuery(rows: readonly Row[], q: Query, ctx: Ctx): Row[] {
  let out = q.where?.length ? rows.filter((r) => q.where!.every((c) => matches(r, c, ctx))) : [...rows];
  if (q.measures?.length) {
    const groups = new Map<string, Row[]>();
    for (const r of out) {
      const k = (q.groupBy ?? []).map((f) => key(r[f])).join("\u0000");
      const g = groups.get(k);
      if (g) g.push(r); else groups.set(k, [r]);
    }
    if (!q.groupBy?.length && groups.size === 0) groups.set("", []);
    out = [...groups.values()].map((g) => {
      const row: Row = {};
      for (const f of q.groupBy ?? []) row[f] = g[0]?.[f] ?? null;
      for (const m of q.measures!) if (m.agg !== "ratio") row[m.id] = aggregate(g, m.agg, m.field);
      for (const m of q.measures!) if (m.agg === "ratio") {
        const a = num(row[m.of ?? ""]), b = num(row[m.to ?? ""]);
        row[m.id] = a !== null && b ? a / b : null;
      }
      return row;
    });
  }
  if (q.sort?.length) {
    out.sort((a, b) => {
      for (const s of q.sort!) {
        const ea = isEmpty(a[s.by]), eb = isEmpty(b[s.by]);
        if (ea !== eb) return ea ? 1 : -1; // an empty value last, either way
        const d = cmp(a[s.by], b[s.by]);
        if (d) return s.desc ? -d : d;
      }
      return 0;
    });
  }
  return q.limit ? out.slice(0, q.limit) : out;
}

function aggregate(g: readonly Row[], agg: string, field?: string): unknown {
  const vals = field ? g.map((r) => r[field]) : g.map(() => 1);
  const nums = vals.map(num).filter((n): n is number => n !== null);
  switch (agg) {
    case "count": return field ? vals.filter((v) => !isEmpty(v)).length : g.length;
    case "distinct": return new Set(vals.filter((v) => !isEmpty(v)).map(key)).size;
    case "sum": return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
    case "avg": return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    case "min": return nums.length ? Math.min(...nums) : null;
    case "max": return nums.length ? Math.max(...nums) : null;
    case "first": return vals.find((v) => !isEmpty(v)) ?? null;
    case "last": return [...vals].reverse().find((v) => !isEmpty(v)) ?? null;
    default: return null;
  }
}

/** Each field's format in a query's rows: the source's columns, a measure as its field (a count a whole number, a ratio
 *  a share). */
export function formatsOf(q: Query): Record<string, Format> {
  const src = sourceOf(q.source);
  const f: Record<string, Format> = Object.fromEntries((src?.columns ?? []).map((c) => [c.id, c.format]));
  for (const m of q.measures ?? []) {
    f[m.id] = m.format ? m.format : m.agg === "count" || m.agg === "distinct" ? "int" : m.agg === "ratio" ? "pct" : m.field ? f[m.field] ?? "num" : "num";
  }
  return f;
}

/** How each field derives from others of its row (#883): the source column's `calc`, a ratio measure as its `of` ÷ `to`. */
export function calcsOf(q: Query): Record<string, Calc> {
  const f: Record<string, Calc> = Object.fromEntries((sourceOf(q.source)?.columns ?? []).flatMap((c) => (c.calc ? [[c.id, c.calc]] : [])));
  for (const m of q.measures ?? []) {
    if (m.agg === "ratio" && m.of && m.to) f[m.id] = { op: "div", of: [m.of, m.to] };
    else delete f[m.id];
  }
  return f;
}

/** A field's label: the measure's own, else what it counts or adds (its column's label), else the source column's, else
 *  its name. */
export function labelOf(q: Query, field: string): string {
  const col = (id: string | undefined) => sourceOf(q.source)?.columns.find((x) => x.id === id)?.label;
  const m = q.measures?.find((x) => x.id === field);
  if (!m) return col(field) ?? field;
  if (m.label) return m.label;
  if (m.agg === "count") return "Count";
  if (m.agg === "ratio") return m.id;
  const of = col(m.field) ?? m.field ?? m.id;
  return m.agg === "distinct" ? `${of} (distinct)` : m.agg === "sum" || m.agg === "first" || m.agg === "last" ? of : `${of} (${m.agg})`;
}

// ------------------------------------------------------------------ the views

/** A cell's colour: a share's heat (pct-0 … pct-4), its sign, or a fixed tone. */
export type CellTone = "" | "pct-0" | "pct-1" | "pct-2" | "pct-3" | "pct-4" | "ok" | "warn" | "bad" | "muted";
export function toneOf(tone: Tone | undefined, v: unknown): CellTone {
  const n = num(v);
  switch (tone) {
    case "pct": { if (n === null) return ""; const f = Math.max(0, Math.min(1, n)); return f >= 1 ? "pct-4" : (`pct-${Math.floor(f * 4)}` as CellTone); }
    case "sign": return n === null || n === 0 ? "" : n > 0 ? "ok" : "bad";
    case "bad": return n === 0 || isEmpty(v) ? "" : "bad";
    case "ok": case "warn": case "muted": return tone;
    case "status": return v === "Delayed" ? "bad" : v === "Completed" || v === "Finished" ? "ok" : "";
    case "level": return v === "Blocked" ? "bad" : v === "Needs review" ? "warn" : v === "Ready" ? "ok" : "";
    default: return "";
  }
}

/** A figure as shown: its value, its words, its link, its detail line, its tone, its badge, and its own format when it
 *  is not its column's (a pivot's cell, `formatField`). */
export interface Cell { v: unknown; t: string; h?: string; s?: string; n?: CellTone; b?: string; f?: Format;
  /** Where its figure comes from (the Excel file's formula, #890): set only when the runner runs for the file. */
  src?: Src;
  /** What its column's rules made of it (#828): a bar's length and a scale's place (0–1), an icon (0 low, 1 mid, 2 high),
   *  a colour its condition gave. */
  x?: CellMark;
  /** The same figure on another day (#1343): what its last days are read by. */
  k?: string }
export interface CellMark { bar?: number; scale?: number; icon?: 0 | 1 | 2; accent?: Accent;
  /** How far it came of its target, 0 to 1 (#1343). */
  reach?: number;
  /** Its counts, a dot each, with their colours (#1343). */
  dots?: { n: number; accent: Accent; label: string }[] }
export interface ColumnView { key: string; label: string; format: Format; hint?: string; meter?: boolean; screenOnly?: boolean; numeric: boolean;
  /** What it counts, in the catalogue's words (the screen's card, #1343). */
  about?: string;
  /** What its cells' words are drawn as (the screen, #1373). */
  sign?: ColumnSign;
  /** Its width in the Excel file, in characters (the definition's), else measured. */
  width?: number;
  /** The heading over it and its neighbours of the same group. */
  group?: string;
  /** Its colouring rules (the Excel file writes them as its own conditional formats). */
  rules?: CellRule[];
  /** Its rules read over all the pivot's value columns together, not its own (a heat map, #832). */
  shared?: boolean;
  /** How it derives from other columns of its row (#883): the Excel file writes it as a formula over them. */
  calc?: Calc;
  /** Its cells' own look in the Excel file (#999). */
  xl?: XlStyle;
  /** Folded in the Excel file when it opens (#1438). */
  folded?: boolean }
export interface TableFilterView { param: string; label: string; options: { value: string; label: string }[] }
/** A table's row: its cells, what its filters and search read, its group (an index of `groups`), a delay note's row. */
export interface TableRow { cells: Cell[]; f: Record<string, string>; s: string; g?: number; action?: Row }
/** A group of rows under its heading row (#828): the rows of `rows` whose `g` is its index, in order. */
export interface RowGroup { label: string; open: boolean; total: Cell[] | null }
export interface TableView {
  kind: "table"; id: string; title?: string; columns: ColumnView[]; rows: TableRow[];
  total: Cell[] | null; filters: TableFilterView[]; search: { param: string } | null; rowAction?: RowAction; pageSize: number; empty: string;
  density?: "compact";
  groups?: RowGroup[];
  /** Every other group's rows tinted (`groupRows.band`, #1051). */
  band?: true;
  /** Excel's AutoFilter on its head (the column filters). */
  autoFilter?: boolean;
  /** A pivot's Trend column (#999, the file only): Excel's sparkline over each row's value cells, columns `from`..`to`. */
  spark?: SparkSpec & { from: number; to: number };
}
export interface TileView { label: string; icon?: TileIcon; t: string; v: unknown; format: Format; n: CellTone; sub?: string; alert?: string; h?: string; hint?: string; accent?: Accent;
  /** Its change against the day or period before: the change in words, its way (1 up, -1 down, 0 none), its colour, the words of what it is set against. */
  d?: { t: string; way: 1 | -1 | 0; n: CellTone; label: string };
  /** Its small line: the figure over its last points, oldest first (null = nothing read that day), and its colour. */
  sp?: { v: (number | null)[]; accent?: Accent };
  src?: Src }
export interface CardView {
  title: string; sub?: string; h?: string; line?: string;
  badge?: { t: string; n: CellTone; h?: string; hint?: string };
  stats: { label: string; t: string; v: unknown; format: Format; n: CellTone; h?: string; hint?: string; src?: Src }[];
  meters: { label: string; v: number | null; t: string; h?: string; hint?: string; src?: Src }[];
  notes: string[]; links: { t: string; h: string }[];
}
/** A finding of a notes block: its bold lead, its words, its level (badge) and tone, its link. */
export interface NoteView { t: string; lead?: string; b?: string; h?: string; n: CellTone }
export interface MeterView { label: string; line?: string; /** The card it stands in (#1343). */ each?: string; k?: string; v: number | null; t: string; text?: string; sub?: string; h?: string; n: CellTone; src?: Src }
export interface ChartView {
  kind: "chart"; id: string; title?: string; form: ChartForm; native: boolean; unit?: string; height?: number; empty: string; colors?: Accent[];
  /** Its size in the Excel file, in columns and rows (#999). */
  xl?: { cols?: number; rows?: number };
  charts: { title: string; input: string; hrefs: Record<string, string>; line?: string;
    /** The values split by a field: `data` rows are [category, series, value]. */
    split: boolean;
    /** The figures for the Excel file and the screen's table: the category, then each value, in `format`. */
    head: string[]; data: (string | number | null)[][]; format: Format;
    /** Each figure's source (the Excel file's formula, #890), beside `data`; only when run for the file. */
    srcs?: (Src | null)[][] }[];
}
/** A node of a tree: its title, the line under it, its badge and colour, its figures, its link, its children, whether it
 *  shows them at first. */
export interface TreeNode { t: string; sub?: string; b?: string; n: CellTone; h?: string; stats: { label: string; t: string; v?: number; src?: Src }[]; kids: TreeNode[]; open: boolean }
/** A drawing's shapes (#999, the file only), their texts filled from its query's first row. */
export interface DrawingView { kind: "drawing"; id: string; title?: string; rows: number; items: ShapeSpec[] }
export interface TreeView { kind: "tree"; id: string; title?: string; nodes: TreeNode[]; empty: string; depth: number }
export type BlockView = (
  | TableView | ChartView | TreeView
  | { kind: "tiles"; items: TileView[]; style?: "cards" }
  | { kind: "cards"; cards: CardView[] }
  | { kind: "meters"; items: MeterView[] }
  | { kind: "notes"; items: NoteView[]; empty: string; shown: number }
  | { kind: "text"; t: string }
  | { kind: "search"; title?: string; param: string }
  | DrawingView
) & { /** The section's tab it shows under (#828). */ tab?: string };

/** What the runner is handed: each query's rows as its source read them for this report's filters. */
export type RowsOf = (q: Query) => readonly Row[];

const NUMERIC: readonly Format[] = ["int", "num", "pct", "hours", "sign"];

/** Whether the runner runs for the Excel file: then each figure carries its source (#890). Null = the screen's run. */
type Trace = Ctx | null;
/** A query's figure sources: a field of one of its rows, once its conditions are read with the report's filter words. */
function tracer(q: Query, trace: Trace): (row: Row, field: string) => Src | undefined {
  if (!trace) return () => undefined;
  const where = resolvedWhere(q, trace);
  return (row, field) => ({ q, row, field, where });
}

function cellOf(v: unknown, format: Format, row: Row, ctx: Ctx, formats: Record<string, Format>, o: { tone?: Tone; link?: LinkSpec; pick?: string; sub?: string; empty?: string; badge?: Record<string, string> }, src?: Src): Cell {
  const c: Cell = { v: v ?? null, t: isEmpty(v) && o.empty ? fill(o.empty, row, ctx, formats) : formatValue(v, format) };
  if (src) c.src = src;
  const h = o.pick ? pickHref(ctx, o.pick, key(v)) : hrefOf(o.link, row, ctx);
  if (h && !isEmpty(v)) c.h = h;
  if (o.sub) { const s = fill(o.sub, row, ctx, formats); if (s && s !== "—") c.s = s; }
  const n = toneOf(o.tone, v);
  if (n) c.n = n;
  if (o.badge && !isEmpty(v)) c.b = o.badge[key(v)] ?? "neutral";
  return c;
}

export function tableView(b: TableBlock, rows: readonly Row[], ctx: Ctx, at: string, trace: Trace = null): TableView {
  const formats = formatsOf(b.query), src = tracer(b.query, trace);
  const id = b.id ?? at;
  let columns: ColumnView[], body: TableRow[];
  // what the table's filters and search read of a row (a pivot's row: its group's first)
  const keysOf = (r: Row) => ({
    f: Object.fromEntries((b.filters ?? []).map((f) => [f.param ?? f.field, key(r[f.field])])),
    s: (b.search ?? []).map((f) => key(r[f])).join(" ").toLowerCase(),
  });
  if (b.pivot) {
    const p = b.pivot;
    // its value columns: one per value of `cols` (in the order met), under its `group` value when it has one (#900), and
    // the whole set once per value of `values` (#900)
    const slotOf = (r: Row) => (p.group ? `${key(r[p.group])}\u0000${key(r[p.cols])}` : key(r[p.cols]));
    const seen: { slot: string; label: string; group?: string }[] = [];
    for (const r of rows) {
      const c = key(r[p.cols]), slot = slotOf(r);
      if (c && !seen.some((x) => x.slot === slot)) seen.push({ slot, label: c, ...(p.group ? { group: key(r[p.group]) || "—" } : {}) });
    }
    const vf = p.format ?? formats[p.value] ?? "num";
    const values = p.values ?? [{ field: p.value, label: "" }];
    // nest (#1083): each column value a group holding the values (a component's Due / Late / QTY), each in its own format
    const cols = p.nest
      ? seen.flatMap((x) => values.map((val) => ({ ...x, val, field: val.field, label: val.label, group: x.label, format: formats[val.field] ?? vf })))
      : values.flatMap((val) => seen.map((x) => ({ ...x, val, field: val.field, ...(p.values ? { group: val.label } : {}), format: vf })));
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const k = p.rows.map((f) => key(r[f])).join("\u0000");
      const g = groups.get(k);
      if (g) g.push(r); else groups.set(k, [r]);
    }
    const head = p.rows.map((f) => b.columns.find((c) => c.field === f));
    // the fields of the row beside the value columns: before them (#1440) and after them
    const beside = (fields: readonly string[] = []) => fields.map((f) => b.columns.find((c) => c.field === f) ?? { field: f });
    const lead = beside(p.before), tail = beside(p.after), at = p.rows.length + lead.length;
    // a value's own look (#1097): its width, Excel look and rules (read over its own column), else the pivot's shared rules
    const valueCols: ColumnView[] = cols.map((c) => ({ key: `col:${p.values ? `${c.field}:` : ""}${c.slot.replace("\u0000", " · ")}`, label: c.label, format: c.format, meter: p.meter, numeric: NUMERIC.includes(c.format), ...(c.group ? { group: c.group } : {}),
      ...(c.val.rules ? { rules: c.val.rules } : p.rules ? { rules: p.rules, shared: true } : {}), ...(c.val.width ? { width: c.val.width } : {}), ...(c.val.xl ? { xl: c.val.xl } : {}) }));
    // a row's total over its number value cells (#1094: a machine's pieces over its items), in Excel a SUM over the row
    const rowTotal: ColumnView[] = p.rowTotal ? [{ key: "rowTotal", label: p.rowTotal, format: "int", numeric: true, calc: { op: "sum", of: valueCols.filter((c) => c.numeric).map((c) => c.key) } }] : [];
    columns = [
      ...p.rows.map((f, i) => ({ key: f, label: head[i]?.label ?? labelOf(b.query, f), format: head[i]?.format ?? formats[f] ?? "text", numeric: false })),
      ...lead.map((c) => colView(c, b.query, formats)),
      ...valueCols, ...rowTotal,
      ...tail.map((c) => colView(c, b.query, formats)),
    ];
    // a department's share is the same one on another day by what it is capped over
    const besideCell = (c: ColumnSpec, i: number, first: Row): Cell => {
      const by = trace ? undefined : capOf(b.query, c.field)?.by;
      return { ...cellOf(first[c.field], columns[i].format, first, ctx, formats, c, src(first, c.field)), ...(by ? { k: keyOf(first, by) } : {}) };
    };
    body = [...groups.values()].map((g) => {
      const first = g[0];
      const cells = p.rows.map((f, i) => cellOf(first[f], head[i]?.format ?? formats[f] ?? "text", first, ctx, formats, { link: head[i]?.link, tone: head[i]?.tone }));
      lead.forEach((c, i) => cells.push(besideCell(c, p.rows.length + i, first)));
      for (const c of cols) {
        const r = g.find((x) => slotOf(x) === c.slot);
        // a nested value with nothing in it stays empty (#1097, Beda 16-12: a component not late shows no dash)
        if (!r || (p.nest && isEmpty(r[c.field]))) { cells.push({ v: null, t: p.nest ? "" : "—" }); continue; }
        const f = (p.formatField ? (r[p.formatField] as Format | undefined) : undefined) ?? c.format;
        const reach = trace ? undefined : reachOf(b.query, c.field);
        cells.push({ ...cellOf(r[c.field], f, r, ctx, formats, { tone: p.tone, link: p.link, sub: p.sub, badge: c.val.badge }, src(r, c.field)), ...(f !== c.format ? { f } : {}), ...(reach ? { k: keyOf(r, reach.key) } : {}) });
      }
      if (rowTotal.length) {
        const sum = valueCols.reduce((t, c, j) => (c.numeric && typeof cells[at + j].v === "number" ? t + (cells[at + j].v as number) : t), 0);
        cells.push(cellOf(sum, "int", first, ctx, formats, {}));
      }
      tail.forEach((c, i) => cells.push(besideCell(c, at + cols.length + rowTotal.length + i, first)));
      return { cells, ...keysOf(first) };
    });
    const gs = [...groups.values()];
    // each cell read with the row it came from
    const cellsOf = (js: number[]) => body.flatMap((r, i) => js.flatMap((j) => {
      const src = gs[i].find((x) => slotOf(x) === cols[j].slot);
      return src ? [{ cell: r.cells[at + j], row: src }] : [];
    }));
    // the shared rules over the value cells as one range (a heat map); a value's own rules over its own column
    const shared = cols.flatMap((c, j) => (c.val.rules ? [] : [j]));
    if (p.rules && shared.length) markRange(cellsOf(shared), p.rules, p.value, ctx);
    cols.forEach((c, j) => {
      if (c.val.rules) markRange(cellsOf([j]), c.val.rules, c.field, ctx);
      const reach = trace ? undefined : reachOf(b.query, c.field);
      if (reach) for (const { cell, row } of cellsOf([j])) {
        const n = num(row[reach.by]), of = num(row[reach.of]);
        if (n !== null && of) cell.x = { ...cell.x, reach: Math.max(0, Math.min(1, n / of)) };
      }
    });
  } else {
    columns = b.columns.map((c) => colView(c, b.query, formats));
    body = rows.map((r) => ({
      cells: b.columns.map((c, i) => cellOf(r[c.field], columns[i].format, r, ctx, formats, c, src(r, c.field))),
      ...keysOf(r),
      ...(b.rowAction ? { action: r } : {}),
    }));
  }
  if (!b.pivot) {
    markRules(b.columns, body, rows, ctx);
    b.columns.forEach((c, i) => { if (c.dots) body.forEach((r, j) => { r.cells[i].x = { ...r.cells[i].x, dots: c.dots!.map((d) => ({ n: Math.max(0, num(rows[j][d.field]) ?? 0), accent: d.accent, label: labelOf(b.query, d.field) })) }; }); });
  }
  if (!trace) for (const c of columns) { const about = sourceOf(b.query.source)?.columns.find((x) => x.id === c.key)?.about; if (about && !b.query.measures?.some((m) => m.id === c.key)) c.about = about; }
  const autoFilters = b.columnFilters ? columns.filter((c) => !c.numeric && !c.screenOnly && !(b.filters ?? []).some((f) => f.field === c.key)) : [];
  if (autoFilters.length) {
    // what a column filter reads of a row: its cell's words, in the address as `<table id>-<field>`
    const at = Object.fromEntries(autoFilters.map((c) => [c.key, columns.indexOf(c)]));
    for (const r of body) for (const c of autoFilters) r.f[`${id}-${c.key}`] = r.cells[at[c.key]].t;
  }
  const totalCols = b.total === true ? columns.map((c, i) => (c.numeric && c.format !== "pct" ? i : -1)).filter((i) => i >= 0)
    : Array.isArray(b.total) ? b.total.map((f) => columns.findIndex((c) => c.key === f)).filter((i) => i >= 0) : [];
  const total = totalOf(totalCols.length ? columns.map((_, i): Cell => (i === 0 ? { v: "Total", t: "Total" } : totalCols.includes(i) ? { v: 0, t: "" } : { v: null, t: "" })) : null, columns, body);
  const filters = (b.filters ?? []).map((f): TableFilterView => {
    const vals = [...new Set(rows.map((r) => key(r[f.field])).filter(Boolean))].sort((a, z) => a.localeCompare(z, "en", { numeric: true }));
    const fmt = formats[f.field];
    return { param: f.param ?? f.field, label: f.label ?? labelOf(b.query, f.field), options: vals.map((v) => ({ value: v, label: fmt === "line" ? formatValue(v, "line") : v })) };
  });
  for (const c of autoFilters) {
    const param = `${id}-${c.key}`;
    const vals = [...new Set(body.map((r) => r.f[param]).filter((v) => v && v !== "—"))].sort((a, z) => a.localeCompare(z, "en", { numeric: true }));
    if (vals.length > 1) filters.push({ param, label: c.label, options: vals.map((v) => ({ value: v, label: v })) });
  }
  const groups = b.groupRows && !b.pivot ? groupBody(b.groupRows, body, rows, columns, totalCols, formats[b.groupRows.by] ?? "text") : undefined;
  return {
    kind: "table", id, ...(b.title ? { title: fill(b.title, {}, ctx) } : {}), columns, rows: body, total, filters,
    search: b.search?.length ? { param: b.searchParam ?? "q" } : null, ...(b.rowAction ? { rowAction: b.rowAction } : {}),
    pageSize: b.pageSize ?? 100, empty: b.empty ?? "Nothing to show for these filters", ...(b.density === "compact" ? { density: "compact" as const } : {}),
    ...(groups ? { groups: groups.groups, rows: groups.body, ...(b.groupRows?.band ? { band: true as const } : {}) } : {}), ...(b.columnFilters ? { autoFilter: true } : {}),
    ...(b.pivot?.spark ? { spark: { ...b.pivot.spark, from: b.pivot.rows.length + (b.pivot.before?.length ?? 0), to: columns.length - 1 - (b.pivot.after?.length ?? 0) } } : {}),
  };
}

/** What a field is held to, unless the query made a figure of its own of it. */
const reachOf = (q: Query, field: string): Reach | undefined => (q.measures?.length ? undefined : sourceOf(q.source)?.columns.find((c) => c.id === field)?.reach);
const capOf = (q: Query, field: string): Calc | undefined => { const c = q.measures?.length ? undefined : sourceOf(q.source)?.columns.find((x) => x.id === field)?.calc; return c?.op === "capped" ? c : undefined; };
/** A figure's name across the days: its row's own words. */
export const keyOf = (r: Row, fields: readonly string[]): string => fields.map((f) => key(r[f])).join("|");

/** Its rows under a heading row per value of `by`, in the order met, each group's subtotal over the table's total
 *  columns (or every number column) when asked. */
function groupBody(g: NonNullable<TableBlock["groupRows"]>, body: TableRow[], rows: readonly Row[], columns: ColumnView[], totalCols: number[], format: Format): { groups: RowGroup[]; body: TableRow[] } {
  const at = new Map<string, number>(), groups: RowGroup[] = [], parts: TableRow[][] = [];
  body.forEach((r, i) => {
    const k = key(rows[i]?.[g.by]);
    let n = at.get(k);
    if (n === undefined) { n = groups.length; at.set(k, n); groups.push({ label: k ? formatValue(k, format) : "—", open: !!g.open, total: null }); parts.push([]); }
    parts[n].push({ ...r, g: n });
  });
  const sumCols = totalCols.length ? totalCols : columns.map((c, i) => (c.numeric && c.format !== "pct" ? i : -1)).filter((i) => i > 0);
  if (g.total) groups.forEach((x, n) => {
    x.total = totalOf(columns.map((_, i): Cell => (i === 0 ? { v: x.label, t: x.label } : sumCols.includes(i) ? { v: 0, t: "" } : { v: null, t: "" })), columns, parts[n]);
  });
  return { groups, body: parts.flat() };
}

/** Each column's rules over its cells (a bar and a scale against the column's range, icons by the third of it, a colour
 *  when its condition holds), written onto the cells. */
function markRules(cols: readonly ColumnSpec[], body: TableRow[], rows: readonly Row[], ctx: Ctx) {
  cols.forEach((c, k) => {
    if (c.rules?.length) markRange(body.map((r, i) => ({ cell: r.cells[k], row: rows[i] ?? {} })), c.rules, c.field, ctx);
  });
}

/** Rules over one range of cells, read against the range's own low and high: a column's, or a pivot's value cells
 *  all together (a heat map, #832). */
function markRange(cells: readonly { cell: Cell; row: Row }[], rules: readonly CellRule[], field: string, ctx: Ctx) {
  const nums = cells.map((c) => num(c.cell.v));
  const vals = nums.filter((n): n is number => n !== null).sort((a, z) => a - z);
  const lo = vals[0] ?? 0, hi = vals.at(-1) ?? 0, span = hi - lo;
  cells.forEach(({ cell, row }, i) => {
    const n = nums[i], x: CellMark = {};
    for (const rule of rules) {
      if (rule.kind === "when") { if (matches(row, { field: rule.field ?? field, op: rule.op, value: rule.value }, ctx)) x.accent = rule.accent; continue; }
      if (n === null) continue;
      if (rule.kind === "bar") x.bar = hi > 0 ? Math.max(0, Math.min(1, lo >= 0 ? n / hi : span ? (n - lo) / span : 1)) : 0;
      else if (rule.kind === "scale") x.scale = span ? (n - lo) / span : 0.5;
      // icons by the third of the range it falls in (Excel's icon set reads the same: percent 33 / 67)
      else if (rule.kind === "icons") { const at = span ? (n - lo) / span : 0.5, up = at >= 2 / 3 ? 2 : at < 1 / 3 ? 0 : 1; x.icon = (rule.reverse ? 2 - up : up) as 0 | 1 | 2; }
      else if (rule.kind === "top" && inTop(n, vals, rule)) x.accent = rule.accent;
    }
    if (Object.keys(x).length) cell.x = x;
  });
}

/** Whether a figure is among the range's n highest (lowest when `bottom`), or its n % when `percent`: Excel's own Top 10
 *  rule, ties kept. */
function inTop(n: number, sorted: readonly number[], r: { n?: number; bottom?: boolean; percent?: boolean }): boolean {
  const k = Math.max(1, r.percent ? Math.floor((sorted.length * (r.n ?? 10)) / 100) : (r.n ?? 10));
  if (!sorted.length) return false;
  return r.bottom ? n <= sorted[Math.min(k, sorted.length) - 1] : n >= sorted[Math.max(0, sorted.length - k)];
}

function colView(c: ColumnSpec, q: Query, formats: Record<string, Format>): ColumnView {
  const format = c.format ?? formats[c.field] ?? "text";
  const calc = calcsOf(q)[c.field];
  // a column of dots stands beside the figure's own: a name of its own, and nothing to add up
  return { key: c.dots ? `${c.field}:dots` : c.field, label: c.label ?? labelOf(q, c.field), format, numeric: !c.dots && NUMERIC.includes(format), ...(c.hint ? { hint: c.hint } : {}), ...(c.meter ? { meter: true } : {}), ...(c.screenOnly ? { screenOnly: true } : {}), ...(c.width ? { width: c.width } : {}),
    ...(c.group ? { group: c.group } : {}), ...(c.rules ? { rules: c.rules } : {}), ...(calc ? { calc } : {}), ...(c.xl ? { xl: c.xl } : {}), ...(c.folded ? { folded: true } : {}), ...(c.sign ? { sign: c.sign } : {}) };
}

function tilesView(b: TilesBlock, rowsOf: RowsOf, ctx: Ctx, trace: Trace): BlockView {
  return {
    kind: "tiles", items: b.items.map((t): TileView => {
      const row = runQuery(rowsOf(t.query), t.query, ctx)[0] ?? {};
      const src = tracer(t.query, trace)(row, t.value);
      const formats = formatsOf(t.query);
      const format = t.format ?? formats[t.value] ?? "num";
      const v = row[t.value] ?? null;
      const h = hrefOf(t.link, row, ctx);
      return {
        label: fill(t.label, row, ctx, formats), ...(t.icon ? { icon: t.icon } : {}), t: formatValue(v, format), v, format, n: toneOf(t.tone, v),
        ...(t.sub ? { sub: fill(t.sub, row, ctx, formats) } : {}), ...(t.alert && holds(t.alert.when, row, ctx) ? { alert: fill(t.alert.text, row, ctx, formats) } : {}),
        ...(h ? { h } : {}), ...(t.hint ? { hint: t.hint } : {}), ...(t.accent ? { accent: t.accent } : {}),
        ...(t.compare ? { d: compareOf(t, v, format, rowsOf, ctx) } : {}),
        ...(t.spark ? { sp: { v: [...sparkQueries(t).map((q) => num(runQuery(rowsOf(q), q, ctx)[0]?.[t.value])), num(v)], ...(t.spark.accent ? { accent: t.spark.accent } : {}) } } : {}),
        ...(src ? { src } : {}),
      };
    }),
    ...(b.style === "cards" ? { style: "cards" as const } : {}),
  };
}

/** The query a tile's compare reads: its own, the day (or period) `offset` before. One per tile, so the server loads it
 *  with the others and hands its rows back by the same object. */
const compareQueries = new WeakMap<TileSpec, Query>();
export function compareQuery(t: TileSpec): Query {
  let q = compareQueries.get(t);
  if (!q) { q = { ...t.query, offset: t.compare?.offset ?? -1 }; compareQueries.set(t, q); }
  return q;
}

/** The queries a tile's small line reads before its own figure: one per earlier point, oldest first (#832). */
const sparkQs = new WeakMap<TileSpec, Query[]>();
export function sparkQueries(t: TileSpec): Query[] {
  let qs = sparkQs.get(t);
  if (!qs) { const n = t.spark?.points ?? 7; qs = Array.from({ length: n - 1 }, (_, i) => ({ ...t.query, offset: -(n - 1 - i) })); sparkQs.set(t, qs); }
  return qs;
}

function compareOf(t: TileSpec, v: unknown, format: Format, rowsOf: RowsOf, ctx: Ctx): NonNullable<TileView["d"]> {
  const q = compareQuery(t);
  const was = num(runQuery(rowsOf(q), q, ctx)[0]?.[t.value]), now = num(v);
  const period = ctx.from && ctx.to && ctx.from !== ctx.to;
  const label = t.compare?.label ?? `vs ${period ? "the period before" : "the day before"}`;
  if (was === null || now === null) return { t: "—", way: 0, n: "", label };
  const d = now - was, way = (d > 0 ? 1 : d < 0 ? -1 : 0) as 1 | -1 | 0;
  const better = t.compare?.better;
  const n: CellTone = !way || !better ? "" : (way > 0) === (better === "up") ? "ok" : "bad";
  return { t: `${d > 0 ? "+" : d < 0 ? "−" : "±"}${formatValue(Math.abs(d), format === "sign" ? "num" : format)}`, way, n, label };
}

function cardsView(b: CardsBlock, rows: readonly Row[], ctx: Ctx, trace: Trace): BlockView {
  const formats = formatsOf(b.query), src = tracer(b.query, trace);
  return {
    kind: "cards", cards: rows.map((r): CardView => {
      const h = hrefOf(b.link, r, ctx);
      // the badge always shows; it turns red and leads somewhere only when its condition holds (delayed MOs)
      const on = !!b.badge && holds(b.badge.when, r, ctx);
      const bh = on ? hrefOf(b.badge!.link, r, ctx) : null;
      return {
        title: fill(b.title, r, ctx, formats), ...(b.sub ? { sub: fill(b.sub, r, ctx, formats) } : {}), ...(h ? { h } : {}),
        ...(b.icon === "line" && typeof r.line === "string" ? { line: r.line } : {}),
        ...(b.badge ? { badge: { t: fill(b.badge.text, r, ctx, formats), n: on && b.badge.when ? "bad" : "", ...(bh ? { h: bh } : {}), ...(b.badge.hint ? { hint: fill(b.badge.hint, r, ctx, formats) } : {}) } } : {}),
        stats: (b.stats ?? []).map((s) => {
          const format = s.format ?? formats[s.value] ?? "num", v = r[s.value] ?? null, sh = hrefOf(s.link, r, ctx);
          const at = src(r, s.value);
          return { label: s.label, t: formatValue(v, format), v, format, n: toneOf(s.tone, v), ...(sh ? { h: sh } : {}), ...(s.hint ? { hint: s.hint } : {}), ...(at ? { src: at } : {}) };
        }),
        meters: (b.meters ?? []).map((m) => {
          const v = num(r[m.value]), mh = hrefOf(m.link, r, ctx);
          const at = src(r, m.value);
          return { label: m.label, v, t: formatValue(v, "pct"), ...(mh ? { h: mh } : {}), ...(m.hint ? { hint: m.hint } : {}), ...(at ? { src: at } : {}) };
        }),
        notes: (b.notes ?? []).map((n) => fill(n, r, ctx, formats)).filter((n) => n && n !== "—"),
        links: (b.links ?? []).filter((l) => holds(l.when, r, ctx)).flatMap((l) => {
          const lh = hrefOf(l.link, r, ctx);
          return lh ? [{ t: fill(l.text, r, ctx, formats), h: lh }] : [];
        }),
      };
    }),
  };
}

/** A meter with no tone of its own: the app's progress rule at its default limits (ADR 0115), amber left plain. */
const meterTone = (v: number | null) => { const t = progressTone(v); return t === "warn" ? "" : t; };

function metersView(b: MetersBlock, rows: readonly Row[], ctx: Ctx, trace: Trace): BlockView {
  const formats = formatsOf(b.query), src = tracer(b.query, trace);
  return {
    kind: "meters", items: rows.map((r): MeterView => {
      const v = num(r[b.value]), h = hrefOf(b.link, r, ctx);
      return {
        label: fill(b.label, r, ctx, formats), ...(typeof r.line === "string" ? { line: r.line } : {}), v, t: formatValue(v, "pct"),
        ...(b.each ? { each: formatValue(r[b.each], formats[b.each] ?? "text"), ...(typeof r.line === "string" && typeof r.dept === "string" ? { k: keyOf(r, ["line", "dept"]) } : {}) } : {}),
        ...(b.text ? { text: fill(b.text, r, ctx, formats) } : {}), ...(b.sub ? { sub: fill(b.sub, r, ctx, formats) } : {}), ...(h ? { h } : {}),
        n: b.tone ? toneOf(b.tone, v) : meterTone(v), ...(trace ? { src: src(r, b.value) } : {}),
      };
    }),
  };
}

/** The mean over the x values of the first y summed per x (all its series): a chart's own average line (#1220). */
function meanOverX(rows: readonly Row[], x: string, y: string): number | null {
  const sums = new Map<string, number>();
  for (const r of rows) { const v = num(r[y]); if (v !== null) sums.set(key(r[x]), (sums.get(key(r[x])) ?? 0) + v); }
  return sums.size ? Math.round(([...sums.values()].reduce((a, b) => a + b, 0) / sums.size) * 10) / 10 : null;
}

export function chartView(b: ChartBlock, rows: readonly Row[], ctx: Ctx, at: string, trace: Trace = null): ChartView {
  const formats = formatsOf(b.query), src = tracer(b.query, trace);
  const labels = Object.fromEntries(b.y.map((f) => [f, labelOf(b.query, f)]));
  const groups = new Map<string, Row[]>();
  if (b.each) for (const r of rows) { const k = key(r[b.each]); groups.set(k, [...(groups.get(k) ?? []), r]); }
  else groups.set("", [...rows]);
  const eachFormat = b.each ? formats[b.each] : undefined;
  const charts = [...groups].map(([k, rs]) => {
    const title = b.each ? formatValue(k, eachFormat) : b.title ? fill(b.title, {}, ctx) : `${b.y.map((f) => labels[f]).join(", ")} by ${labelOf(b.query, b.x).toLowerCase()}`;
    const targets = (b.targets ?? []).flatMap((t) => {
      const v = t.avg ? meanOverX(rs, b.x, b.y[0]) : t.value ?? num(rs.find((r) => num(r[t.field ?? ""]) !== null)?.[t.field ?? ""]);
      return v === null || v === undefined ? [] : [{ value: v, label: t.label }];
    });
    const input = chartInputOf(rs, { form: b.form, title: b.each && b.title ? `${title} · ${fill(b.title, {}, ctx)}` : title, unit: b.unit, x: b.x, y: b.y, labels, series: b.series,
      stacked: b.stacked, horizontal: b.horizontal, showLabels: b.labels, curve: b.curve, targets });
    const hrefs: Record<string, string> = {};
    for (const r of rs) {
      const h = b.pick ? pickHref(ctx, b.pick, key(r[b.x])) : hrefOf(b.link, r, ctx);
      if (h) hrefs[key(r[b.x])] = h;
    }
    const head = [labelOf(b.query, b.x), ...(b.series ? [labelOf(b.query, b.series)] : []), ...b.y.map((f) => labels[f])];
    const data = rs.map((r) => [key(r[b.x]), ...(b.series ? [key(r[b.series])] : []), ...b.y.map((f) => (num(r[f]) ?? (isEmpty(r[f]) ? null : key(r[f]))))]);
    const srcs = trace ? rs.map((r) => [null, ...(b.series ? [null] : []), ...b.y.map((f) => src(r, f) ?? null)]) : undefined;
    return { title, input: JSON.stringify(input), hrefs, head, data, split: !!b.series, format: formats[b.y[0]] ?? "num", ...(b.each && formats[b.each] === "line" ? { line: k } : {}), ...(srcs ? { srcs } : {}) };
  });
  return {
    kind: "chart", id: b.id ?? at, ...(b.title ? { title: fill(b.title, {}, ctx) } : {}), form: b.form, native: NATIVE_FORMS.includes(b.form),
    ...(b.unit ? { unit: b.unit } : {}), ...(b.height ? { height: b.height } : {}), ...(b.colors ? { colors: b.colors } : {}), ...(b.xl ? { xl: b.xl } : {}), empty: b.empty ?? "Nothing to draw for these filters", charts: rows.length ? charts : [],
  };
}

function notesView(b: NotesBlock, rows: readonly Row[], ctx: Ctx): BlockView {
  const formats = formatsOf(b.query);
  return {
    kind: "notes", empty: b.empty ?? "", shown: b.shown ?? 5,
    items: rows.map((r) => {
      const h = hrefOf(b.link, r, ctx), lead = b.lead ? fill(b.lead, r, ctx, formats) : "", level = b.badge ? key(r[b.badge]) : "";
      return { t: fill(b.text, r, ctx, formats), ...(lead ? { lead } : {}), ...(level ? { b: level } : {}), ...(h ? { h } : {}), n: b.tone ? toneOf(b.tone, b.badge ? r[b.badge] : 1) : "" };
    }),
  };
}

/** At most this many nodes in a tree (the screen stays light; the rest are counted on its last node's line). */
const TREE_NODES = 1500;

export function treeView(b: TreeBlock, rows: readonly Row[], ctx: Ctx, at: string, trace: Trace = null): TreeView {
  // a node's sum is a formula over every Data row of its path: not when the query cuts its rows (limit)
  const formats = formatsOf(b.query), where = trace && !b.query.limit ? resolvedWhere(b.query, trace) : null;
  let count = 0;
  const nodes = (rs: readonly Row[], depth: number, path: readonly [string, unknown][] = []): TreeNode[] => {
    const l = b.levels[depth];
    const groups = new Map<string, Row[]>();
    for (const r of rs) { const k = key(r[l.by]); const g = groups.get(k); if (g) g.push(r); else groups.set(k, [r]); }
    const out: TreeNode[] = [];
    for (const [k, g] of groups) {
      if (++count > TREE_NODES) break;
      const first = g[0], h = hrefOf(l.link, first, ctx);
      const badge = l.badge ? key(first[l.badge]) : "";
      const sub = l.sub ? fill(l.sub, first, ctx, formats) : "";
      out.push({
        t: l.title ? fill(l.title, first, ctx, formats) : formatValue(k, formats[l.by]), ...(sub && sub !== "—" ? { sub } : {}), ...(badge ? { b: badge } : {}),
        n: l.tone ? toneOf(l.tone, first[l.badge ?? l.by]) : "", ...(h ? { h } : {}),
        stats: (l.stats ?? []).map((x) => {
          const nums = g.map((r) => num(r[x.value])).filter((n): n is number => n !== null);
          const v = nums.length ? nums.reduce((a, z) => a + z, 0) : first[x.value];
          const sum = nums.length && where ? { v: v as number, src: { q: b.query, field: x.value, eq: [...path, [l.by, k]] as [string, unknown][], where } } : {};
          return { label: x.label, t: formatValue(v, x.format ?? formats[x.value]), ...sum };
        }),
        kids: depth + 1 < b.levels.length ? nodes(g, depth + 1, [...path, [l.by, k]]) : [], open: depth < (b.open ?? 1),
      });
    }
    return out;
  };
  return { kind: "tree", id: b.id ?? at, ...(b.title ? { title: fill(b.title, {}, ctx) } : {}), nodes: nodes(rows, 0), empty: b.empty ?? "Nothing to show for these filters", depth: b.levels.length };
}

/** A block's views (a table split by a field is one table per value): its query run over its source's rows, every
 *  figure in words with its link. `at` names the block where its definition gives no id. */
export function blockViews(b: Block, rowsOf: RowsOf, ctx: Ctx, at: string, trace = false): BlockView[] {
  const views = viewsOf(b, rowsOf, ctx, at, trace ? ctx : null);
  return b.tab ? views.map((v) => ({ ...v, tab: b.tab })) : views;
}

function viewsOf(b: Block, rowsOf: RowsOf, ctx: Ctx, at: string, trace: Trace): BlockView[] {
  switch (b.kind) {
    case "table": {
      const rows = runQuery(rowsOf(b.query), b.query, ctx);
      if (!b.splitBy) return [tableView(b, rows, ctx, at, trace)];
      const parts = new Map<string, Row[]>();
      for (const r of rows) { const k = key(r[b.splitBy]); parts.set(k, [...(parts.get(k) ?? []), r]); }
      const f = formatsOf(b.query)[b.splitBy];
      return [...parts].map(([k, rs], i) => ({ ...tableView({ ...b, id: `${b.id ?? at}-${i + 1}` }, rs, ctx, at, trace), title: formatValue(k, f) }));
    }
    case "chart": return [chartView(b, runQuery(rowsOf(b.query), b.query, ctx), ctx, at, trace)];
    case "tiles": return [tilesView(b, rowsOf, ctx, trace)];
    case "cards": return [cardsView(b, runQuery(rowsOf(b.query), b.query, ctx), ctx, trace)];
    case "meters": return [metersView(b, runQuery(rowsOf(b.query), b.query, ctx), ctx, trace)];
    case "notes": return [notesView(b, runQuery(rowsOf(b.query), b.query, ctx), ctx)];
    case "text": return [{ kind: "text", t: fill(b.text, {}, ctx) }];
    case "search": return [{ kind: "search", ...(b.title ? { title: fill(b.title, {}, ctx) } : {}), param: "q" }];
    case "tree": return [treeView(b, runQuery(rowsOf(b.query), b.query, ctx), ctx, at, trace)];
    case "drawing": {
      const row = b.query ? runQuery(rowsOf(b.query), b.query, ctx)[0] ?? {} : {};
      return [{ kind: "drawing", id: b.id ?? at, ...(b.title ? { title: fill(b.title, {}, ctx) } : {}), rows: b.rows,
        items: b.items.map((s) => (s.text ? { ...s, text: fill(s.text, row, ctx, b.query ? formatsOf(b.query) : {}) } : s)) }];
    }
  }
}

/** Every query a block reads (the server loads their sources once each). */
export function queriesOf(b: Block): Query[] {
  if (b.kind === "text" || b.kind === "search") return [];
  if (b.kind === "drawing") return b.query ? [b.query] : [];
  if (b.kind === "tiles") return b.items.flatMap((t) => [t.query, ...(t.compare ? [compareQuery(t)] : []), ...(t.spark ? sparkQueries(t) : [])]);
  return [b.query];
}
