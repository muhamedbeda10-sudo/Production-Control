// A sheet in an AI answer — a table as the app's own screens draw theirs,
// which Markdown cannot: columns grouped under coloured bands (Core Frame ·
// Top Cover · Tank over their stages, as on the Plan Tracker), a frozen first
// column, figures lined up, a tone on a cell or a row (late in red, done in
// green), a pill beside a value, a Total row. The assistant writes it as a
// fenced code block in the language "table" holding one JSON object; the
// chat, the inbox and a printed report draw it (components/AiTableBlock.tsx),
// and it exports to Excel as it prints — bands, tones and all (tableSheet).
// This reads that JSON defensively —
// the model wrote it — and does the arithmetic (the totals) so the drawing
// only draws.
//
// The JSON, as the system prompt tells the assistant (lib/server/ai/agent.ts):
//   {"type":"table","title":"…","frozen":1,"totals":"Total",
//    "columns":["BOM",{"label":"Required","align":"end"},
//               {"label":"Core Frame","short":"CF","color":"Core Frame","columns":["FAB","WELD","SHB","DLVD"]}],
//    "rows":[["14002E13M13",91,4,4,4,{"v":4,"tone":"ok","pill":"done"}], …]}
// A column is a name or {key, label, unit, align, total, group}; a group is a column
// entry with its own columns (nested), or an entry of "groups" that columns
// name by index or label. A row is its cells in column order, or an object by
// column key; a cell is a value or {v, tone, pill, note}.

import { writesArabic } from "./ai";
import { ITEM_PRODUCT, productColor, productSlot } from "./productColors";
import type { Item } from "./constants";
import { columnKind, isFigure } from "./aiTable";
import { tokenHex, type SheetDress, type SheetMark } from "./sheetBands";
import { formatFigure } from "./format";

export const AI_TABLE_LIMITS = {
  columns: 40,
  rows: 500,
  groups: 12,
  /** Characters a cell, a label or a title may hold. */
  text: 200,
} as const;

export const AI_CELL_TONES = ["ok", "warn", "bad", "info", "muted"] as const;
export type AiCellTone = (typeof AI_CELL_TONES)[number];

export interface AiTableGroup {
  label: string;
  short: string | null;
  /** A CSS colour value (a token) for the band, or null for a plain band. */
  color: string | null;
}

export interface AiTableColumn {
  key: string;
  label: string;
  unit: string | null;
  /** The group it sits under (an index into groups), or null. */
  group: number | null;
  /** Where its cells line up; null = by what they hold (figures on the end side). */
  align: "start" | "end" | "center" | null;
  /** False keeps it out of the Total row — a rating, a year, a percentage;
   *  a column of codes by its head (an MO, a KVA) is out unless told in. */
  total: boolean;
}

export interface AiTableCell {
  /** The text as shown ("" for nothing). */
  text: string;
  /** The number it is, for a total — null for a name, a dash or a date. */
  value: number | null;
  tone: AiCellTone | null;
  /** A pill beside the text (its label), or null. */
  pill: string | null;
  note: string | null;
}

export interface AiTableRow {
  cells: AiTableCell[];
  tone: AiCellTone | null;
  bold: boolean;
}

export interface AiTableSpec {
  type: "table";
  title: string | null;
  /** A line under the table — the scope, a remark. */
  note: string | null;
  groups: AiTableGroup[];
  columns: AiTableColumn[];
  rows: AiTableRow[];
  /** The first column stays in view while a wide table scrolls. */
  frozen: boolean;
  /** The Total row, summed here, or null. */
  totals: { label: string; cells: AiTableCell[] } | null;
  /** Which columns hold figures — their cells line up on the end side. */
  numeric: boolean[];
  dir: "rtl" | "ltr";
}

type Fail = { error: string };
const fail = (error: string): Fail => ({ error });
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A text as a cell or label shows it: one line, within the limit. */
function text(v: unknown, max: number = AI_TABLE_LIMITS.text): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v);
  const one = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

const toneOf = (v: unknown): AiCellTone | null => {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  if ((AI_CELL_TONES as readonly string[]).includes(t)) return t as AiCellTone;
  // other words a model reaches for
  return t === "good" || t === "done" || t === "success" || t === "green" ? "ok"
    : t === "late" || t === "danger" || t === "error" || t === "red" ? "bad"
    : t === "risk" || t === "warning" || t === "yellow" || t === "amber" ? "warn"
    : t === "gray" || t === "grey" || t === "dim" ? "muted"
    : t === "blue" ? "info" : null;
};

