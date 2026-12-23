// The papers of a day as a grid, department by shift (#1257): its shapes and names, for the server that builds it
// (lib/tracking/paperGrid.ts) and the screen that draws it. Pure.
import type { ShopLine } from "@/lib/domain/lines";

/** One department shift: how many papers it owes and how many are in; `word` = why none is owed or how it was closed. */
export interface PaperCell { due: number; got: number; rows: number; word: "" | "No production" | "Day off" }
export interface PaperRow { dept: string; label: string; day: PaperCell; night: PaperCell }
export interface PaperGroup { shop: ShopLine; title: string; due: number; got: number; rows: PaperRow[] }

/** A department's name without the line its group already says: "Laser Cutting TX" -> "Laser cutting". */
export function deptLabel(dept: string): string {
  const s = dept.replace(/^Transformer\s+/i, "").replace(/\bUSS\/MB\b/i, "").replace(/\s+(TX|TR|LV\/MB|USS\/LV)$/i, "").replace(/\s+Machine$/i, "").trim() || dept;
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/** A cell of the grid as the address keeps it ("Laser Cutting TX~Night"). */
export const paperKey = (dept: string, shift: string) => `${dept}~${shift}`;
export function paperOfKey(key: string): { dept: string; shift: string } | null {
  const at = key.lastIndexOf("~");
  return at > 0 ? { dept: key.slice(0, at), shift: key.slice(at + 1) } : null;
}

/** The department shifts that still owe a paper, of the shift shown: named first, in the grid's order. */
export interface MissingCell { key: string; dept: string; shift: "day" | "night"; left: number }
export const missingCells = (groups: readonly PaperGroup[], shift: "full" | "day" | "night"): MissingCell[] =>
  groups.flatMap((g) => g.rows.flatMap((r) => (["day", "night"] as const).flatMap((s) => {
    const c = r[s];
    return (shift === "full" || shift === s) && c.got < c.due ? [{ key: paperKey(r.dept, s === "day" ? "Day" : "Night"), dept: r.dept, shift: s, left: c.due - c.got }] : [];
  })));
