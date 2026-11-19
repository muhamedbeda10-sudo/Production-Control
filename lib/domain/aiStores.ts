// The assistant's own tables ("stores"): a table it makes when someone asks —
// "keep a store of the extra units fabrication made" — with the columns they
// name, filled and kept up to date by the assistant on their word, and read
// back to answer about it at once. Each store carries its rules ("when a unit
// is taken for an order, take it off the store and tell the planner"), which
// the assistant is told with every question and every automation's run.
// Pure: the database side is lib/server/ai/stores.ts.

import { parseISODate } from "./dates";
import { formatFigure } from "./format";
import { cellNumber } from "./sheetLayout";

export const STORE_COLUMN_TYPES = ["text", "number", "date", "bool"] as const;
export type StoreColumnType = (typeof STORE_COLUMN_TYPES)[number];

export const STORE_COLUMN_TYPE_LABEL: Record<StoreColumnType, string> = {
  text: "text",
  number: "number",
  date: "date (YYYY-MM-DD)",
  bool: "yes / no",
};

export interface StoreColumn {
  /** The key the rows' data is kept under — a slug of the label, fixed once made. */
  key: string;
  label: string;
  type: StoreColumnType;
  /** A row cannot be added without it. */
  required?: boolean;
}

export type StoreValue = string | number | boolean | null;
export type StoreRowData = Record<string, StoreValue>;

export const AI_STORE_LIMITS = {
  stores: 50,
  name: 60,
  about: 500,
  rules: 2000,
  columns: 30,
  label: 60,
  text: 500,
  rowsPerStore: 5000,
  /** Rows one call adds, changes or removes. */
  rowsPerCall: 200,
  /** Rows one read hands back. */
  readRows: 200,
  /** The stores' text in the system prompt, in characters. */
  promptChars: 12_000,
} as const;

export function isStoreColumnType(v: unknown): v is StoreColumnType {
  return typeof v === "string" && (STORE_COLUMN_TYPES as readonly string[]).includes(v);
}

const oneLine = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

/** "1 row", "3 rows". */
export const rowsWord = (n: number) => `${n} row${n === 1 ? "" : "s"}`;

/** A column's name, cleaned — or what is wrong: empty, too long, or another
 *  column's already (all but `exceptKey`'s, when renaming that one). */
export function cleanColumnLabel(raw: unknown, columns: readonly StoreColumn[], exceptKey?: string): { label: string } | { error: string } {
  const label = oneLine(raw);
  if (!label) return { error: "Every column needs a name." };
  if (label.length > AI_STORE_LIMITS.label) return { error: `Keep the column "${label.slice(0, 20)}…" under ${AI_STORE_LIMITS.label} characters.` };
  if (columns.some((c) => c.key !== exceptKey && c.label.toLowerCase() === label.toLowerCase())) return { error: `There is a column "${label}" already.` };
  return { label };
}

/** The key a label is kept under: lower case, letters and digits joined by
 *  "_" — Arabic letters kept — or "col" when nothing is left. */
export function columnKey(label: string): string {
  const k = label
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return k || "col";
}

/** A key not yet taken: "qty", then "qty_2", "qty_3" … */
function freeKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}

/** A store's name, cleaned, or what is wrong with it. */
export function cleanStoreName(raw: unknown): { name: string } | { error: string } {
  const name = oneLine(raw);
  if (!name) return { error: "Give the store a name." };
  if (name.length > AI_STORE_LIMITS.name) return { error: `Keep the store's name under ${AI_STORE_LIMITS.name} characters.` };
  return { name };
}

/** Columns as asked for, checked and keyed — new ones after `existing`, whose
 *  keys (shown or hidden) are never given again. */
export function cleanColumns(
  raw: readonly { label?: unknown; type?: unknown; required?: unknown }[],
  existing: readonly StoreColumn[] = [],
  takenKeys: readonly string[] = [],
): { columns: StoreColumn[] } | { error: string } {
  const taken = new Set([...existing.map((c) => c.key), ...takenKeys]);
  const out: StoreColumn[] = [];
  for (const c of raw) {
    const l = cleanColumnLabel(c.label, [...existing, ...out]);
    if ("error" in l) return l;
    const label = l.label;
    const type = c.type ?? "text";
    if (!isStoreColumnType(type)) return { error: `Column "${label}": the type is one of ${STORE_COLUMN_TYPES.join(", ")}.` };
    const key = freeKey(columnKey(label), taken);
    taken.add(key);
    out.push({ key, label, type, ...(c.required === true ? { required: true } : {}) });
  }
  if (existing.length + out.length > AI_STORE_LIMITS.columns) return { error: `A store has at most ${AI_STORE_LIMITS.columns} columns.` };
  return { columns: out };
}

