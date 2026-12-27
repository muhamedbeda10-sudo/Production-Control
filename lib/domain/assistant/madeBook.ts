// An Excel file in any shape the person describes (#1384, Beda 27-12): sheets made of blocks (a title, key figures, a
// table, a chart, words, links), each where it is put and in the colours asked for. The model says the shape and which
// rows; every figure comes from the records or from the person's own words, and what is worked out stands as a live
// formula with its result. This file lays the cells out (plan) and writes nothing: lib/excel/madeBook.ts does.

import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import { formatNumber } from "@/lib/domain/format";
import { sheetNamesOf } from "@/lib/domain/aiFiles";
import { EXCEL_THEME } from "@/lib/domain/excelTheme";
import { BAND_FILL, columnLetter, MARK_COLORS, MARK_OPERATORS, SHEET_THEMES } from "@/lib/domain/sheetStyle";
import { DEFAULT_EXCEL_LOOK } from "@/lib/domain/reports/look";
import type { Format } from "@/lib/domain/reports/spec";
import { FormulaError, readFormula, serialOfDay, workFormula, writeFormula, type Cell, type Node, type Place } from "@/lib/domain/sheetFormula";
import type { NativeChart, NativeForm, NativeSparks } from "@/lib/excel/nativeCharts";
import { Refused } from "./ask";

// ------------------------------------------------------------- what the model says

export const MADE_FORMATS = { whole: "#,##0", one_decimal: "#,##0.0", two_decimals: "#,##0.00", share: "0%", share_decimal: "0.0%", day: "ddd d mmm yyyy", short_day: "d mmm", text: "@" } as const;
export type MadeFormat = keyof typeof MADE_FORMATS;
const TOTALS = { sum: 9, average: 1, count: 3, smallest: 5, largest: 4 } as const;
type Total = keyof typeof TOTALS | "same";
const FORMS: readonly NativeForm[] = ["bar", "line", "area", "combo", "pie", "doughnut", "scatter", "radar"];

export interface FigureItem { name: string; value?: string; formula?: string; choose?: { column?: string; values?: string[] }; format?: MadeFormat; unit?: string; note?: string }
export interface MadeColumn { from?: string; head?: string; formula?: string; spark?: string[]; format?: MadeFormat; unit?: string; total?: Total; width?: number; fill?: string; ink?: string; bold?: boolean; align?: "left" | "center" | "right" }
export interface MadeMark { column: string; when: (typeof MARK_OPERATORS)[number]; value?: string; to?: string; color: string; whole_row?: boolean }
export interface MadeSeries { column: string; as?: "bar" | "line" | "area"; color?: string }
export interface MadeBlock {
  kind: "title" | "text" | "figures" | "table" | "chart" | "links";
  beside?: boolean; at?: string; color?: string; ink?: string;
  text?: string; size?: number; bold?: boolean; align?: "left" | "center" | "right"; wide?: number;
  items?: FigureItem[]; cards?: boolean; across?: number;
  name?: string; sql?: string; ask?: unknown; rows?: string[][]; columns?: MadeColumn[]; group?: string; banded?: boolean; lines?: "rows" | "grid" | "none"; marks?: MadeMark[]; bars?: string[]; scale?: { column: string; better: "higher" | "lower" }[];
  form?: NativeForm; table?: string; x?: string; series?: MadeSeries[]; stacked?: boolean; sideways?: boolean; labels?: boolean; tall?: number;
}
export interface MadeSheet { name: string; right_to_left?: boolean; grid?: boolean; landscape?: boolean; freeze?: boolean; split?: { table: string; column: string }; blocks: MadeBlock[] }
export interface MadeBookIn { title: string; font?: string; color?: string; sheets: MadeSheet[] }

const obj = (properties: Record<string, JsonSchema>, required: string[] = []): ObjectSchema => ({ type: "object", additionalProperties: false, properties, required });
const str = (description?: string, maxLength = 200): JsonSchema => ({ type: "string", maxLength, ...(description && { description }) });
const many = (items: JsonSchema, maxItems: number, description?: string): JsonSchema => ({ type: "array", items, maxItems, ...(description && { description }) });
const one = (values: readonly string[], description?: string): JsonSchema => ({ type: "string", enum: values, ...(description && { description }) });
const yes = (description: string): JsonSchema => ({ type: "boolean", description });
const COLOR = `a colour: ${Object.keys(SHEET_THEMES).join(", ")}, or #RRGGBB`;
const UNIT = str("written after the figure, such as kg", 12), FORMAT = one(Object.keys(MADE_FORMATS));

/** The input of make_excel; `ask` = the input of ask_rows. */
export const madeBookSchema = (ask: ObjectSchema): ObjectSchema => obj({
  title: str("the file's name, in the person's language", 80), font: str("Poppins when left out", 40), color: str(`the file's main colour, green when left out; ${COLOR}`, 10),
  sheets: { type: "array", minItems: 1, maxItems: 12, items: obj({
    name: str("on its tab", 31), right_to_left: yes("for a sheet in Arabic"), grid: yes("show the sheet's own grid"), landscape: yes("printed lying"), freeze: yes("the head of its first table stays in view (true when left out)"),
    split: obj({ table: str(), column: str() }, ["table", "column"]),
    blocks: { type: "array", minItems: 1, maxItems: 24, items: obj({
      kind: one(["title", "text", "figures", "table", "chart", "links"]),
      beside: yes("to the right of the block before, not under it"), at: str("a cell for its corner, such as H3, when the person says where", 6),
      color: str(`its fill, or its main colour; ${COLOR}`, 10), ink: str(`its words; ${COLOR}`, 10),
      text: str("title, text: its words. table, chart: the title over it", 1000), size: { type: "number", minimum: 7, maximum: 40 }, bold: { type: "boolean" }, align: one(["left", "center", "right"]), wide: { type: "integer", minimum: 1, maximum: 20, description: "columns it takes" },
      items: many(obj({
        name: str("its label; formulas name it {Name}", 60), value: str("a symbol, a word, or a number the person dictated"), formula: str("in place of value", 1000),
        choose: obj({ column: str("[Table!Head]: its different values. The file opens on the one with the most in the table, or on value"), values: many(str(), 60) }), format: FORMAT, unit: UNIT, note: str("small, under it"),
      }, ["name"]), 24, "figures: labelled cells"),
      cards: yes("figures as large cards side by side, not as a list"), across: { type: "integer", minimum: 1, maximum: 8, description: "cards in a row" },
      name: str("table: its name for formulas and charts; no other has it", 40), sql: { type: "string", maxLength: 6000, description: "table: its rows, as in look_up" }, ask: { ...ask, description: "table: its rows, as in ask_rows" }, rows: many(many(str(), 30), 500, "table: rows the person dictated, or of symbols, by columns"),
      columns: many(obj({
        from: str("the column of the query"), head: str("its head", 60), formula: str("worked out in each row, such as [Made]/[Plan]", 1000), spark: many(str(), 31, "a small line drawn over the columns of these heads"),
        format: FORMAT, unit: UNIT, total: one([...Object.keys(TOTALS), "same"], "under it; same = its own formula over the totals"), width: { type: "number", minimum: 3, maximum: 80 }, fill: str(COLOR, 10), ink: str(COLOR, 10), bold: { type: "boolean" }, align: one(["left", "center", "right"]),
      }), 40, "table: all of the query's when left out"),
      group: str("table: a head; its rows stand together with a subtotal under each"), banded: { type: "boolean" }, lines: one(["rows", "grid", "none"]),
      marks: many(obj({ column: str("a head"), when: one(MARK_OPERATORS), value: str("a word, a symbol or a number the person said"), to: str("the other end of between"), color: str(`${Object.keys(MARK_COLORS).join(", ")}, or #RRGGBB`, 10), whole_row: { type: "boolean" } }, ["column", "when", "color"]), 12, "table: cells coloured by a rule"),
      bars: many(str(), 8, "table: heads whose cells hold bars"), scale: many(obj({ column: str(), better: one(["higher", "lower"]) }, ["column", "better"]), 8, "table: red to green"),
      form: one(FORMS), table: str("chart: the table it draws"), x: str("chart: the head of its names"), series: many(obj({ column: str("a head"), as: one(["bar", "line", "area"], "in a combo"), color: str(COLOR, 10) }, ["column"]), 10),
      stacked: { type: "boolean" }, sideways: yes("bars lying"), labels: yes("the figures written on it"), tall: { type: "integer", minimum: 8, maximum: 40, description: "chart: rows it takes" },
    }, ["kind"]) },
  }, ["name", "blocks"]) },
}, ["title", "sheets"]);

