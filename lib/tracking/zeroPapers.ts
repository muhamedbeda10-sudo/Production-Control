// "No production" on Shifts (#269, FLOW-6): a department that made nothing on a shift hands in no paper, so Paper gaps
// showed its paper missing for ever. A tick per department shift writes the engine's Zero Papers row (the `zero` tab:
// date, shift, department, line; lib/tracking/engine/inputs/tables.ts ZERO_COLS) with the line left blank, which covers
// every line of the department (gaps.ts isZero); an untick voids that row (never deleted, H4). Pure: the cells, the
// check of a tick, and the day's departments as the engine's Paper gaps result names them (lib/server/zeroPapers.ts
// reads and writes the database; components/NoProductionTicks.tsx shows it).
import type { Cell, ExpectedPaper, Grid, PaperSlot } from "./engine";
import type { PaperChip } from "./paperChecks";
import { SHIFT_NAMES, shiftStarted, type FactoryNow, type ShiftName } from "./intake";
import { cellKey, cellText } from "./cells";
import { isoOf, serialOf } from "@/lib/domain/dates";

/** The note a ticked row carries (the sheet's Zero Papers tab had a fifth column for it). */
export const ZERO_NOTE = "No production · ticked on Shifts";

/** A department's "no production" on a shift: its Zero Papers row (line blank: every line of the department). */
export function zeroCells(dateISO: string, shift: ShiftName, dept: string): Cell[] {
  return [serialOf(dateISO) ?? "", shift, dept.trim(), "", ZERO_NOTE];
}

/** What a Zero Papers row is about, as one key: day, shift, department, line (lower case). */
export function zeroKeyOf(cells: readonly Cell[]): string {
  const d = cells[0];
  return [typeof d === "number" ? Math.floor(d) : cellText(d), cellKey(cells[1]), cellKey(cells[2]), cellKey(cells[3])].join("|");
}

/** What a Change history row about a Zero Papers row says. */
export function zeroSubject(cells: readonly Cell[]): string {
  const d = cells[0], line = cellText(cells[3]);
  return `No production ${typeof d === "number" ? isoOf(Math.floor(d)) : cellText(d)} ${cellText(cells[1])} ${cellText(cells[2])}${line ? ` (${line})` : ""}`.trim();
}

/** A tick or untick as the screen sends it. */
export interface NoProductionTick { date: string; shift: ShiftName; dept: string; on: boolean }

/** Why a tick cannot be taken as sent (null: it can): a day, a shift that has begun, a department. */
export function noProductionIssue(t: { date: unknown; shift: unknown; dept: unknown }, now: FactoryNow): string | null {
  const date = typeof t.date === "string" ? t.date : "";
  if (serialOf(date) === null) return "Pick the day.";
  const shift = SHIFT_NAMES.find((s) => s === t.shift);
  if (!shift) return "Pick the shift: Day or Night.";
  if (typeof t.dept !== "string" || !t.dept.trim()) return "Pick the department.";
  if (!shiftStarted(date, shift, now)) return `The ${shift} shift of ${date} has not started yet: it cannot be marked.`;
  return null;
}

/** A department's paper on the shift, as the Shifts tick shows it. */
export type NoProductionState = "received" | "zero" | "missing" | "dayOff" | "notExpected";
export interface NoProductionRow {
  dept: string;
  /** The lines its papers are for, as the app names them (TR, LV, MB). */
  lines: string[];
  /** Production rows recorded for the department on the shift. */
  rows: number;
  state: NoProductionState;
  /** A live "no production" row of the department and shift (line blank) is recorded. */
  ticked: boolean;
}

const LINE_NAME: Record<string, string> = { tx: "TR", uss: "LV", pss: "LV", lv: "LV", mb: "MB" };
const lineName = (l: string) => LINE_NAME[l.trim().toLowerCase()] ?? l.trim();
const LINE_ORDER = ["TR", "LV", "MB"];

/** The day's departments for one shift, from the engine's Paper gaps result (`expected`, a whole-day run of the day) and
 *  the live Zero Papers rows (`zero`: a voided row is blank, so it never matches). In the list's order; a department the
 *  list does not expect that shift is left out unless it is ticked. */
export function noProductionRows(expected: readonly ExpectedPaper[], zero: Grid, rd: number, shift: ShiftName): NoProductionRow[] {
  const key = shift === "Day" ? "day" : "night";
  const ticked = new Set(zero.filter((c) => typeof c[0] === "number" && Math.floor(c[0]) === rd && cellKey(c[1]) === shift.toLowerCase() && !cellText(c[3])).map((c) => cellKey(c[2])));
  const by = new Map<string, { dept: string; lines: string[]; slots: PaperSlot[]; listed: PaperSlot[] }>();
  for (const p of expected) {
    const k = cellKey(p.dept);
    if (!k) continue;
    const d = by.get(k) ?? { dept: p.dept.trim(), lines: [], slots: [], listed: [] };
    by.set(k, d);
    d.slots.push(p[key]);
    if (!p.listed) continue;
    d.listed.push(p[key]);
    if (!d.lines.includes(p.line.trim())) d.lines.push(p.line.trim());
  }
  const out: NoProductionRow[] = [];
  for (const [k, d] of by) {
    if (!d.listed.length) continue; // only rows of a line the list does not expect: not a paper department
    const rows = d.slots.reduce((n, s) => n + s.rows, 0), on = ticked.has(k), has = (s: PaperSlot["state"]) => d.listed.some((x) => x.state === s);
    const state: NoProductionState = rows > 0 ? "received" : on || has("zero") ? "zero" : has("missing") ? "missing" : has("dayOff") ? "dayOff" : "notExpected";
    if (state === "notExpected" && !on) continue;
    const lines = [...new Set(d.lines.map(lineName))].sort((a, b) => LINE_ORDER.indexOf(a) - LINE_ORDER.indexOf(b));
    out.push({ dept: d.dept, lines, rows, state, ticked: on });
  }
  return out;
}

/** Why a department cannot be ticked "no production" now (null: it can). A department with production rows on the
 *  shift made something: refused, never written beside its rows (the rows are voided on the Log first if wrong). */
export function tickRefusal(row: NoProductionRow | undefined, shift: ShiftName): string | null {
  if (!row) return `This department hands in no ${shift.toLowerCase()} paper on the expected-papers list.`;
  if (row.rows > 0) return `${row.dept} has ${row.rows} production row${row.rows === 1 ? "" : "s"} recorded on this shift, so it made something. If they are wrong, void them in All rows first.`;
  return null;
}

/** The expected papers of a day that holds no production row, from the Record papers strip (no row counts in it: there
 *  are none). A paper the strip shows ok on such a day is a day off or a zero paper; noProductionRows tells them apart
 *  by the Zero Papers rows. */
export function chipsAsExpected(chips: readonly PaperChip[]): ExpectedPaper[] {
  const slot = (s: PaperChip["day"]): PaperSlot => ({ state: s === "missing" ? "missing" : s === "none" ? "notExpected" : "dayOff", rows: 0 });
  return chips.map((c) => ({ dept: c.dept, line: c.line, listed: true, day: slot(c.day), night: slot(c.night) }));
}
