import { djb2 } from "./tones";

// The order a person puts a table's columns in, by dragging a column head,
// and the columns they hide (components/ColumnOrder.tsx moves and hides the
// cells). Kept on their account, one setting a table: its columns' names in
// the order they read, and the names hidden. The arithmetic
// here is pure — which column sits where, which moves are allowed, what is
// saved — so a table's figures never land under another column's head.
//
// A column is known by its head's name, so a column that comes and goes (a
// folded run, a filter that adds one) keeps the others in place; one the
// saved order does not know lands beside the column it follows by default.

/** The account settings (lib/domain/userPrefs) holding the tables' orders:
 *  one a table, under this prefix and the table's key. */
export const TABLE_ORDER_PREFIX = "tables:order:";
/** The longest table key a setting is kept under. */
export const TABLE_KEY_MAX = 200;
/** The most text one table's order may hold. */
export const TABLE_ORDER_MAX_CHARS = 12000;
/** The most tables read back for a person — the latest moved. */
export const MAX_TABLE_ORDERS = 200;
/** The most columns one table's entry keeps. */
const MAX_KEYS = 120;
const MAX_KEY_CHARS = 80;

/** A table's own layout: its columns, by name, in the order they read
 *  (`o`), and the ones hidden (`h`). */
export interface TableLayout { o: string[]; h: string[] }
/** Each table's layout, by its key. */
export type TableOrders = Record<string, TableLayout>;

const names = (v: unknown, max = MAX_KEYS) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max) : []);

/** A column's name a table keeps it by: its head's text; a head with no
 *  text is known by its place, and a second head of the same name by its count. */
export function columnKeys(labels: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((raw, i) => {
    const base = raw.replace(/\s+/g, " ").trim().slice(0, MAX_KEY_CHARS) || `#${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}~${n}`;
  });
}

/** A page's address without its record ids, so every order's page (or
 *  every MO's) shares one table layout. */
export function normalizePath(pathname: string): string {
  const parts = pathname.split("/").map((s) => (/^\d+$/.test(s) || /^[0-9a-f-]{16,}$/i.test(s) || /^c[a-z0-9]{20,}$/.test(s) ? ":id" : s));
  return parts.join("/").replace(/\/+$/, "") || "/";
}

const hash = (text: string) => (djb2(text) >>> 0).toString(36);

/** The key a table's order is saved under: its page and the set of its
 *  columns (the same columns on the same page are the same table). */
export function tableKey(pathname: string, keys: readonly string[]): string {
  const sig = `|${hash([...keys].sort().join("\u0001"))}`;
  return normalizePath(pathname).slice(0, TABLE_KEY_MAX - sig.length) + sig;
}

const pathOf = (key: string) => key.slice(0, key.lastIndexOf("|"));

/** The saved settings read back (key → its text): anything malformed, and
 *  a table put back in its own order (an empty text), is left out. */
export function ordersFromPrefs(rows: readonly { key: string; value: string }[]): TableOrders {
  const out: TableOrders = {};
  for (const { key, value } of rows) {
    if (!key.startsWith(TABLE_ORDER_PREFIX) || !value) continue;
    const k = key.slice(TABLE_ORDER_PREFIX.length);
    let data: unknown;
    try { data = JSON.parse(value); } catch { continue; }
    if (!k.includes("|") || !data || typeof data !== "object") continue;
    // an order alone (a list), or the order and the hidden columns
    const o = names(Array.isArray(data) ? data : (data as { o?: unknown }).o);
    const h = Array.isArray(data) ? [] : names((data as { h?: unknown }).h);
    if (o.length > 1) out[k] = { o, h };
  }
  return out;
}

/** A table's setting: its account key and its text ("" — back in its own layout). */
export function orderPref(key: string, layout: TableLayout | undefined): { key: string; value: string } {
  return { key: `${TABLE_ORDER_PREFIX}${key}`, value: layout ? JSON.stringify(layout) : "" };
}

/** The layouts with this table's set, or taken off (`layout` null — the
 *  table is back to its own order with every column shown). */
export function withOrder(orders: TableOrders, key: string, layout: TableLayout | null): TableOrders {
  const next: TableOrders = { ...orders };
  delete next[key];
  const cut = (list: readonly string[]) => list.slice(0, MAX_KEYS).map((k) => k.slice(0, MAX_KEY_CHARS + 4));
  if (layout && layout.o.length > 1) next[key] = { o: cut(layout.o), h: cut(layout.h) };
  return next;
}