/** The columns as kept in the database, read back safely. */
export function storeColumnsOf(raw: unknown): StoreColumn[] {
  if (!Array.isArray(raw)) return [];
  const out: StoreColumn[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    if (typeof o.key !== "string" || typeof o.label !== "string" || !isStoreColumnType(o.type)) continue;
    out.push({ key: o.key, label: o.label, type: o.type, ...(o.required === true ? { required: true } : {}) });
  }
  return out;
}

/** A row's data as kept, read back safely. */
export function storeRowDataOf(raw: unknown): StoreRowData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: StoreRowData = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

/** The column a name stands for — its key or its label, any case. */
export function columnNamed(columns: readonly StoreColumn[], name: string): StoreColumn | undefined {
  const n = oneLine(name).toLowerCase();
  return columns.find((c) => c.key === n) ?? columns.find((c) => c.label.toLowerCase() === n) ?? columns.find((c) => c.key === columnKey(n));
}

/** One cell as its column keeps it, or what is wrong. Empty is null. */
export function cleanValue(col: StoreColumn, raw: unknown): { value: StoreValue } | { error: string } {
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) return { value: null };
  switch (col.type) {
    case "number": {
      const n = cellNumber(raw);
      if (n === null) return { error: `"${col.label}" is a number — "${String(raw).slice(0, 30)}" is not one.` };
      return { value: n };
    }
    case "bool": {
      if (typeof raw === "boolean") return { value: raw };
      const s = String(raw).trim().toLowerCase();
      if (["yes", "y", "true", "1", "نعم", "اه", "أيوه"].includes(s)) return { value: true };
      if (["no", "n", "false", "0", "لا"].includes(s)) return { value: false };
      return { error: `"${col.label}" is yes or no — "${String(raw).slice(0, 30)}" is neither.` };
    }
    case "date": {
      const s = String(raw).trim().slice(0, 10);
      if (!parseISODate(s)) return { error: `"${col.label}" is a date as YYYY-MM-DD — "${String(raw).slice(0, 30)}" is not one.` };
      return { value: s };
    }
    default: {
      const s = typeof raw === "string" ? raw.trim() : String(raw);
      if (s.length > AI_STORE_LIMITS.text) return { error: `"${col.label}" holds at most ${AI_STORE_LIMITS.text} characters.` };
      return { value: s };
    }
  }
}

/** A row's values, by column key or label, checked against the columns. A new
 *  row (whole) must carry every required column; a change (partial) only the
 *  columns it names, over what the row holds. */
export function cleanRowValues(
  columns: readonly StoreColumn[],
  raw: Record<string, unknown>,
  o: { partial?: boolean } = {},
): { data: StoreRowData } | { error: string } {
  const data: StoreRowData = {};
  for (const [name, v] of Object.entries(raw)) {
    const col = columnNamed(columns, name);
    if (!col) return { error: `The store has no column "${name}" — its columns are ${columns.map((c) => c.label).join(", ")}.` };
    const r = cleanValue(col, v);
    if ("error" in r) return r;
    data[col.key] = r.value;
  }
  if (!o.partial) {
    const missing = columns.find((c) => c.required && (data[c.key] === null || data[c.key] === undefined));
    if (missing) return { error: `"${missing.label}" is required.` };
    if (Object.values(data).every((v) => v === null)) return { error: "The row is empty." };
  } else {
    const cleared = columns.find((c) => c.required && c.key in data && data[c.key] === null);
    if (cleared) return { error: `"${cleared.label}" is required — it cannot be emptied.` };
  }
  return { data };
}

// ---- reading a store ----

export const STORE_FILTER_OPS = ["eq", "ne", "contains", "gt", "gte", "lt", "lte", "empty", "not_empty"] as const;
export type StoreFilterOp = (typeof STORE_FILTER_OPS)[number];

export interface StoreFilter {
  column: string;
  op: StoreFilterOp;
  value?: StoreValue;
}

export interface StoreRowLike {
  id: number;
  data: StoreRowData;
}

const isEmpty = (v: StoreValue | undefined) => v === null || v === undefined || v === "";

