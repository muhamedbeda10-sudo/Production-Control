import { normalizePath, sameTable, TABLE_KEY_MAX } from "./columnOrder";

// The widths a person gives a table's columns by dragging a head's edge, as
// in Excel (components/columnWidthEngine.ts draws them). Kept on their
// account, one setting a table beside its column order (lib/domain/columnOrder):
// its columns' names then (`k`) and each resized column's width in pixels
// (`w`), by name, so a column added, hidden or moved keeps the others' widths.
// The arithmetic is pure: which width a column takes, what is saved.

/** The account settings holding the tables' widths: one a table, under this
 *  prefix and the table's key (the column order's `tableKey`). */
export const TABLE_WIDTH_PREFIX = "tables:width:";
/** The most tables read back for a person — the latest resized. */
export const MAX_TABLE_WIDTHS = 200;
/** The narrowest and widest a column may be dragged to, in pixels. */
export const MIN_COL_PX = 28;
export const MAX_COL_PX = 1200;
const MAX_KEYS = 120;
const MAX_KEY_CHARS = 84;

/** A table's widths: its columns' names (`k`) and the widths set (`w`). */
export interface TableWidths { k: string[]; w: Record<string, number> }
/** Each table's widths, by its key. */
export type WidthStore = Record<string, TableWidths>;

export const clampWidth = (px: number) => Math.round(Math.min(MAX_COL_PX, Math.max(MIN_COL_PX, px)));

const pathOf = (key: string) => key.slice(0, key.lastIndexOf("|"));

/** The width settings read back (key → its text); anything malformed left out. */
export function widthsFromPrefs(rows: readonly { key: string; value: string }[]): WidthStore {
  const out: WidthStore = {};
  for (const { key, value } of rows) {
    if (!key.startsWith(TABLE_WIDTH_PREFIX) || !value) continue;
    const k = key.slice(TABLE_WIDTH_PREFIX.length);
    if (!k.includes("|") || k.length > TABLE_KEY_MAX) continue;
    let data: unknown;
    try { data = JSON.parse(value); } catch { continue; }
    const d = data as { k?: unknown; w?: unknown } | null;
    if (!d || !Array.isArray(d.k) || !d.w || typeof d.w !== "object") continue;
    const w: Record<string, number> = {};
    for (const [name, px] of Object.entries(d.w as Record<string, unknown>)) {
      if (typeof px === "number" && Number.isFinite(px)) w[name] = clampWidth(px);
    }
    const names = d.k.filter((x): x is string => typeof x === "string");
    if (names.length > 0 && Object.keys(w).length > 0) out[k] = { k: names, w };
  }
  return out;
}

/** A table's setting: its account key and its text ("" — back to its own widths). */
export function widthPref(key: string, t: TableWidths | undefined): { key: string; value: string } {
  return { key: `${TABLE_WIDTH_PREFIX}${key}`, value: t && Object.keys(t.w).length > 0 ? JSON.stringify(t) : "" };
}

/** The tables on this page that are this one in another shape (a filter
 *  that adds a column, one hidden), its own first. */
function shapesOf(store: WidthStore, key: string, keys: readonly string[]): string[] {
  const path = pathOf(key);
  return Object.keys(store).filter((k) => k === key || (pathOf(k) === path && sameTable(store[k].k, keys)));
}

/** The widths set for this table's columns, by name: its own, and those set
 *  on its other shapes for the columns its own does not size. */
export function widthsFor(store: WidthStore, key: string, keys: readonly string[]): Record<string, number> {
  const have = new Set(keys);
  const out: Record<string, number> = {};
  const shapes = shapesOf(store, key, keys).sort((a, b) => (a === key ? 1 : b === key ? -1 : 0)); // its own last: it wins
  for (const k of shapes) for (const [name, px] of Object.entries(store[k].w)) if (have.has(name)) out[name] = px;
  return out;
}

/** The store with these columns' widths set (a width null takes the
 *  column's off), on this table and on its other shapes on the page that
 *  have the column. `changed` are the tables' keys whose setting changed. */
export function withWidths(store: WidthStore, key: string, keys: readonly string[], set: Readonly<Record<string, number | null>>): { store: WidthStore; changed: string[] } {
  const next: WidthStore = { ...store };
  const changed: string[] = [];
  const cut = (list: readonly string[]) => list.slice(0, MAX_KEYS).map((k) => k.slice(0, MAX_KEY_CHARS));
  // this table's own entry holds every width it shows now
  const own: TableWidths = { k: cut(keys), w: widthsFor(store, key, keys) };
  for (const k of [key, ...shapesOf(store, key, keys).filter((k) => k !== key)]) {
    const t = k === key ? own : store[k];
    const w = { ...t.w };
    let moved: boolean = k === key && !store[key];
    for (const [name, px] of Object.entries(set)) {
      if (k !== key && !t.k.includes(name)) continue;
      if (px === null) { if (name in w) { delete w[name]; moved = true; } }
      else if (w[name] !== clampWidth(px)) { w[name] = clampWidth(px); moved = true; }
    }
    if (!moved) continue;
    if (Object.keys(w).length === 0) delete next[k];
    else next[k] = { k: t.k, w };
    changed.push(k);
  }
  return { store: next, changed };
}

/** The store with every shape of this table back to its own widths. */
export function withoutWidths(store: WidthStore, key: string, keys: readonly string[]): { store: WidthStore; changed: string[] } {
  const next: WidthStore = { ...store };
  const changed = shapesOf(store, key, keys);
  for (const k of changed) delete next[k];
  return { store: next, changed };
}

/** Whether any table on this page has widths of its own. */
export function pageHasWidths(store: WidthStore, pathname: string): boolean {
  const p = normalizePath(pathname);
  return Object.keys(store).some((k) => pathOf(k) === p);
}