/** A group's band colour from what the model named: a product ("Tank", "Top
 *  Cover"), a tracker item code (TN, TC, CF …), a tone, or a palette slot
 *  (1–8); anything else leaves the band plain. */
export function groupColorOf(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  if (!s) return null;
  const item = s.toUpperCase() as Item;
  if (item in ITEM_PRODUCT) return productColor(ITEM_PRODUCT[item]);
  if (productSlot(s) !== null) return productColor(s);
  const tone = toneOf(s);
  if (tone === "ok") return "var(--ok-fg)";
  if (tone === "warn") return "var(--warn-fg)";
  if (tone === "bad") return "var(--bad-fg)";
  if (tone === "info") return "var(--info-fg)";
  if (tone === "muted") return "var(--muted)";
  if (/^[1-8]$/.test(s)) return `var(--viz-${s})`;
  return null;
}

/** The number a cell's text is, for a total: "1,234", "12 pcs", "-3", "45%"
 *  — not a date, a code or a dash. */
function numberOf(raw: unknown, shown: string): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (!isFigure(shown)) return null;
  const m = /^\s*([-−+]?)\s*([0-9][0-9,]*(?:\.[0-9]+)?|\.[0-9]+)/.exec(shown.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
  if (!m) return null;
  // a ratio ("3 / 5") or a range is not one number
  if (/[/–—]/.test(shown.replace(/^\s*[-−]/, ""))) return null;
  const n = Number(m[2].replace(/,/g, ""));
  return Number.isFinite(n) ? (m[1] === "-" || m[1] === "−" ? -n : n) : null;
}

function cellOf(raw: unknown): AiTableCell {
  if (isObj(raw)) {
    const v = "v" in raw ? raw.v : "value" in raw ? raw.value : "text" in raw ? raw.text : null;
    const shown = text(v);
    const pill = raw.pill === true ? shown : typeof raw.pill === "string" || typeof raw.pill === "number" ? text(raw.pill, 40) : null;
    return {
      text: raw.pill === true ? "" : shown,
      value: raw.pill === true ? null : numberOf(v, shown),
      tone: toneOf(raw.tone),
      pill: pill || null,
      note: typeof raw.note === "string" && raw.note.trim() ? text(raw.note) : null,
    };
  }
  const shown = text(raw);
  return { text: shown, value: numberOf(raw, shown), tone: null, pill: null, note: null };
}

const blank = (): AiTableCell => ({ text: "", value: null, tone: null, pill: null, note: null });

/** The columns and groups read off "columns" — nested groups flattened —
 *  and "groups" named from the columns. */
function readColumns(o: Record<string, unknown>): { columns: AiTableColumn[]; groups: AiTableGroup[] } | Fail {
  const groups: AiTableGroup[] = [];
  const groupOf = (g: Record<string, unknown>): number => {
    groups.push({ label: text(g.label ?? g.name ?? g.title, 60), short: typeof g.short === "string" && g.short.trim() ? text(g.short, 12) : null, color: groupColorOf(g.color ?? g.tone ?? g.item ?? g.product) });
    return groups.length - 1;
  };
  const named = Array.isArray(o.groups) ? o.groups : [];
  for (const g of named) {
    if (typeof g === "string") groupOf({ label: g });
    else if (isObj(g)) groupOf(g);
  }
  const columns: AiTableColumn[] = [];
  const keys = new Set<string>();
  const add = (c: unknown, group: number | null): Fail | null => {
    const c0: Record<string, unknown> = typeof c === "string" || typeof c === "number" ? { label: c } : isObj(c) ? c : {};
    const label = text(c0.label ?? c0.name ?? c0.title ?? c0.key, 60);
    if (!label) return fail("Every column needs a label.");
    let g = group;
    if (g === null && c0.group !== undefined && c0.group !== null) {
      if (typeof c0.group === "number" && Number.isInteger(c0.group) && c0.group >= 0 && c0.group < groups.length) g = c0.group;
      else if (typeof c0.group === "string") {
        const at = groups.findIndex((x) => x.label.toLowerCase() === c0.group!.toString().trim().toLowerCase() || (x.short ?? "").toLowerCase() === c0.group!.toString().trim().toLowerCase());
        g = at >= 0 ? at : groupOf({ label: c0.group });
      }
    }
    const prefix = g === null ? "" : `${groups[g].short ?? groups[g].label}.`;
    let key = typeof c0.key === "string" && c0.key.trim() ? c0.key.trim() : `${prefix}${label}`;
    // the same name under two groups stays two columns
    while (keys.has(key)) key = `${key}_`;
    keys.add(key);
    const a = typeof c0.align === "string" ? c0.align.trim().toLowerCase() : "";
    columns.push({
      key, label,
      unit: typeof c0.unit === "string" && c0.unit.trim() ? text(c0.unit, 12) : null,
      group: g,
      align: a === "start" || a === "left" ? "start" : a === "end" || a === "right" ? "end" : a === "center" || a === "middle" ? "center" : null,
      // a column of codes or ratings by its head (an MO, a KVA) is never summed
      total: typeof c0.total === "boolean" ? c0.total : typeof c0.sum === "boolean" ? c0.sum : columnKind(label) !== "id",
    });
    return null;
  };
  const raw = Array.isArray(o.columns) ? o.columns : null;
  if (!raw || raw.length === 0) return fail("A table needs its columns.");
  for (const c of raw) {
    if (isObj(c) && Array.isArray(c.columns)) {
      if (c.columns.length === 0) return fail(`The group "${text(c.label, 60)}" has no columns.`);
      const g = groupOf(c);
      for (const inner of c.columns) {
        const bad = add(inner, g);
        if (bad) return bad;
      }
    } else {
      const bad = add(c, null);
      if (bad) return bad;
    }
  }
  if (columns.length > AI_TABLE_LIMITS.columns) return fail(`At most ${AI_TABLE_LIMITS.columns} columns.`);
  if (groups.length > AI_TABLE_LIMITS.groups) return fail(`At most ${AI_TABLE_LIMITS.groups} column groups.`);
  if (groups.some((g) => !g.label)) return fail("Every column group needs a label.");
  return { columns, groups };
}