// ------------------------------------------------------------- what is laid out

export interface CellStyle { fill?: string; ink?: string; bold?: boolean; italic?: boolean; size?: number; align?: "left" | "center" | "right"; wrap?: boolean; /** Its lines stand in the middle of the row, as a title's. */ middle?: boolean; line?: "bottom" | "top" | "box" | "head"; lineInk?: string; /** A white edge at its end, to part it from the card beside it. */ part?: boolean }
export interface PlanCell { v: Cell; f?: string; fmt?: string; s: CellStyle; link?: string }
export interface PlanRule { from: [number, number]; to: [number, number]; mark?: Omit<MadeMark, "value" | "to" | "column" | "color"> & { ref: string; value?: number; value2?: number; text?: string; fill: string; ink: string }; scale?: "higher" | "lower"; bar?: string }
export interface PlanSheet {
  name: string; hidden: boolean; rtl: boolean; grid: boolean; landscape: boolean; font: string;
  /** By "row,column", from 1. */ cells: Map<string, PlanCell>; widths: number[]; heights: Map<number, number>; merges: [number, number, number, number][];
  freeze: number; filter: [number, number, number, number] | null; outline: Set<number>;
  rules: PlanRule[]; lists: { at: string; source: string }[]; charts: NativeChart[]; sparks: NativeSparks[];
}
/** The rows of a table by their columns. */
export interface Rows { columns: { id: string; label: string; format: Format }[]; rows: readonly Record<string, unknown>[] }
export interface MadeWith {
  /** The rows of the table blocks that are read. */ rows: ReadonlyMap<MadeBlock, Rows>;
  /** A typed value: a symbol as what it stands for, a number only as the person said it. */ value(said: string): Cell | { day: string };
  /** Words with their symbols filled in; refuses a figure nobody gave. */ words(said: string): string;
  /** A formula with its symbols filled in, its numbers checked. */ formula(said: string): string;
}
export interface MadePlan { title: string; /** Not every value of its lists was tried in the formulas. */ untried?: true; sheets: PlanSheet[]; /** What the tables and figures hold, for the model's own words. */ told: { sheet: string; tables: { name: string; heads: string[]; rows: number }[]; figures: { name: string; v: Cell; format: Format }[] }[] }

