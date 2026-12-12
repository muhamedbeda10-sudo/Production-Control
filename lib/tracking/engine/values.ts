// Plain values as the inputs hold them (a cell: number, text, true / false, '' = blank) and the rules the engine applies
// to them: blank, number, text, equality and sort order. One place, so every rule reads a value the same way.
export type Cell = string | number | boolean;
export type Row = Cell[];
export type Grid = Row[];
/** A value as the engine meets it: a cell, or nothing (a missing cell, a lookup that found nothing). */
export type Value = Cell | null | undefined;

export const isNum = (x: unknown): x is number => typeof x === "number" && isFinite(x);
/** A value as a number: a number itself, true = 1, anything else 0. */
export const N = (x: unknown): number => (isNum(x) ? x : x === true ? 1 : 0);
/** The number, else 0 (unlike N, true is 0 too). */
export const num0 = (x: unknown): number => (isNum(x) ? x : 0);
export const blank = (x: unknown): x is "" | null | undefined => x === "" || x === null || x === undefined;
/** A part's short name: its '(HV / LV)'-style notes dropped (the Pieces and Sources tabs). */
export const shortName = (name: string): string => name.replace(/\s*\([^)]*\)/g, "");
export const lc = (x: unknown): string => String(x).toLowerCase();
/** An attendance row carried from an earlier day by the sheet's att_carry.py (D127, ADR 0042): its note, and the day. */
export const CARRIED_NOTE = /carried from (\d\d-\d\d-\d{4})/;
/** A value as text: blank = '', a number without float noise, TRUE / FALSE. */
export function str(x: unknown): string {
  if (blank(x)) return "";
  if (isNum(x)) return Number.isInteger(x) ? String(x) : String(+x.toPrecision(15));
  if (x === true) return "TRUE";
  if (x === false) return "FALSE";
  return String(x);
}
/** Text with the outer spaces gone and inner runs of spaces made one. */
export const trimS = (s: unknown): string => str(s).replace(/^ +| +$/g, "").replace(/ {2,}/g, " ");
/** Equal values: numbers by value, text without regard to case; a number never equals text. */
export function eq(a: unknown, b: unknown): boolean {
  if (isNum(a) && isNum(b)) return Math.abs(a - b) < 1e-9;
  if (isNum(a) || isNum(b)) return false;
  return lc(str(a)) === lc(str(b));
}
export const floor = (x: number): number => Math.floor(x + 1e-9);
export const ceil = (x: number): number => Math.ceil(x - 1e-9);
const roundHalf = (x: number): number => (x < 0 ? -Math.round(-x + 1e-9) : Math.round(x + 1e-9));
/** A whole number with thousands separators ('1,234'). */
export function fmtInt(x: unknown): string {
  const n = roundHalf(N(x)), s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (n < 0 ? "-" : "") + s;
}
/** Sort order of values: numbers, then text (case-insensitive), then true / false; blanks last. */
function compareValues(a: unknown, b: unknown): number {
  const kind = (v: unknown) => (blank(v) ? 3 : isNum(v) ? 0 : typeof v === "boolean" ? 2 : 1);
  const ta = kind(a), tb = kind(b);
  if (ta !== tb) return ta - tb;
  if (ta === 0) return (a as number) - (b as number);
  if (ta === 1) { const x = lc(a), y = lc(b); return x < y ? -1 : x > y ? 1 : 0; }
  return 0;
}
/** Rows sorted by columns ([column, ascending]...), blanks always last, equal rows in their order. */
export function stableSort<T extends readonly unknown[]>(rows: readonly T[], keys: readonly (readonly [number, boolean])[]): T[] {
  return rows
    .map((r, i) => [r, i] as const)
    .sort((p, q) => {
      for (const [ci, asc] of keys) {
        const a = p[0][ci], b = q[0][ci];
        const c = blank(a) || blank(b) ? (blank(a) ? 1 : 0) - (blank(b) ? 1 : 0) : asc ? compareValues(a, b) : -compareValues(a, b);
        if (c) return c;
      }
      return p[1] - q[1];
    })
    .map((p) => p[0]);
}
/** A row cut or filled with '' to n cells. */
export function padRow<T>(r: readonly T[], n: number): (T | "")[] {
  const out: (T | "")[] = r.slice(0, n);
  while (out.length < n) out.push("");
  return out;
}
/** Cell i of a row; '' for a missing row, a missing cell or a blank one. */
export const col = (r: readonly Value[] | null | undefined, i: number): Cell => {
  const v = r && i < r.length ? r[i] : undefined;
  return blank(v) ? "" : v;
};
/** SUMIF over a map kept by lower-case key: 0 for a key never added. */
export function sumIf(map: Record<string, number>, key: unknown): number { const v = map[lc(key)]; return v || 0; }
/** Adds a number to a map's key (lower case); anything but a number adds nothing. */
export function addTo(map: Record<string, number>, key: unknown, q: unknown): void { if (!isNum(q)) return; const k = lc(key); map[k] = (map[k] || 0) + q; }
