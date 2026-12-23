// A delayed MO's note as the engine's MO Follow-up row (tab `mof`, spec #511): the report day, the MO key, the reason,
// the recovery plan and the expected date. A note is a new row each time (never changed or deleted); the engine takes,
// per column, the newest row up to the report day (lib/tracking/engine/weeklyPlan.ts).
import type { Cell } from "./engine";
import { MOF_COLS } from "./engine/inputs/tables"; // the inner file: the Management report's screen reaches this one
import type { DelayReason } from "@/lib/domain/delayNotes";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { cellText } from "./cells";
import { INPUT_RANGES } from "./sheetInputs";

/** What a note's cell holds where the person left it empty: the engine takes the newest cell that is not blank, so an
 *  empty cell would let an older note show through. "-" is read as nothing typed (no typed date: the computed one shows). */
export const NOTE_NONE = "-";

/** A note's text as the report shows it: "-" and blanks are nothing. */
export const noteText = (v: unknown): string => {
  const t = cellText(v);
  return t === NOTE_NONE ? "" : t;
};

/** What is typed on a delayed MO's row: its MO key (the engine's "MO | SOI"), on the report day (YYYY-MM-DD). */
export interface DelayNote {
  day: string;
  moKey: string;
  reason: DelayReason;
  /** The recovery plan ("" = none; left out = an older note's stands). */
  action?: string;
  /** The expected completion day (YYYY-MM-DD), or null for the engine's computed one (left out = an older note's stands). */
  expected?: string | null;
}

const WIDTH = INPUT_RANGES.find((r) => r.key === "mof")!.cols; // the MO Follow-up tab's columns

/** The MO Follow-up row of a note. An empty recovery plan or expected date is written as NOTE_NONE; one left out stays
 *  blank, so the engine goes on taking the older note's. */
export function delayNoteCells(n: DelayNote): Cell[] {
  const c: Cell[] = Array.from({ length: WIDTH }, () => "");
  c[MOF_COLS.date] = serialOf(n.day) ?? "";
  c[MOF_COLS.moKey] = n.moKey; // as the engine writes it: it matches the note on it
  c[MOF_COLS.delayReason] = n.reason;
  if (n.action !== undefined) c[MOF_COLS.action] = n.action.trim() || NOTE_NONE;
  if (n.expected !== undefined) c[MOF_COLS.expectedDelivery] = (n.expected && serialOf(n.expected)) || NOTE_NONE;
  return c;
}

/** The note as Change history names it: the MO key and its day. */
export function delayNoteSubject(cells: readonly Cell[]): string {
  const d = cells[MOF_COLS.date];
  return `Delay note · ${cellText(cells[MOF_COLS.moKey])}${typeof d === "number" ? ` · ${isoOf(d)}` : ""}`;
}

/** The MOs whose newest note of this very day already says this reason: the same press twice adds nothing. `rows` in the
 *  order they were kept. */
export function saidAlready(rows: readonly (readonly Cell[])[], day: string, reason: DelayReason): Set<string> {
  const at = serialOf(day), last = new Map<string, string>();
  for (const c of rows) if (c[MOF_COLS.date] === at) last.set(String(c[MOF_COLS.moKey] ?? ""), noteText(c[MOF_COLS.delayReason]));
  return new Set([...last].filter(([, said]) => said === reason).map(([moKey]) => moKey));
}
