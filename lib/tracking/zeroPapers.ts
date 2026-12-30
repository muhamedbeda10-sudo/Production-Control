// "No production" on Shifts (#269, FLOW-6): a department that made nothing on a shift hands in no paper, so Paper gaps
// showed its paper missing for ever. A tick per department shift writes the engine's Zero Papers row (the `zero` tab:
// date, shift, department, line; lib/tracking/engine/inputs/tables.ts ZERO_COLS) with the line left blank, which covers
// every line of the department (gaps.ts isZero), or with one line of a department that hands in a paper a line (panels,
// meter boxes) when only that line made nothing (#1457); an untick voids that row (never deleted, H4). Pure: the cells, the
// check of a tick, and the day's departments as the engine's Paper gaps result names them (lib/server/zeroPapers.ts
// reads and writes the database).
import type { Cell, ExpectedPaper, Grid, PaperSlot } from "./engine";
import type { PaperChip } from "./paperChecks";
import { SHIFT_NAMES, shiftStarted, type FactoryNow, type ShiftName } from "./intake";
import { cellKey, cellText } from "./cells";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { MarkLine } from "@/lib/domain/paperCells";

/** The note a ticked row carries (the sheet's Zero Papers tab had a fifth column for it). */
export const ZERO_NOTE = "No production · ticked on Shifts";

/** A department's "no production" on a shift: its Zero Papers row (line blank: every line of the department; else the
 *  one line, as the expected-papers list writes it). */
export function zeroCells(dateISO: string, shift: ShiftName, dept: string, line = ""): Cell[] {
  return [serialOf(dateISO) ?? "", shift, dept.trim(), line, ZERO_NOTE];
}

/** What a Zero Papers row is about, as one key: day, shift, department, line (the app's: USS = LV; blank = all). */
export function zeroKeyOf(cells: readonly Cell[]): string {
  const d = cells[0];
  return [typeof d === "number" ? Math.floor(d) : cellText(d), cellKey(cells[1]), cellKey(cells[2]), screenLineOf(cells[3]) ?? ""].join("|");
}

/** The marks that stand on a day: who made nothing on a shift, and on which line of it. */
export function zeroMarks(zero: Grid, dayISO: string): { who: string; shift: ShiftName; line: MarkLine }[] {
  const rd = serialOf(dayISO);
  return zero.flatMap((c) => {
    const shift = SHIFT_NAMES.find((s) => s.toLowerCase() === cellKey(c[1]));
    return shift && typeof c[0] === "number" && Math.floor(c[0]) === rd ? [{ who: cellText(c[2]), shift, line: screenLineOf(c[3]) ?? "" }] : [];
  });
}

/** What a Change history row about a Zero Papers row says. */
export function zeroSubject(cells: readonly Cell[]): string {
  const d = cells[0], line = screenLineOf(cells[3]);
  return `No production ${typeof d === "number" ? isoOf(Math.floor(d)) : cellText(d)} ${cellText(cells[1])} ${cellText(cells[2])}${line ? ` (${line})` : ""}`.trim();
}

/** A tick or untick as the screen sends it; `line` = that line of the department alone, "" = the whole department. */
export interface NoProductionTick { date: string; shift: ShiftName; dept: string; line: MarkLine; on: boolean }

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
  /** Of a department that hands in a paper a line: each line expected on the shift, or ticked on it. */
  byLine: NoProductionLine[];
  /** Its rows on no line the list names for it (no FG, so their line is not known). */
  noLine: number;
}
export interface NoProductionLine { line: ProductLine; /** As the list writes it. */ listed: string[]; rows: number; /** That line alone. */ ticked: boolean }

/** The day's departments for one shift, from the engine's Paper gaps result (`expected`, a whole-day run of the day) and
 *  the live Zero Papers rows (`zero`: a voided row is blank, so it never matches). In the list's order; a department the
 *  list does not expect that shift is left out unless it is ticked. */