/** The columns a layout hides, as their places in the table's own order. */
export function hiddenColumns(layout: TableLayout | null, keys: readonly string[]): Set<number> {
  const hide = new Set(layout?.h ?? []);
  return new Set(keys.flatMap((k, i) => (hide.has(k) ? [i] : [])));
}

/** The hidden columns once these are hidden or shown — or null when that
 *  would hide a locked column or every column. */
export function withHidden(hidden: ReadonlySet<number>, cols: readonly number[], hide: boolean, locked: ReadonlySet<number>, n: number): Set<number> | null {
  const next = new Set(hidden);
  for (const c of cols) {
    if (!hide) next.delete(c);
    else if (locked.has(c)) return null;
    else next.add(c);
  }
  return next.size >= n ? null : next;
}

/** Whether any table on this page has an order of its own. */
export function pageHasOrders(orders: TableOrders, pathname: string): boolean {
  const p = normalizePath(pathname);
  return Object.keys(orders).some((k) => pathOf(k) === p);
}

/** The layout saved for this table: its own, else the one saved on the same
 *  page for a table sharing most of its columns (a column added or folded
 *  since keeps the rest where they were put). */
export function savedOrderFor(orders: TableOrders, key: string, keys: readonly string[]): TableLayout | null {
  if (orders[key]) return orders[key];
  const path = pathOf(key);
  const have = new Set(keys);
  let best: TableLayout | null = null;
  let bestScore = 0;
  for (const [k, v] of Object.entries(orders)) {
    if (pathOf(k) !== path) continue;
    const common = v.o.filter((x) => have.has(x)).length;
    const score = common / Math.max(keys.length, v.o.length);
    if (common >= 2 && score >= 0.6 && score > bestScore) { best = v; bestScore = score; }
  }
  return best;
}

/** Whether two sets of columns are one table in two shapes (a filter that
 *  adds or takes columns, a run folded): most of the smaller one's columns
 *  are the other's too. */
export function sameTable(a: readonly string[], b: readonly string[]): boolean {
  const have = new Set(b);
  const common = a.filter((x) => have.has(x)).length;
  return common >= 2 && common / Math.min(a.length, b.length) >= 0.6;
}

/** The columns hidden on this table, by name: its own layout's, else the
 *  ones hidden on the same page's table in any other shape — a column
 *  hidden stays hidden whatever columns a filter brings beside it. */
export function hiddenFor(orders: TableOrders, key: string, keys: readonly string[]): string[] {
  if (orders[key]) return orders[key].h;
  const path = pathOf(key);
  const out = new Set<string>();
  for (const [k, v] of Object.entries(orders)) {
    if (pathOf(k) === path && sameTable(v.o, keys)) for (const h of v.h) out.add(h);
  }
  return [...out];
}

/** The layouts once columns of this table were hidden or shown: the same
 *  table's other shapes on the page hide and show them too (the columns
 *  each one has). `changed` are the layouts that did. */
export function spreadHidden(orders: TableOrders, key: string, keys: readonly string[], hide: readonly string[], show: readonly string[]): { orders: TableOrders; changed: string[] } {
  if (hide.length === 0 && show.length === 0) return { orders, changed: [] };
  const path = pathOf(key);
  const next: TableOrders = { ...orders };
  const changed: string[] = [];
  for (const [k, v] of Object.entries(orders)) {
    if (k === key || pathOf(k) !== path || !sameTable(v.o, keys)) continue;
    const h = new Set(v.h);
    for (const x of show) h.delete(x);
    for (const x of hide) if (v.o.includes(x)) h.add(x);
    if (h.size === v.h.length && v.h.every((x) => h.has(x))) continue;
    next[k] = { o: v.o, h: [...h] };
    changed.push(k);
  }
  return { orders: next, changed };
}

/** The page's layouts with columns known by an older name (`from`, a
 *  table's columns then) under the name they have now (`to`, the same
 *  columns, place for place) — a layout saved before a table named its
 *  columns keeps working; a layout most of whose columns are not this
 *  table's is another table's, and is left. `changed` are the layouts renamed. */
export function renameColumns(orders: TableOrders, key: string, from: readonly string[], to: readonly string[]): { orders: TableOrders; changed: string[] } {
  const now = new Set(to);
  const names = new Map<string, string>();
  from.forEach((f, i) => { if (f !== to[i] && !now.has(f)) names.set(f, to[i]); });
  if (names.size === 0) return { orders, changed: [] };
  const path = pathOf(key);
  const next: TableOrders = { ...orders };
  const changed: string[] = [];
  const renamed = (list: readonly string[]) => [...new Set(list.map((x) => names.get(x) ?? x))];
  const old = new Set(from);
  for (const [k, v] of Object.entries(orders)) {
    if (pathOf(k) !== path || ![...v.o, ...v.h].some((x) => names.has(x))) continue;
    // this table's layout, not another table's on the page that shares a few heads' words
    if (v.o.filter((x) => old.has(x)).length / v.o.length < 0.8) continue;
    next[k] = { o: renamed(v.o), h: renamed(v.h) };
    changed.push(k);
  }
  return { orders: next, changed };
}