function compare(a: StoreValue | undefined, b: StoreValue | undefined): number {
  if (isEmpty(a) && isEmpty(b)) return 0;
  if (isEmpty(a)) return 1; // empty last
  if (isEmpty(b)) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function matches(col: StoreColumn, v: StoreValue | undefined, f: StoreFilter, want: StoreValue): boolean {
  switch (f.op) {
    case "empty":
      return isEmpty(v);
    case "not_empty":
      return !isEmpty(v);
    case "contains":
      return !isEmpty(v) && String(v).toLowerCase().includes(String(want ?? "").toLowerCase());
    case "eq":
      return col.type === "text" ? String(v ?? "").toLowerCase() === String(want ?? "").toLowerCase() : compare(v, want) === 0 && !isEmpty(v) === !isEmpty(want);
    case "ne":
      return !matches(col, v, { ...f, op: "eq" }, want);
    default: {
      if (isEmpty(v) || isEmpty(want)) return false;
      const c = compare(v, want);
      return f.op === "gt" ? c > 0 : f.op === "gte" ? c >= 0 : f.op === "lt" ? c < 0 : c <= 0;
    }
  }
}

/** The rows that pass every filter, sorted — or what is wrong with a filter. */
export function filterStoreRows<R extends StoreRowLike>(
  columns: readonly StoreColumn[],
  rows: readonly R[],
  filters: readonly StoreFilter[] = [],
  sort?: { column: string; desc?: boolean },
): { rows: R[] } | { error: string } {
  const checks: { col: StoreColumn; f: StoreFilter; want: StoreValue }[] = [];
  for (const f of filters) {
    const col = columnNamed(columns, f.column);
    if (!col) return { error: `The store has no column "${f.column}".` };
    let want: StoreValue = null;
    if (f.op !== "empty" && f.op !== "not_empty") {
      if (f.op === "contains") want = f.value === null || f.value === undefined ? "" : String(f.value);
      else {
        const r = cleanValue(col, f.value);
        if ("error" in r) return r;
        want = r.value;
      }
    }
    checks.push({ col, f, want });
  }
  const kept = rows.filter((r) => checks.every(({ col, f, want }) => matches(col, r.data[col.key], f, want)));
  if (sort) {
    const col = columnNamed(columns, sort.column);
    if (!col) return { error: `The store has no column "${sort.column}".` };
    kept.sort((a, b) => {
      const c = compare(a.data[col.key], b.data[col.key]);
      const e = isEmpty(a.data[col.key]) || isEmpty(b.data[col.key]);
      return (sort.desc && !e ? -c : c) || a.id - b.id;
    });
  }
  return { rows: kept };
}

/** Each number column's total over the rows. */
export function storeTotals(columns: readonly StoreColumn[], rows: readonly StoreRowLike[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of columns) {
    if (c.type !== "number") continue;
    let sum = 0;
    for (const r of rows) {
      const v = r.data[c.key];
      if (typeof v === "number") sum += v;
    }
    out[c.label] = Math.round(sum * 1000) / 1000;
  }
  return out;
}

/** A row as the model reads it: its id, then its values under the labels. */
export function rowByLabel(columns: readonly StoreColumn[], r: StoreRowLike): Record<string, StoreValue | number> {
  const out: Record<string, StoreValue | number> = { id: r.id };
  for (const c of columns) out[c.label] = r.data[c.key] ?? null;
  return out;
}

/** One cell as the Tables pane shows it. */
export function storeCellText(col: StoreColumn, v: StoreValue | undefined): string {
  if (isEmpty(v)) return "";
  if (col.type === "bool") return v ? "Yes" : "No";
  if (col.type === "number" && typeof v === "number") return formatFigure(v);
  return String(v);
}

// ---- the assistant's prompt ----

export interface StoreDefLike {
  id: number;
  name: string;
  about: string;
  rules: string;
  columns: readonly StoreColumn[];
}

/** The stores as the assistant is told them with every question — their
 *  definitions and rules, never their rows (read on demand, so the prompt
 *  stays the same while rows come and go). "" when there is none. */
export function storesText(stores: readonly StoreDefLike[], max: number = AI_STORE_LIMITS.promptChars): string {
  let text = "";
  let left = 0;
  for (const s of stores) {
    const cols = s.columns.map((c) => `${c.label} [${c.key}: ${c.type}${c.required ? ", required" : ""}]`).join("; ");
    const block = [
      `#${s.id} "${s.name}"${s.about ? ` — ${s.about}` : ""}`,
      `  columns: ${cols || "none yet"}`,
      ...(s.rules.trim() ? [`  rules: ${s.rules.trim().replace(/\n+/g, " / ")}`] : []),
    ].join("\n");
    if (text.length + block.length + 2 > max) {
      left++;
      continue;
    }
    text += (text ? "\n\n" : "") + block;
  }
  if (left) text += `\n\n(${left} more store${left === 1 ? "" : "s"} — list_ai_stores lists every one.)`;
  return text;
}