const ROWS_IN_ALL = 6000, SHEETS_MOST = 30, WORK_MOST = 12_000_000, COLS_MOST = 120, ROW_LAST = 9000;
const SERIES = DEFAULT_EXCEL_LOOK.series;
const hex = (c: string): string => c.replace("#", "").toUpperCase();
/** A colour the person named, by its use: a theme's own word or its number. */
function colorOf(said: string | undefined, use: "header" | "light" | "ink"): string | undefined {
  if (!said) return undefined;
  const t = SHEET_THEMES[said.toLowerCase() as keyof typeof SHEET_THEMES];
  if (t) return hex(t[use]);
  if (/^#?[0-9a-f]{6}$/i.test(said)) return hex(said);
  const plain = ({ white: "FFFFFF", black: "111827", yellow: "FFEB84", amber: "FFF2CC", grey: "4A5462", navy: "1F3864", teal: "00A3A3", pink: "E87BA4" } as Record<string, string>)[said.toLowerCase()];
  if (plain) return plain;
  throw new Refused(`"${said}" is no colour here. Give it as #RRGGBB.`);
}
const parts = (c: string) => [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
/** Words on a colour: dark on a light one and white on a dark one. */
export const inkOn = (fill: string): string => { const [r, g, b] = parts(fill).map((x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? "1F2937" : "FFFFFF"; };
/** A colour thinned with white. */
const soft = (c: string, k: number): string => parts(c).map((x) => Math.round(x + (255 - x) * k).toString(16).padStart(2, "0")).join("").toUpperCase();

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const at = (r: number, c: number) => `${columnLetter(c)}${r}`;
const fixed = (r: number, c: number) => `$${columnLetter(c)}$${r}`;
const quotedSheet = (name: string) => `'${name.replace(/'/g, "''")}'`;
const headOf = (id: string): string => { const s = id.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };

interface Col { head: string; spec: MadeColumn; fmt: string; format: Format; numeric: boolean; node: Node | null; spark: number[]; /** By row of the body. */ data: (Cell | undefined)[]; busy: Set<number> }
interface Tab { name: string; block: MadeBlock; sheet: SheetWork; cols: Col[]; n: number; groups: { label: string; from: number; to: number }[]; top: number; left: number; body: number; /** The row of the file of each row of data. */ rowAt: number[]; total: number | null }
interface Fig { item: FigureItem; sheet: SheetWork; r: number; c: number; node: Node | null; v: Cell; fmt: string; format: Format; done: boolean; busy: boolean }
interface SheetWork { plan: PlanSheet; spec: MadeSheet; tabs: Tab[]; figs: Map<string, Fig>; full: [number, number, number][]; alone: boolean }

function formatOf(f: Format | undefined, asked: MadeFormat | undefined, unit: string | undefined, values: readonly (Cell | undefined)[]): string {
  const fmt = asked ? MADE_FORMATS[asked] : f === "pct" ? "0%" : f === "day" ? MADE_FORMATS.day : f === "hours" || values.some((v) => typeof v === "number" && !Number.isInteger(v)) ? "#,##0.0" : values.some((v) => typeof v === "number") || f === "int" || f === "num" ? "#,##0" : "General";
  return unit?.trim() && fmt !== "@" ? `${fmt}" ${unit.trim().replace(/["\\]/g, "")}"` : fmt;
}

/** A list to choose from, by its sheet and name. */
interface Choice { sheet: number; name: string; values: Cell[] }
/** How long the other choices of the lists are tried, in milliseconds. */
const TRY_MOST = 2500;

/** The whole file as cells, or why it cannot be made as it was said. Its formulas are worked out for each value of each
 *  list, not for the first one alone: what is chosen in Excel must not turn a cell into an error. */
export function planBook(spec: MadeBookIn, w: MadeWith): MadePlan {
  const lists: Choice[] = [], plan = planWith(spec, w, null, lists), until = Date.now() + TRY_MOST;
  const formulas = plan.sheets.some((s) => [...s.cells.values()].some((c) => c.f));
  for (const c of formulas ? lists : []) for (const v of c.values.slice(1)) {
    if (Date.now() > until) return { ...plan, untried: true };
    try { planWith(spec, w, { sheet: c.sheet, name: c.name, values: [v] }, []); }
    catch (e) { if (e instanceof Refused) throw new Refused(`With "${String(v)}" chosen in "${c.name}": ${e.message}`); throw e; }
  }
  return plan;
}

/** `chosen`: a list that stands on another value than its first. `choices`: takes the lists there are. */
function planWith(spec: MadeBookIn, w: MadeWith, chosen: Choice | null, choices: Choice[]): MadePlan {
  const main = colorOf(spec.color, "header") ?? EXCEL_THEME.brand, font = spec.font?.trim() || EXCEL_THEME.font;
  const charts: { s: SheetWork; b: MadeBlock; at: NativeChart["at"]; color: string }[] = [];
  const titles = new Set<PlanCell>();
  let work = 0;
  const step = () => { if (++work > WORK_MOST) throw new Refused("The formulas have too much to work out. Read fewer rows, or let the query count."); };

  // a sheet of its own for each value of a column
  type Only = { table: string; column: string; value: string } | null;
  const specs = spec.sheets.flatMap((s): { sheet: MadeSheet; only: Only }[] => {
    if (!s.split) return [{ sheet: s, only: null }];
    const { table, column } = s.split, block = s.blocks.find((b) => b.kind === "table" && b.name && same(b.name, table)), got = block && w.rows.get(block);
    if (!got) throw new Refused(`"split" names the table "${table}", which is no table with rows of its own on this sheet.`);
    const id = idOf(got, block, column), values = [...new Set(got.rows.map((r) => String(r[id] ?? "").trim()))].filter(Boolean);
    if (!values.length) throw new Refused(`"split" finds no value in "${column}".`);
    return values.map((value) => ({ sheet: { ...s, name: value }, only: { table, column: id, value } }));
  });
  if (specs.length > SHEETS_MOST) throw new Refused("That makes too many sheets. Split by something with fewer values.");
  const names = sheetNamesOf([...specs.map((s) => (s.only ? s.only.value : w.words(s.sheet.name))), "Lists"]), lists: Cell[][] = [];

  const sheets: SheetWork[] = specs.map(({ sheet }, i) => ({
    spec: sheet, tabs: [], figs: new Map(), full: [], alone: sheet.blocks.length === 1 && sheet.blocks[0].kind === "table",
    plan: { name: names[i], hidden: false, rtl: !!sheet.right_to_left, grid: !!sheet.grid, landscape: !!sheet.landscape, font, cells: new Map(), widths: [], heights: new Map(), merges: [], freeze: 0, filter: null, outline: new Set(), rules: [], lists: [], charts: [], sparks: [] },
  }));

  // ------------------------------------------------------- the tables' own rows
  let all = 0;
  const made = new Map<MadeBlock, Map<SheetWork, Tab>>();
  specs.forEach(({ sheet, only }, i) => {
    for (const b of sheet.blocks) {
      if (b.kind !== "table") continue;
      const t = tableOf(b, sheets[i], only && b.name && same(b.name, only.table) ? only : null);
      if (sheets[i].tabs.some((x) => same(x.name, t.name)) || (!sheet.split && sheets.some((s) => !s.spec.split && s.tabs.some((x) => same(x.name, t.name))))) throw new Refused(`Two tables are called "${t.name}". Give each a name of its own.`);
      all += t.n;
      if (all > ROWS_IN_ALL) throw new Refused("The file holds too many rows. Narrow the queries, or let them count.");
      sheets[i].tabs.push(t);
      made.set(b, (made.get(b) ?? new Map()).set(sheets[i], t));
    }
  });

  function idOf(got: Rows, block: MadeBlock, head: string): string {
    const spec_ = block.columns?.find((c) => c.head && same(c.head, head))?.from, id = got.columns.find((c) => same(c.id, spec_ ?? head) || (!spec_ && same(c.label, head)))?.id;
    if (!id) throw new Refused(`The rows have no column "${spec_ ?? head}". They have: ${got.columns.map((c) => c.id).join(", ")}.`);
    return id;
  }

  function tableOf(b: MadeBlock, sheet: SheetWork, only: { column: string; value: string } | null): Tab {
    const name = b.name?.trim() || `Table ${sheets.reduce((n, s) => n + s.tabs.length, 0) + 1}`, got = w.rows.get(b);
    const rows = got ? got.rows.filter((r) => !only || String(r[only.column] ?? "").trim() === only.value) : [], typed = b.rows ?? [];
    if (!got && !b.rows) throw new Refused(`The table "${name}" has no rows: give sql, ask or rows.`);
    const n = got ? rows.length : typed.length;
    if (!n) throw new Refused(`The table "${name}" would be empty: nothing recorded fits it. Say so to the person, or read it otherwise.`);
    const specs_: MadeColumn[] = b.columns?.length ? b.columns : got ? got.columns.map((c) => ({ from: c.id })) : [];
    if (!specs_.length) throw new Refused(`Name the columns of "${name}".`);
    let typedAt = 0;
    const cols = specs_.map((c): Col => {
      const node = c.formula ? parsed(c.formula, `the column "${c.head ?? ""}"`) : null;
      let data: (Cell | undefined)[] = Array(n).fill(undefined), format: Format | undefined, head = c.head ? w.words(c.head) : "";
      if (!node && !c.spark?.length) {
        if (got) {
          const id = idOf(got, { ...b, columns: undefined }, c.from ?? c.head ?? ""), src = got.columns.find((x) => x.id === id)!;
          format = src.format;
          head ||= src.label === src.id ? headOf(src.id) : src.label;
          data = rows.map((r) => plainOf(r[id], src.format));
        } else {
          const k = typedAt++;
          data = typed.map((r) => { const v = r[k] === undefined || r[k] === "" ? null : w.value(r[k]); if (v && typeof v === "object") { format = "day"; return serialOfDay(v.day); } return v; });
        }
      }
      if (!head) throw new Refused(`A column of "${name}" has no head.`);
      return { head, spec: c, node, spark: [], data, format: format ?? "text", fmt: "", numeric: false, busy: new Set() };
    });
    for (const c of cols) {
      if (cols.some((x) => x !== c && same(x.head, c.head))) throw new Refused(`Two columns of "${name}" are called "${c.head}".`);
      c.spark = (c.spec.spark ?? []).map((h) => { const k = cols.findIndex((x) => same(x.head, h)); if (k < 0) throw new Refused(`There is no column "${h}" to draw in "${name}".`); return k; });
    }
    const tab: Tab = { name, block: b, sheet, cols, n, groups: [], top: 0, left: 0, body: 0, rowAt: [], total: null };
    if (b.group) {
      const g = cols.find((c) => same(c.head, b.group!));
      if (!g || g.node) throw new Refused(`"group" names no column of "${name}" that comes from its rows.`);
      const order = [...new Set(g.data.map((v) => String(v ?? "")))], by = [...g.data.keys()].sort((a, z) => order.indexOf(String(g.data[a] ?? "")) - order.indexOf(String(g.data[z] ?? "")) || a - z);
      for (const c of cols) c.data = by.map((k) => c.data[k]);
      for (let k = 0; k < n; k++) { const label = String(g.data[k] ?? ""), last = tab.groups[tab.groups.length - 1]; if (last?.label === label) last.to = k; else tab.groups.push({ label, from: k, to: k }); }
    }
    return tab;
  }

  function parsed(said: string, of: string): Node {
    try { return readFormula(w.formula(said)); } catch (e) { if (e instanceof FormulaError) throw new Refused(`The formula of ${of}: ${e.message}`); throw e; }
  }

  // ------------------------------------------------------- where each block stands
  for (const s of sheets) place(s);

  function place(s: SheetWork): void {
    const edge = s.alone ? 1 : 2;
    const taken: [number, number, number, number, string][] = [];
    let band = { top: edge, bottom: edge - 1, next: edge };
    s.spec.blocks.forEach((b, i) => {
      const set = b.at ? cellAt(b.at) : null;
      if (!set && !b.beside && i) band = { top: band.bottom + 2, bottom: band.bottom + 1, next: edge };
      const [top, left] = set ?? [band.top, band.next];
      const [rows, cols] = put(s, b, top, left);
      const box: [number, number, number, number, string] = [top, left, top + rows - 1, left + cols - 1, b.name ?? b.text?.slice(0, 20) ?? b.kind];
      const hit = taken.find((t) => box[0] <= t[2] && t[0] <= box[2] && box[1] <= t[3] && t[1] <= box[3]);
      if (hit) throw new Refused(`On "${s.plan.name}" the ${b.kind} "${box[4]}" at ${at(top, left)} would stand over "${hit[4]}", which takes ${at(hit[0], hit[1])} to ${at(hit[2], hit[3])}. Leave out "at", or move it.`);
      if (box[2] > ROW_LAST || box[3] > COLS_MOST) throw new Refused("The sheet grows too large. Put less on it.");
      taken.push(box);
      if (!set) { band.bottom = Math.max(band.bottom, box[2]); band.next = box[3] + 2; }
    });
    // a title runs over all that stands under it
    const last = Math.max(...taken.map((t) => t[3]));
    for (const [r, c, to] of s.full) { const end = Math.max(to, last), look = s.plan.cells.get(`${r},${c}`)!; for (let x = c + 1; x <= end; x++) s.plan.cells.set(`${r},${x}`, { v: null, s: look.s }); if (end > c) s.plan.merges.push([r, c, r, end]); }
    if (!s.alone) s.plan.widths[0] = 2;
  }

  function cellAt(said: string): [number, number] {
    const m = /^([A-Z]{1,2})([1-9]\d{0,3})$/i.exec(said.trim());
    if (!m) throw new Refused(`"${said}" is no cell such as H3.`);
    return [Number(m[2]), [...m[1].toUpperCase()].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0)];
  }

  /** Puts a block down and answers the rows and columns it takes. Tables and figures get their values afterwards. */
  function put(s: SheetWork, b: MadeBlock, top: number, left: number): [number, number] {
    const { plan } = s, set = (r: number, c: number, v: Cell, st: CellStyle, more: Partial<PlanCell> = {}) => plan.cells.set(`${r},${c}`, { v, s: st, ...more });
    const wide = (c: number, chars: number) => { plan.widths[c - 1] = Math.max(plan.widths[c - 1] ?? 0, chars); };
    const fill = colorOf(b.color, b.kind === "text" ? "light" : "header"), ink = colorOf(b.ink, "ink");
    if (b.kind === "title") {
      const text = w.words(b.text ?? ""), size = b.size ?? 18, on = fill ?? main;
      if (!text) throw new Refused("A title has no text.");
      set(top, left, text, { fill: on, ink: ink ?? inkOn(on), bold: b.bold ?? true, size, align: b.align ?? "center" });
      titles.add(plan.cells.get(`${top},${left}`)!);
      plan.heights.set(top, Math.round(size * 1.9));
      if (b.wide) { for (let x = 1; x < b.wide; x++) set(top, left + x, null, { fill: on }); if (b.wide > 1) plan.merges.push([top, left, top, left + b.wide - 1]); }
      else s.full.push([top, left, left]);
      return [1, b.wide ?? 1];
    }
    if (b.kind === "text") {
      const text = w.words(b.text ?? ""), size = b.size ?? 10, cols = b.wide ?? 6;
      if (!text) throw new Refused("A text has no words.");
      const st: CellStyle = { ...(fill && { fill }), ink: ink ?? (fill ? inkOn(fill) : "374151"), size, wrap: true, ...(b.bold && { bold: true }), ...(b.align && { align: b.align }) };
      for (let x = 0; x < cols; x++) set(top, left + x, x ? null : text, st);
      if (cols > 1) plan.merges.push([top, left, top, left + cols - 1]);
      const lines = text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil((l.length * size) / (cols * 11 * 10))), 0);
      plan.heights.set(top, Math.min(400, Math.round(lines * size * 1.55 + 4)));
      return [1, cols];
    }
    if (b.kind === "links") {
      const others = sheets.filter((x) => x !== s);
      if (!others.length) throw new Refused("There is no other sheet to link to.");
      others.forEach((x, k) => { set(top + k, left, x.plan.name, { ink: fill ?? main, bold: true, line: "bottom", lineInk: EXCEL_THEME.rule }, { link: `${quotedSheet(x.plan.name)}!A1` }); wide(left, x.plan.name.length + 4); });
      return [others.length, 1];
    }
    if (b.kind === "figures") return putFigures(s, b, top, left, fill ?? main);
    if (b.kind === "table") return putTable(s, b, top, left, fill ?? main, ink);
    const cols = chartWide(plan, left, b.wide), rows = b.tall ?? 16;
    charts.push({ s, b, at: { col: left - 1, row: top - 1, cols, rows }, color: fill ?? main });
    return [rows, cols];
  }

  function putFigures(s: SheetWork, b: MadeBlock, top: number, left: number, color: string): [number, number] {
    const items = b.items ?? [], { plan } = s;
    if (!items.length) throw new Refused("figures has no items.");
    const across = Math.min(b.across ?? 4, items.length), rowsOf = items.some((x) => x.note) ? 3 : 2;
    let head = 0;
    if (b.text) { plan.cells.set(`${top},${left}`, { v: w.words(b.text), s: { bold: true, size: 12, ink: color } }); head = 1; }
    items.forEach((item, k) => {
      const name = w.words(item.name);
      if ([...s.figs.keys()].some((x) => same(x, name))) throw new Refused(`Two figures of "${plan.name}" are called "${name}".`);
      if (!item.formula && !item.choose && item.value === undefined) throw new Refused(`The figure "${name}" has no value, formula or choose.`);
      const r = b.cards ? top + head + Math.floor(k / across) * (rowsOf + 1) : top + head + k, c = b.cards ? left + (k % across) * 2 : left;
      const fig: Fig = { item, sheet: s, r: b.cards ? r + 1 : r, c: b.cards ? c : c + 1, node: item.formula ? parsed(item.formula, `"${name}"`) : null, v: null, fmt: "General", format: "text", done: false, busy: false };
      if (!item.formula && item.value !== undefined) { const v = w.value(item.value); if (v && typeof v === "object") { fig.v = serialOfDay(v.day); fig.format = "day"; } else fig.v = v; }
      s.figs.set(name, fig);
      const edge: CellStyle = { line: "bottom", lineInk: EXCEL_THEME.rule };
      if (b.cards) {
        const on = soft(color, 0.9), put_ = (row: number, v: Cell, st: CellStyle) => { plan.cells.set(`${row},${c}`, { v, s: { fill: on, align: "center", ...st } }); plan.cells.set(`${row},${c + 1}`, { v: null, s: { fill: on, part: true, ...(st.line && { line: st.line, lineInk: st.lineInk }) } }); plan.merges.push([row, c, row, c + 1]); };
        put_(r, name, { ink: "4B5563", size: 9, line: "top", lineInk: color });
        put_(r + 1, null, { ink: color, bold: true, size: 20 });
        plan.heights.set(r + 1, 34);
        if (rowsOf === 3) {
          const note = item.note ? w.words(item.note) : null, lines = Math.ceil((note?.length ?? 0) / 26);
          put_(r + 2, note, { ink: "6B7280", size: 8, ...(lines > 1 && { wrap: true, middle: true }) });
          if (lines > 1) plan.heights.set(r + 2, Math.max(plan.heights.get(r + 2) ?? 0, 4 + 12 * lines));
        }
        for (const x of [c, c + 1]) plan.widths[x - 1] = Math.max(plan.widths[x - 1] ?? 0, 11);
      } else {
        plan.cells.set(`${r},${c}`, { v: name, s: { ink: "374151", ...edge } });
        plan.cells.set(`${r},${c + 1}`, { v: null, s: { bold: true, ink: "111827", align: "center", ...(item.choose ? { fill: "FFF7D6", line: "box", lineInk: "D9A800" } : edge) } });
        if (item.note) plan.cells.set(`${r},${c + 2}`, { v: w.words(item.note), s: { ink: "6B7280", size: 9 } });
        plan.widths[c - 1] = Math.max(plan.widths[c - 1] ?? 0, Math.min(40, name.length + 3));
        plan.widths[c] = Math.max(plan.widths[c] ?? 0, 16);
      }
    });
    const lines = Math.ceil(items.length / across);
    return b.cards ? [head + lines * rowsOf + (lines - 1), across * 2] : [head + items.length, items.some((x) => x.note) ? 3 : 2];
  }

  function putTable(s: SheetWork, b: MadeBlock, top: number, left: number, color: string, ink: string | undefined): [number, number] {
    const t = made.get(b)!.get(s)!, { plan } = s;
    let r = top;
    if (b.text) { plan.cells.set(`${r},${left}`, { v: w.words(b.text), s: { bold: true, size: 13, ink: color === "FFFFFF" ? "111827" : color } }); plan.heights.set(r, 22); r++; }
    t.top = r; t.left = left; t.body = r + 1;
    t.cols.forEach((c, k) => plan.cells.set(`${r},${left + k}`, { v: c.head, s: { fill: color, ink: ink ?? inkOn(color), bold: true, wrap: true, line: "head", lineInk: color } }));
    plan.heights.set(r, 30);
    let row = t.body;
    if (t.groups.length) for (const g of t.groups) { for (let k = g.from; k <= g.to; k++) { t.rowAt[k] = row; plan.outline.add(row); row++; } row++; }
    else for (let k = 0; k < t.n; k++) t.rowAt[k] = row++;
    const last = t.rowAt[t.n - 1];
    if (t.cols.some((c) => c.spec.total)) t.total = row++;
    if (!plan.filter && !t.groups.length) plan.filter = [r, left, last, left + t.cols.length - 1];
    if (!plan.freeze && s.spec.freeze !== false && r <= 12) plan.freeze = r;
    // wide enough for a chart to be measured against; the last word is after the formulas are worked out
    t.cols.forEach((c, k) => { plan.widths[left + k - 1] = Math.max(plan.widths[left + k - 1] ?? 0, c.spec.width ?? 11); });
    return [row - top, t.cols.length];
  }

  // ------------------------------------------------------- the formulas
  const otherSheet = (said: string): SheetWork | undefined => sheets.find((s) => !s.spec.split && (same(s.plan.name, said) || same(s.spec.name, said)));
  function tableNamed(s: SheetWork, said: string): Tab {
    const own = s.tabs.find((t) => same(t.name, said)) ?? sheets.filter((x) => !x.spec.split).flatMap((x) => x.tabs).find((t) => same(t.name, said)), sheet = own ? undefined : otherSheet(said), only = sheet?.tabs.length === 1 ? sheet.tabs[0] : own;
    if (!only) throw new Refused(`There is no table "${said}". The tables are: ${sheets.flatMap((x) => x.tabs.map((t) => t.name)).join(", ")}.`);
    return only;
  }
  const colOf = (t: Tab, head: string): number => { const k = t.cols.findIndex((c) => same(c.head, head)); if (k < 0) throw new Refused(`"${t.name}" has no column "${head}". It has: ${t.cols.map((c) => c.head).join(", ")}.`); return k; };
  const rangeOf = (from: SheetWork, t: Tab, k: number) => `${from === t.sheet ? "" : `${quotedSheet(t.sheet.plan.name)}!`}${fixed(t.rowAt[0], t.left + k)}:${fixed(t.rowAt[t.n - 1], t.left + k)}`;
  const whole = (from: SheetWork, said: string, head: string) => {
    const t = tableNamed(from, said), k = colOf(t, head);
    if (t.groups.length) throw new Refused(`"${t.name}" has subtotals among its rows, so no formula reads its columns. Put the same rows in another table without group.`);
    return { whole: true as const, cells: () => t.cols[k].data.map((_, i) => cellOf(t, k, i)), at: rangeOf(from, t, k) };
  };
  const pickOf = (from: SheetWork, sheet: string | null, name: string) => {
    const s = sheet ? otherSheet(sheet) : [from, ...sheets.filter((x) => x !== from && !x.spec.split)].find((x) => [...x.figs.keys()].some((k) => same(k, name)));
    const f = s && [...s.figs].find(([k]) => same(k, name))?.[1];
    return f ? { cell: () => figOf(f), at: `${f.sheet === from ? "" : `${quotedSheet(f.sheet.plan.name)}!`}${fixed(f.r, f.c)}` } : null;
  };
  const placeOf = (from: SheetWork, row: ((head: string) => { cell: () => Cell; at: string } | null) | null): Place => ({
    column: (sheet, head) => { if (sheet) return whole(from, sheet, head); const c = row?.(head); if (c) return { whole: false, ...c }; const t = from.tabs.length === 1 && !row ? from.tabs[0] : null; return t ? whole(from, t.name, head) : null; },
    pick: (sheet, name) => pickOf(from, sheet, name),
  });
  const rowPlace = (t: Tab, i: number): Place => placeOf(t.sheet, (head) => { const k = t.cols.findIndex((c) => same(c.head, head)); return k < 0 ? null : { cell: () => cellOf(t, k, i), at: at(t.rowAt[i], t.left + k) }; });
  function worked(node: Node, p: Place, of: string): Cell {
    try { return workFormula(node, p); } catch (e) { if (e instanceof FormulaError) throw new Refused(`The formula of ${of}: ${e.message}.`); throw e; }
  }
  function cellOf(t: Tab, k: number, i: number): Cell {
    const c = t.cols[k];
    step();
    if (c.data[i] !== undefined) return c.data[i]!;
    if (!c.node) return null;
    if (c.busy.has(i)) throw new Refused(`The formula of "${c.head}" comes back to itself.`);
    c.busy.add(i);
    const v = worked(c.node, rowPlace(t, i), `"${c.head}"`);
    c.busy.delete(i);
    return (c.data[i] = v);
  }
  function figOf(f: Fig): Cell {
    if (f.done || !f.node) return f.v;
    if (f.busy) throw new Refused(`The formula of "${f.item.name}" comes back to itself.`);
    f.busy = true;
    f.v = worked(f.node, placeOf(f.sheet, null), `"${f.item.name}"`);
    f.busy = false; f.done = true;
    return f.v;
  }

  /** The words of a column that stand beside the most in its table: a file that opens on a nearly empty choice looks broken. */
  function busiestOf(s: SheetWork, column: string): Cell | undefined {
    const [, table, head] = /^\[?([^[\]]+)!([^[\]!]+)\]?$/.exec(column.trim())!, t = tableNamed(s, table), of = t.cols[colOf(t, head)], sums = new Map<Cell, number>();
    const measure = t.cols.find((c) => c !== of && !c.node && c.format !== "day" && c.format !== "pct" && c.data.some((v) => typeof v === "number"));
    if (!measure || of.data.some((v) => typeof v === "number")) return undefined;
    of.data.forEach((v, i) => { if (v) sums.set(v, (sums.get(v) ?? 0) + Number(measure.data[i] ?? 0)); });
    return [...sums].sort((a, z) => z[1] - a[1])[0]?.[0];
  }

  // the lists come first: a formula may stand on the value chosen
  for (const s of sheets) for (const [name, f] of s.figs) {
    const ch = f.item.choose;
    if (!ch) continue;
    let values: Cell[];
    if (ch.column) {
      const m = /^\[?([^[\]]+)!([^[\]!]+)\]?$/.exec(ch.column.trim());
      if (!m) throw new Refused(`"choose" of "${name}" names its column as [Table!Head].`);
      const t = tableNamed(s, m[1]), k = colOf(t, m[2]);
      if (t.cols[k].node) throw new Refused(`"choose" of "${name}" takes a column that comes from rows, not a formula.`);
      values = [...new Set(t.cols[k].data.filter((v): v is Cell => v !== null && v !== undefined && v !== ""))].sort((a, z) => (typeof a === "number" && typeof z === "number" ? a - z : String(a).localeCompare(String(z))));
      f.format = t.cols[k].format;
    } else values = (ch.values ?? []).map((v) => { const x = w.value(v); return x && typeof x === "object" ? serialOfDay(x.day) : x; });
    if (!values.length) throw new Refused(`"${name}" has nothing to choose from.`);
    if (f.item.value === undefined) f.v = (ch.column && busiestOf(s, ch.column)) ?? values[0];
    else if (!values.includes(f.v) && f.item.value !== "") throw new Refused(`"${name}" starts with a value that is not in its list.`);
    lists.push(values);
    const sheet = sheets.indexOf(s);
    // the value it starts with is tried already
    choices.push({ sheet, name, values: [f.v, ...values.filter((v) => v !== f.v)] });
    if (chosen?.sheet === sheet && chosen.name === name) f.v = chosen.values[0];
    f.done = true;
    s.plan.lists.push({ at: at(f.r, f.c), source: `'${names[names.length - 1]}'!$${columnLetter(lists.length)}$1:$${columnLetter(lists.length)}$${values.length}` });
  }

  // ------------------------------------------------------- the values into their cells
  for (const s of sheets) {
    for (const [name, f] of s.figs) {
      const v = figOf(f), cell = s.plan.cells.get(`${f.r},${f.c}`)!;
      const share = !!f.node && typeof v === "number" && f.item.format?.startsWith("share");
      if (f.format === "text" && typeof v === "number") f.format = share ? "pct" : f.item.format === "day" || f.item.format === "short_day" ? "day" : Number.isInteger(v) ? "int" : "num";
      cell.v = v;
      cell.fmt = formatOf(f.format, f.item.format, f.item.unit, [v]);
      if (f.node) try { cell.f = writeFormula(f.node, placeOf(s, null)); } catch (e) { if (e instanceof FormulaError) throw new Refused(`The formula of "${name}": ${e.message}`); throw e; }
    }
    for (const t of s.tabs) fillTable(t);
  }

  function fillTable(t: Tab): void {
    const { plan } = t.sheet, b = t.block, color = colorOf(b.color, "header") ?? main, bandOn = b.banded ?? true, zebra = color === EXCEL_THEME.brand ? hex(BAND_FILL) : soft(color, 0.94);
    const lineOf = (st: CellStyle): CellStyle => (b.lines === "none" ? st : { ...st, line: b.lines === "grid" ? "box" : "bottom", lineInk: b.lines === "grid" ? soft(color, 0.6) : EXCEL_THEME.rule });
    t.cols.forEach((c, k) => {
      const vals = Array.from({ length: t.n }, (_, i) => cellOf(t, k, i)), x = t.left + k;
      c.numeric = vals.some((v) => typeof v === "number") && vals.every((v) => v === null || typeof v === "number");
      if (c.node && c.numeric) c.format = c.spec.format?.startsWith("share") ? "pct" : c.spec.format === "day" || c.spec.format === "short_day" ? "day" : vals.every((v) => v === null || Number.isInteger(v)) ? "int" : "num";
      c.fmt = formatOf(c.format, c.spec.format, c.spec.unit, vals);
      const align = c.spec.align ?? (plan.rtl || c.format === "day" ? "center" : c.numeric ? "right" : "left"), own = colorOf(c.spec.fill, "light"), ink = colorOf(c.spec.ink, "ink") ?? (own ? inkOn(own) : undefined);
      const style = (i: number): CellStyle => ({ ...(own ? { fill: own } : bandOn && i % 2 === 1 ? { fill: zebra } : {}), ...(ink && { ink }), ...(c.spec.bold && { bold: true }), align });
      Object.assign(plan.cells.get(`${t.top},${x}`)!.s, { align: c.spec.align ?? (plan.rtl || c.format === "day" ? "center" : c.numeric ? "right" : "left") });
      vals.forEach((v, i) => plan.cells.set(`${t.rowAt[i]},${x}`, { v, fmt: c.fmt, s: lineOf(style(i)), ...(c.node && { f: writeFormula(c.node, rowPlace(t, i)) }) }));
      if (c.spark.length) {
        const cols = c.spark.map((y) => t.left + y), a = Math.min(...cols), z = Math.max(...cols);
        if (z - a + 1 !== cols.length) throw new Refused(`The columns drawn in "${c.head}" have to stand side by side.`);
        plan.sparks.push({ kind: "line", color, markers: true, lines: t.rowAt.map((r) => ({ range: `${at(r, a)}:${at(r, z)}`, cell: at(r, x) })) });
      }
      const text = (v: Cell) => (typeof v === "number" ? (c.format === "day" ? 15 : formatNumber(v).length + (/\.0/.test(c.fmt) ? 3 : 0) + (c.spec.unit?.length ?? 0)) : String(v ?? "").length);
      plan.widths[x - 1] = c.spec.width ?? Math.max(t.cols.length > 1 ? plan.widths[x - 1] ?? 0 : 0, Math.min(60, Math.max(9, Math.min(c.head.length, 22) + 4, ...vals.slice(0, 2000).map((v) => text(v) + 3))), c.spark.length ? 16 : 0);
    });
    // words longer than their column stand on more lines, or they run over what is beside them
    t.rowAt.forEach((r) => {
      const lines = Math.max(1, ...t.cols.map((c, k) => { const v = plan.cells.get(`${r},${t.left + k}`)?.v; return typeof v === "string" ? Math.ceil((v.length + 2) / plan.widths[t.left + k - 1]) : 1; }));
      if (lines === 1) return;
      t.cols.forEach((_, k) => { const x = plan.cells.get(`${r},${t.left + k}`)!; if (typeof x.v === "string" && x.v.length + 2 > plan.widths[t.left + k - 1]) x.s = { ...x.s, wrap: true, middle: true }; });
      plan.heights.set(r, Math.max(plan.heights.get(r) ?? 0, Math.min(400, 6 + 14 * lines)));
    });
    // under each group its subtotal, and under all of them the total
    const under = (row: number, from: number, to: number, label: string, last: boolean) => {
      const got = new Map<number, { v: Cell; f: string }>(), on = soft(color, last ? 0.82 : 0.9);
      const cell = (k: number): Cell => {
        const c = t.cols[k], how = c.spec.total;
        if (!how) return null;
        if (got.has(k)) return got.get(k)!.v;
        if (how === "same") {
          if (!c.node) throw new Refused(`"${c.head}" has no formula to use on its totals.`);
          const p = placeOf(t.sheet, (head) => { const y = t.cols.findIndex((z) => same(z.head, head)); return y < 0 ? null : { cell: () => (y === k ? null : cell(y)), at: at(row, t.left + y) }; });
          const got_ = { v: worked(c.node, p, `the total of "${c.head}"`), f: writeFormula(c.node, p) };
          got.set(k, got_);
          return got_.v;
        }
        const vals = c.data.slice(from, to + 1), n = vals.filter((v): v is number => typeof v === "number"), filled = vals.filter((v) => v !== null && v !== undefined && v !== "").length;
        if (how !== "count" && !n.length) return null;
        const v = how === "count" ? filled : how === "sum" ? n.reduce((a, z) => a + z, 0) : how === "average" ? n.reduce((a, z) => a + z, 0) / n.length : how === "smallest" ? Math.min(...n) : Math.max(...n);
        got.set(k, { v, f: `SUBTOTAL(${TOTALS[how]},${at(t.rowAt[from], t.left + k)}:${at(t.rowAt[to], t.left + k)})` });
        return v;
      };
      const named = t.cols.findIndex((c) => !c.spec.total);
      t.cols.forEach((c, k) => {
        cell(k);
        const x = got.get(k), st = plan.cells.get(`${t.rowAt[0]},${t.left + k}`)!.s;
        plan.cells.set(`${row},${t.left + k}`, { v: x?.v ?? (k === named ? label : null), ...(x && { f: x.f, fmt: c.spec.total === "count" ? "#,##0" : c.spec.total === "average" && c.fmt === "#,##0" ? "#,##0.0" : c.fmt }), s: { bold: true, fill: on, ink: inkOn(on) === "FFFFFF" ? "FFFFFF" : "111827", align: st.align, line: "top", lineInk: color } });
      });
    };
    const totalWord = plan.rtl ? "الإجمالي" : "Total";
    for (const g of t.groups) under(t.rowAt[g.to] + 1, g.from, g.to, `${totalWord} ${g.label}`, false);
    if (t.total) under(t.total, 0, t.n - 1, totalWord, true);

    const first = t.rowAt[0], last = t.rowAt[t.n - 1];
    for (const m of b.marks ?? []) {
      const k = colOf(t, m.column), known = MARK_COLORS[m.color.toLowerCase() as keyof typeof MARK_COLORS], fill = known ? hex(known.fill) : colorOf(m.color, "light")!, needs = m.when !== "blank" && m.when !== "notBlank";
      const read = (said: string | undefined): Cell => { const v = said === undefined ? null : w.value(said); return v && typeof v === "object" ? serialOfDay(v.day) : v; };
      const value = needs ? read(m.value) : null, value2 = m.when === "between" ? read(m.to) : null;
      if (needs && (value === null || (m.when === "between" && typeof value2 !== "number") || (["gt", "gte", "lt", "lte", "between"].includes(m.when) && typeof value !== "number"))) throw new Refused(`The mark on "${m.column}" needs ${m.when === "between" ? "two numbers (value, to)" : "a value to compare with"}.`);
      plan.rules.push({ from: [first, m.whole_row ? t.left : t.left + k], to: [last, m.whole_row ? t.left + t.cols.length - 1 : t.left + k], mark: { when: m.when, whole_row: m.whole_row, ref: `$${columnLetter(t.left + k)}${first}`, ...(typeof value === "number" ? { value } : value !== null ? { text: String(value) } : {}), ...(typeof value2 === "number" && { value2 }), fill, ink: known ? hex(known.ink) : inkOn(fill) } });
    }
    for (const x of b.scale ?? []) { const k = colOf(t, x.column); plan.rules.push({ from: [first, t.left + k], to: [last, t.left + k], scale: x.better }); }
    for (const x of b.bars ?? []) { const k = colOf(t, x); plan.rules.push({ from: [first, t.left + k], to: [last, t.left + k], bar: soft(color, 0.62) }); }
  }

  // a title that is longer than what it stands over is written smaller, then on more lines: a middled one is cut at both ends
  for (const { plan } of sheets) for (const [r, c, , end] of plan.merges) {
    const cell = plan.cells.get(`${r},${c}`)!, st = cell.s;
    if (!titles.has(cell) || typeof cell.v !== "string") continue;
    const wide = Array.from({ length: end - c + 1 }, (_, i) => plan.widths[c + i - 1] ?? 9).reduce((a, z) => a + z, 0), asked = st.size ?? 18;
    // a letter of a bold title takes about an eighth more than its share of the sheet's own letters of 11
    const linesAt = (size: number) => Math.ceil((cell.v as string).length * size * 1.15 / 11 / Math.max(1, wide - 2));
    if (linesAt(asked) === 1) continue;
    const size = Math.max(Math.min(12, asked), Math.min(asked, Math.floor(((wide - 2) * 11) / 1.15 / cell.v.length))), lines = linesAt(size);
    plan.cells.set(`${r},${c}`, { ...cell, s: { ...st, size, ...(lines > 1 && { wrap: true, middle: true }) } });
    plan.heights.set(r, Math.min(400, Math.round(size * (lines > 1 ? 1.5 * lines + 0.6 : 1.9))));
  }
  for (const { s, b, at: box, color } of charts) s.plan.charts.push(chartOf(s, b, box, color));

  function chartOf(s: SheetWork, b: MadeBlock, box: NativeChart["at"], color: string): NativeChart {
    if (!b.table) throw new Refused("A chart names the table it draws.");
    const t = tableNamed(s, b.table), form = b.form ?? "bar", series = b.series ?? [];
    if (t.groups.length) throw new Refused(`"${t.name}" has subtotals among its rows. Draw a table without group.`);
    if (!series.length || !b.x) throw new Refused("A chart names x and its series.");
    const round = form === "pie" || form === "doughnut", x = colOf(t, b.x), palette = [color, ...SERIES.filter((c) => c !== color)];
    if (round && (series.length > 1 || t.n > 12)) throw new Refused("A pie draws one column of few rows. Take bars, or a smaller table.");
    if (t.n > 400) throw new Refused("A chart of so many rows cannot be read. Draw a smaller table.");
    const drawn = series.map((y, i) => {
      const k = colOf(t, y.column);
      if (!t.cols[k].numeric) throw new Refused(`"${y.column}" holds no figures to draw.`);
      return { col: columnLetter(t.left + k), nameRow: t.top, kind: form === "combo" ? y.as ?? (i ? "line" as const : "bar" as const) : form === "line" || form === "area" ? form : "bar" as const, color: colorOf(y.color, "header") ?? palette[i % palette.length], ...(form === "combo" && (y.as ?? (i ? "line" : "bar")) !== "bar" && { bare: true }), ...(form === "scatter" && { xCol: columnLetter(t.left + x) }) };
    });
    const fmt = t.cols[colOf(t, series[0].column)].fmt, slices = round ? Array.from({ length: t.n }, (_, i) => palette[i % palette.length]) : null;
    return {
      form, title: b.text ? w.words(b.text) : series.map((y) => y.column).join(", "), catCol: columnLetter(t.left + x), from: t.rowAt[0], to: t.rowAt[t.n - 1], series: drawn, at: box,
      ...(b.stacked && { stacked: true }), ...(b.sideways && { horizontal: true }), labels: b.labels ?? t.n <= 16, ...(fmt !== "General" && { numFmt: fmt }), ...(t.cols[x].format === "day" && { catFmt: MADE_FORMATS.short_day }), ...(slices && { colors: slices, inks: slices.map(inkOn) }), ...(t.sheet !== s && { source: t.sheet.plan.name }),
    };
  }

  const out = sheets.map((s) => s.plan);
  if (lists.length) {
    const cells = new Map<string, PlanCell>();
    lists.forEach((l, c) => l.forEach((v, r) => cells.set(`${r + 1},${c + 1}`, { v, s: {} })));
    out.push({ name: names[names.length - 1], hidden: true, rtl: false, grid: true, landscape: false, font, cells, widths: [], heights: new Map(), merges: [], freeze: 0, filter: null, outline: new Set(), rules: [], lists: [], charts: [], sparks: [] });
  }
  return { title: w.words(spec.title), sheets: out, told: sheets.map((s) => ({ sheet: s.plan.name, tables: s.tabs.map((t) => ({ name: t.name, heads: t.cols.map((c) => c.head), rows: t.n })), figures: [...s.figs].map(([name, f]) => ({ name, v: f.v, format: f.format })) })) };
}

/** Columns a chart takes to be about as wide as a hand: fewer where they are wide. */
function chartWide(plan: PlanSheet, left: number, asked?: number): number {
  if (asked) return Math.max(2, asked);
  let c = 0;
  for (let chars = 0; chars < 68 && c < 12; c++) chars += plan.widths[left + c - 1] ?? 10;
  return Math.max(3, c);
}
const plainOf = (v: unknown, f: Format): Cell => (v === null || v === undefined || v === "" ? null : f === "day" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? serialOfDay(v) : typeof v === "number" ? (Number.isFinite(v) ? v : null) : typeof v === "boolean" ? (v ? "yes" : "no") : String(v));
