// The rows behind a figure, by what they made (#1441): one line for an item, its pieces by shift, the orders they went on
// and the paper of each part. No figure of its own: it adds up the rows it is given. Pure.
import { itemName } from "@/lib/domain/itemName";
import type { ProductLine } from "@/lib/domain/lines";
import { norm } from "./partsMap";
import type { LogEntry } from "./recordingLog";

export type Sum = [name: string, pieces: number];
export interface ItemRow { item: string; code: string; line: ProductLine; mo: string; /** The other orders its pieces went on. */ also?: string[]; shift: string; pieces: number; recording: number | null }
/** Pieces of one shift, and the paper that gave the most of them. */
export interface ItemPart { shift: "Day" | "Night" | ""; n: number; recording: number | null }
export interface FigureItem { key: string; name: string; code: string; line: ProductLine; n: number; parts: ItemPart[]; /** The most first; "" = on no order. */ orders: Sum[]; /** Pieces of one row went on several orders: how many on each is not known here. */ shared: boolean }

type Row = Pick<LogEntry, "line" | "bom" | "fg" | "mo" | "placedMo" | "placedOn">;
export interface Made { line: ProductLine; item: string; code: string }
/** What a recorded row made, off the plans: a box's and a panel's paper writes only a code. The line is the plan's own: an LV
 *  paper can read as a transformer's. An order's own product comes first; a row on no order reads its item's. */
export function madeOf(boxes: readonly { mo: string; bom: string; fgCode?: string | null; product?: string | null }[], bomOf: (e: Row) => { line: ProductLine; bom: string }): (e: Row) => Made {
  const products = new Map<string, string>();
  for (const r of boxes) for (const k of [r.mo, r.bom, r.fgCode]) if (k && r.product && !products.has(norm(k))) products.set(norm(k), r.product);
  return (e) => { const at = bomOf(e), code = at.bom || e.bom || e.fg; return { line: at.line, code, item: itemName(at.line, products.get(norm(e.placedMo || e.mo)) ?? products.get(norm(code)) ?? products.get(norm(e.fg)), code) }; };
}
/** The rows a figure of pieces counts. Two departments can share a stage's title (a box is pressed, its brackets are bent):
 *  the figure names the parts it counted, so the rest are left out, and only where what stays adds up to it. */
export function countedRows<T extends { part: string; partsNo: string; pieces: number }>(rows: readonly T[], cell: { pieces: number; loose: readonly { part: string }[] }): readonly T[] {
  const parts = new Set(cell.loose.map((p) => norm(p.part))), kept = rows.filter((r) => parts.has(norm(r.partsNo ? `Part ${r.partsNo}` : r.part)));
  if (!cell.pieces && !cell.loose.length) return [];
  return kept.length && kept.reduce((n, r) => n + r.pieces, 0) === cell.pieces ? kept : rows;
}
/** The papers to show: those behind the parts of the first items, then the ones with the most pieces. */
export const papersFirst = (items: readonly FigureItem[], papers: readonly Sum[], most: number): number[] =>
  [...new Set([...items.flatMap((x) => x.parts.flatMap((p) => (p.recording === null ? [] : [p.recording]))), ...papers.map(([id]) => Number(id))])].slice(0, most);

const SHIFTS = ["Day", "Night", ""] as const;
const shiftOf = (s: string) => SHIFTS.find((x) => x.toLowerCase() === s.trim().toLowerCase()) ?? "";
const sum = (rows: readonly ItemRow[]) => rows.reduce((n, r) => n + r.pieces, 0);
/** What rows add up to by a name, the most first. */
export function sumBy<T extends { pieces: number }>(rows: readonly T[], of: (r: T) => string): Sum[] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(of(r), (by.get(of(r)) ?? 0) + r.pieces);
  return [...by].sort((a, b) => b[1] - a[1]);
}

function ordersOf(own: readonly ItemRow[]): Sum[] {
  const had = sumBy(own, (r) => r.mo), known = new Set(had.map(([mo]) => mo));
  return [...had, ...[...new Set(own.flatMap((r) => r.also ?? []))].filter((mo) => !known.has(mo)).map((mo): Sum => [mo, 0])];
}

/** Items of one name and two codes are two lines: they are not the same thing made. */
export function itemsOf(rows: readonly ItemRow[]): FigureItem[] {
  const by = new Map<string, ItemRow[]>();
  for (const r of rows) { const key = `${r.line}|${r.item}|${r.code}`, was = by.get(key); if (was) was.push(r); else by.set(key, [r]); }
  return [...by].map(([key, own]) => ({
    key, name: own[0].item, code: own[0].code, line: own[0].line, n: sum(own), orders: ordersOf(own), shared: own.some((r) => r.also?.length),
    parts: SHIFTS.flatMap((shift) => {
      const mine = own.filter((r) => shiftOf(r.shift) === shift), n = sum(mine);
      if (!n) return [];
      const [most] = sumBy(mine.filter((r) => r.recording !== null), (r) => String(r.recording));
      return [{ shift, n, recording: most ? Number(most[0]) : null }];
    }),
  })).sort((a, b) => b.n - a.n);
}