/** One row from its JSON: cells in column order, or an object by column key
 *  (or label); a row may wrap its cells with a tone — {"cells":[…],"tone":"bad"}. */
function readRow(raw: unknown, columns: AiTableColumn[]): AiTableRow | null {
  let cells: unknown;
  let tone: AiCellTone | null = null;
  let bold = false;
  if (Array.isArray(raw)) cells = raw;
  else if (isObj(raw)) {
    if (Array.isArray(raw.cells)) {
      cells = raw.cells;
      tone = toneOf(raw.tone);
      bold = raw.bold === true;
    } else {
      cells = raw;
      tone = toneOf(raw._tone ?? raw.tone);
      bold = raw._bold === true || raw.bold === true;
    }
  } else return null;
  const list: AiTableCell[] = Array.isArray(cells)
    ? columns.map((_, i) => (i < cells.length ? cellOf(cells[i]) : blank()))
    : columns.map((c) => {
        const o = cells as Record<string, unknown>;
        const hit = c.key in o ? o[c.key] : c.label in o ? o[c.label] : o[Object.keys(o).find((k) => k.toLowerCase() === c.key.toLowerCase() || k.toLowerCase() === c.label.toLowerCase()) ?? ""];
        return hit === undefined ? blank() : cellOf(hit);
      });
  return { cells: list, tone, bold };
}

/** The Total row: each numeric column's figures summed (a blank where none
 *  is, and under a column told to stay out of it), the label in the first
 *  column that is not numeric (else the first). */
function totalsOf(label: string, rows: AiTableRow[], numeric: boolean[], columns: AiTableColumn[]): { label: string; cells: AiTableCell[] } {
  const cells = numeric.map((isNum, c) => {
    if (!isNum || !columns[c].total) return blank();
    const values = rows.map((r) => r.cells[c].value).filter((v): v is number => v !== null);
    if (values.length === 0) return blank();
    const sum = values.reduce((a, b) => a + b, 0);
    const rounded = Math.round(sum * 1000) / 1000;
    return { text: formatFigure(rounded), value: rounded, tone: null, pill: null, note: null };
  });
  const at = Math.max(0, numeric.findIndex((n) => !n));
  cells[at] = { ...cells[at], text: label };
  return { label, cells };
}

