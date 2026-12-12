// A delayed MO's note as the engine's MO Follow-up row (tab `mof`, spec #511): the report day, the MO key, the reason,
// the recovery plan and the expected date. A note is a new row each time (never changed or deleted); the engine takes,
// per column, the newest row up to the report day (lib/tracking/engine/weeklyPlan.ts).
import { MOF_COLS, type Cell } from "./engine";
import { NOTE_NONE, type DelayReason } from "@/lib/domain/delayNotes";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { cellText } from "./cells";

/** What is typed on a delayed MO's row: its MO key (the engine's "MO | SOI"), on the report day (YYYY-MM-DD). */
export interface DelayNote {
  day: string;
  moKey: string;
  reason: DelayReason;
  /** The recovery plan ("" = none). */
  action: string;
  /** The expected completion day (YYYY-MM-DD), or null for the engine's computed one. */
  expected: string | null;
}

const WIDTH = 6; // the MO Follow-up tab's columns (lib/tracking/sheetInputs.ts)

/** The MO Follow-up row of a note. An empty recovery plan or expected date is written as NOTE_NONE. */
export function delayNoteCells(n: DelayNote): Cell[] {
  const c: Cell[] = Array.from({ length: WIDTH }, () => "");
  c[MOF_COLS.date] = serialOf(n.day) ?? "";
  c[MOF_COLS.moKey] = n.moKey; // as the engine writes it: it matches the note on it
  c[MOF_COLS.delayReason] = n.reason;
  c[MOF_COLS.action] = n.action.trim() || NOTE_NONE;
  c[MOF_COLS.expectedDelivery] = (n.expected && serialOf(n.expected)) || NOTE_NONE;
  return c;
}

/** The note as Change history names it: the MO key and its day. */
export function delayNoteSubject(cells: readonly Cell[]): string {
  const d = cells[MOF_COLS.date];
  return `Delay note · ${cellText(cells[MOF_COLS.moKey])}${typeof d === "number" ? ` · ${isoOf(d)}` : ""}`;
}

/** Why a note cannot be saved for this day, or null: an expected date before the report day is refused. */
export function delayNoteIssue(n: DelayNote): string | null {
  if (serialOf(n.day) === null) return "Pick the report day.";
  if (n.expected !== null && serialOf(n.expected) === null) return "The expected date is not a date.";
  if (n.expected !== null && n.expected < n.day) return "The expected date is before the report day.";
  return null;
}