/** The columns in the saved order, as each one's place in the table's own
 *  order (visual position → column). A column the saved order does not
 *  know goes right after the column it follows in the table's own order. */
export function mergeOrder(saved: readonly string[], keys: readonly string[]): number[] {
  const index = new Map(keys.map((k, i) => [k, i]));
  const out: number[] = [];
  const placed = new Set<number>();
  for (const k of saved) {
    const i = index.get(k);
    if (i !== undefined && !placed.has(i)) { out.push(i); placed.add(i); }
  }
  for (let i = 0; i < keys.length; i++) {
    if (placed.has(i)) continue;
    // after the nearest column before it that is already placed
    let at = 0;
    for (let p = i - 1; p >= 0; p--) {
      if (placed.has(p)) { at = out.indexOf(p) + 1; break; }
    }
    out.splice(at, 0, i);
    placed.add(i);
  }
  return out;
}

/** Locked columns (the pinned identifiers) back at their own places. */
export function pinLocked(perm: readonly number[], locked: ReadonlySet<number>): number[] {
  if (locked.size === 0) return [...perm];
  const free = perm.filter((c) => !locked.has(c));
  const out: number[] = [];
  for (let v = 0, f = 0; v < perm.length; v++) out.push(locked.has(v) ? v : free[f++]);
  return out;
}

export const isIdentity = (perm: readonly number[]) => perm.every((c, i) => c === i);

/** The order with the column at visual place `from` moved to sit before
 *  visual place `to` (0 … length; `length` is the end). */
export function moveColumn(perm: readonly number[], from: number, to: number): number[] {
  const out = [...perm];
  const [c] = out.splice(from, 1);
  out.splice(to > from ? to - 1 : to, 0, c);
  return out;
}

/** A run of columns one cell covers: its first column and how many. */
export interface ColSpan { start: number; len: number }

/** Whether an order keeps every merged cell over neighbouring columns
 *  (a cell can only cover columns that sit side by side) and every locked
 *  column at its own place. */
export function orderValid(perm: readonly number[], spans: readonly ColSpan[], locked: ReadonlySet<number> = new Set()): boolean {
  const pos = new Array<number>(perm.length);
  perm.forEach((c, v) => { pos[c] = v; });
  for (const c of locked) if (pos[c] !== c) return false;
  for (const { start, len } of spans) {
    if (len < 2) continue;
    let lo = Infinity;
    let hi = -Infinity;
    for (let c = start; c < start + len && c < perm.length; c++) { lo = Math.min(lo, pos[c]); hi = Math.max(hi, pos[c]); }
    if (hi - lo !== Math.min(len, perm.length - start) - 1) return false;
  }
  return true;
}

/** The nearest place to `to` the column at `from` may move to (a merged cell
 *  or a locked column may forbid the place asked for), or null for none. */
export function nearestValidMove(perm: readonly number[], from: number, to: number, spans: readonly ColSpan[], locked: ReadonlySet<number>, step: -1 | 1): number[] | null {
  for (let t = to; t >= 0 && t <= perm.length; t += step) {
    if (t === from || t === from + 1) return null;
    const next = moveColumn(perm, from, t);
    if (orderValid(next, spans, locked)) return next;
  }
  return null;
}

/** Each cell's first column in a run of rows (an HTML table's own layout:
 *  a cell takes the first free column, after the cells reaching down into
 *  its row from above). `rows` holds each row's cells as [colSpan, rowSpan]. */
export function cellStarts(rows: readonly (readonly (readonly [number, number])[])[]): number[][] {
  const taken: number[] = []; // per column: the rows it stays taken through (exclusive)
  return rows.map((cells, r) => {
    let col = 0;
    return cells.map(([cs, rs]) => {
      while ((taken[col] ?? 0) > r) col++;
      const start = col;
      const span = Math.max(1, cs);
      // rowspan 0 reaches to the end of the run of rows
      for (let c = start; c < start + span; c++) taken[c] = rs === 0 ? Infinity : r + Math.max(1, rs);
      col = start + span;
      return start;
    });
  });
}