/** The spec of a table, read off the model's JSON, or what is wrong with it. */
export function parseAiTable(source: string): AiTableSpec | Fail {
  let o: unknown;
  try {
    o = JSON.parse(source);
  } catch {
    return fail("not valid JSON");
  }
  if (!isObj(o)) return fail("a table is one JSON object");
  const read = readColumns(o);
  if ("error" in read) return read;
  const { columns, groups } = read;
  const rawRows = Array.isArray(o.rows) ? o.rows : Array.isArray(o.data) ? o.data : null;
  if (!rawRows) return fail("A table needs its rows.");
  const rows = rawRows.map((r) => readRow(r, columns)).filter((r): r is AiTableRow => r !== null).slice(0, AI_TABLE_LIMITS.rows);
  // a column holds figures when every cell that says anything is a number —
  // centred figures are figures still (and sum into the Total row); a column
  // told to the start side is one of names, one told to the end side of figures
  const numeric = columns.map((c, i) => {
    if (c.align === "start") return false;
    if (c.align === "end") return true;
    const said = rows.map((r) => r.cells[i]).filter((cell) => cell.text !== "" && !/^[\s\-−–—]*$/.test(cell.text));
    return said.length > 0 && said.every((cell) => cell.value !== null);
  });
  const totalsRaw = o.totals ?? o.total;
  const totalLabel = totalsRaw === true ? "Total" : typeof totalsRaw === "string" && totalsRaw.trim() ? text(totalsRaw, 40) : isObj(totalsRaw) && typeof totalsRaw.label === "string" ? text(totalsRaw.label, 40) : null;
  const frozenRaw = o.frozen ?? o.freeze ?? o.sticky;
  const frozen = frozenRaw === true || (typeof frozenRaw === "number" && frozenRaw >= 1) || (columns.length > 6 && frozenRaw === undefined);
  const title = text(o.title ?? o.name ?? o.caption, 160) || null;
  const words = [title ?? "", ...columns.map((c) => c.label), ...groups.map((g) => g.label)].join(" ");
  return {
    type: "table",
    title,
    note: text(o.note ?? o.footnote ?? o.scope, 300) || null,
    groups,
    columns,
    rows,
    frozen,
    totals: totalLabel && rows.length > 0 ? totalsOf(totalLabel, rows, numeric, columns) : null,
    numeric,
    dir: writesArabic(words) ? "rtl" : "ltr",
  };
}

/** A fenced block the chat draws as a sheet: one in the language "table" —
 *  or a JSON object of type "table", whatever the fence says. */
export function isTableBlock(lang: string, source: string): boolean {
  const l = lang.trim().toLowerCase();
  if (l === "table" || l === "sheet" || l === "grid") return true;
  if (l !== "" && l !== "json") return false;
  const t = source.trim();
  if (!t.startsWith("{")) return false;
  try {
    const o = JSON.parse(t) as unknown;
    return isObj(o) && typeof o.type === "string" && o.type.toLowerCase() === "table" && !("error" in parseAiTable(t));
  } catch {
    return false;
  }
}

/** The bands over the columns: a run per group (or none) in column order,
 *  each with how many columns it spans. */
export function bandsOf(spec: Pick<AiTableSpec, "columns" | "groups">): { group: AiTableGroup | null; span: number }[] {
  const out: { group: AiTableGroup | null; span: number }[] = [];
  for (const c of spec.columns) {
    const g = c.group === null ? null : spec.groups[c.group];
    const last = out[out.length - 1];
    if (last && last.group === g) last.span++;
    else out.push({ group: g, span: 1 });
  }
  return out;
}

/** The table as a sheet for Excel, dressed as it prints (lib/domain/sheetBands.ts):
 *  its groups the bands over the heads in their colours, every value centred,
 *  the cells' and rows' tones, the Total row. A column under a group is keyed
 *  "Group · Label" — and reads its own label under the band; two columns that
 *  would share a key stay two ("… (2)"). */
export function tableSheet(spec: AiTableSpec): SheetDress & { rows: Record<string, string | number>[] } {
  const taken = new Set<string>();
  const names = spec.columns.map((c) => {
    const base = c.group === null ? c.label : `${spec.groups[c.group].short ?? spec.groups[c.group].label} · ${c.label}`;
    let name = base;
    for (let times = 2; taken.has(name); times++) name = `${base} (${times})`;
    taken.add(name);
    return name;
  });
  const row = (cells: AiTableCell[]) => Object.fromEntries(names.map((n, i) => [n, cells[i].value ?? [cells[i].text, cells[i].pill].filter(Boolean).join(" ")]));
  const rows = spec.rows.map((r) => row(r.cells));
  if (spec.totals) rows.push(row(spec.totals.cells));
  const marks: SheetMark[] = [];
  spec.rows.forEach((r, ri) => {
    if (r.tone || r.bold) marks.push({ row: ri, column: null, tone: r.tone, bold: r.bold });
    r.cells.forEach((cell, ci) => { if (cell.tone) marks.push({ row: ri, column: names[ci], tone: cell.tone }); });
  });
  return {
    rows,
    bands: spec.groups.map((g, gi) => ({ label: g.label, short: g.short, color: tokenHex(g.color), columns: names.filter((_, i) => spec.columns[i].group === gi) })),
    heads: Object.fromEntries(names.map((n, i) => [n, spec.columns[i].label])),
    marks,
    centered: true,
    totalRow: spec.totals !== null,
  };
}