export function noProductionRows(expected: readonly ExpectedPaper[], zero: Grid, rd: number, shift: ShiftName): NoProductionRow[] {
  const key = shift === "Day" ? "day" : "night";
  const marks = zero.filter((c) => typeof c[0] === "number" && Math.floor(c[0]) === rd && cellKey(c[1]) === shift.toLowerCase());
  const ticked = new Set(marks.map((c) => `${cellKey(c[2])}|${screenLineOf(c[3]) ?? ""}`));
  const by = new Map<string, { dept: string; slots: PaperSlot[]; listed: { line: string; slot: PaperSlot }[] }>();
  for (const p of expected) {
    const k = cellKey(p.dept);
    if (!k) continue;
    const d = by.get(k) ?? { dept: p.dept.trim(), slots: [], listed: [] };
    by.set(k, d);
    d.slots.push(p[key]);
    if (p.listed) d.listed.push({ line: p.line.trim(), slot: p[key] });
  }
  const out: NoProductionRow[] = [];
  for (const [k, d] of by) {
    if (!d.listed.length) continue; // only rows of a line the list does not expect: not a paper department
    const sum = (xs: readonly PaperSlot[]) => xs.reduce((n, s) => n + s.rows, 0), rows = sum(d.slots), on = ticked.has(`${k}|`), has = (s: PaperSlot["state"]) => d.listed.some((x) => x.slot.state === s);
    // a line's own tick closes that line only: the department's paper is still missing while the other line's is
    const state: NoProductionState = rows > 0 ? "received" : on ? "zero" : has("missing") ? "missing" : has("zero") ? "zero" : has("dayOff") ? "dayOff" : "notExpected";
    if (state === "notExpected" && !on) continue;
    const lines = PRODUCT_LINES.filter((l) => d.listed.some((x) => screenLineOf(x.line) === l));
    const byLine = lines.length < 2 ? [] : lines.flatMap((line): NoProductionLine[] => {
      const own = d.listed.filter((x) => screenLineOf(x.line) === line), said = ticked.has(`${k}|${line}`);
      return said || own.some((x) => x.slot.state !== "notExpected") ? [{ line, listed: own.map((x) => x.line), rows: sum(own.map((x) => x.slot)), ticked: said }] : [];
    });
    out.push({ dept: d.dept, lines, rows, state, ticked: on, byLine, noLine: rows - sum(d.listed.map((x) => x.slot)) });
  }
  return out;
}

/** The one line a tick is about: none for the whole department, nor for one that hands in a single line's paper. */
export const markLineOf = (row: NoProductionRow | undefined, line: MarkLine): MarkLine => (row && row.lines.length === 1 && row.lines[0] === line ? "" : line);

/** Why a department, or one line of it, cannot be ticked "no production" now (null: it can). One with production rows on
 *  the shift made something: refused, never written beside its rows (the rows are voided on the Log first if wrong). */
export function tickRefusal(row: NoProductionRow | undefined, shift: ShiftName, line: MarkLine = ""): string | null {
  if (!row) return `This department hands in no ${shift.toLowerCase()} paper on the expected-papers list.`;
  const at = markLineOf(row, line), own = row.byLine.find((x) => x.line === at);
  if (at && !own) return `${row.dept} hands in no ${shift.toLowerCase()} paper of ${at} on the expected-papers list.`;
  const rows = own ? own.rows : row.rows, free = at ? undefined : row.byLine.find((x) => x.rows === 0 && !x.ticked);
  if (rows > 0) return `${row.dept}${at && ` (${at})`} has ${rows} production row${rows === 1 ? "" : "s"} recorded on this shift, so it made something.${free ? ` ${free.line} has none: it can be marked by itself.` : ""} If they are wrong, void them in All rows first.`;
  return null;
}

/** What a screen offers to say, or to take back, about a department's shift. */
export interface NoProductionOffer { dept: string; line: MarkLine; ticked: boolean; rows: number; /** Rows of the shift that name no line. */ noLine: number }

/** The whole department while nothing of it is recorded, and each line of two with no row of its own. A mark that stands is
 *  always there to be taken back. */
export function noProductionOffers(row: NoProductionRow): NoProductionOffer[] {
  const { dept, rows, ticked, noLine } = row, apart = rows > 0 || row.byLine.some((x) => x.ticked);
  return [
    ...(ticked || !apart ? [{ dept, line: "" as const, ticked, rows, noLine }] : []),
    ...row.byLine.filter((x) => x.ticked || (!ticked && x.rows === 0 && (apart || row.byLine.length > 1))).map((x) => ({ dept, line: x.line as MarkLine, ticked: x.ticked, rows: x.rows, noLine })),
  ];
}

/** The expected papers of a day that holds no production row, from the Record papers strip (no row counts in it: there
 *  are none). A paper the strip shows ok on such a day is a day off or a zero paper; noProductionRows tells them apart
 *  by the Zero Papers rows. */
export function chipsAsExpected(chips: readonly PaperChip[]): ExpectedPaper[] {
  const slot = (s: PaperChip["day"]): PaperSlot => ({ state: s === "missing" ? "missing" : s === "none" ? "notExpected" : "dayOff", rows: 0 });
  return chips.map((c) => ({ dept: c.dept, line: c.line, listed: true, day: slot(c.day), night: slot(c.night) }));
}
