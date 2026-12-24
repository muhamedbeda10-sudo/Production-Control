// Rows typed on the Log as in Excel (#941, Beda 16-12): a row typed in the empty row at the table's foot, a recorded
// row duplicated (Ctrl + D) or rows pasted from Excel. Pure: what a typed row holds, and the rows a paste gives. The
// rules a row meets are the server's (lib/server/paperIntake.ts reviewTypedRows, the same as a paper's rows).
import { calendarDate, isoOf, toISODate } from "@/lib/domain/dates";
import type { LogEntry } from "./recordingLog";

/** A production row being typed: the Fix form's fields with its Parts #; `key` keeps it while it is typed. */
export interface TypedRow { key: number; date: string; shift: string; stage: string; machine: string; fg: string; bom: string; part: string; partsNo: string; qty: number | null; mo: string }
export type TypedField = Exclude<keyof TypedRow, "key">;

/** The table's columns a paste fills, in the Log's order when the pasted rows have no heads. */
export const PASTE_ORDER: readonly TypedField[] = ["shift", "stage", "machine", "fg", "part", "partsNo", "qty", "mo"];
/** A pasted head's words -> its field (the Log's own heads, the paper's usual ones). */
const HEADS: Record<string, TypedField> = {
  day: "date", date: "date", shift: "shift", stage: "stage", machine: "machine", fg: "fg", "fg · bom": "fg", bom: "bom", part: "part", item: "part",
  "parts #": "partsNo", "parts no": "partsNo", "parts no.": "partsNo", "part #": "partsNo", "part no": "partsNo", qty: "qty", quantity: "qty",
  mo: "mo", "placed on": "mo", "for mo": "mo",
};
const head = (s: string) => HEADS[s.trim().toLowerCase().replace(/\s+/g, " ")];

/** A new row on the day shown, taking the shift, stage and machine of the row before it (as a paper's lines repeat). */
export const blankTyped = (key: number, date: string, like?: Partial<TypedRow>): TypedRow => ({
  key, date, shift: like?.shift ?? "", stage: like?.stage ?? "", machine: like?.machine ?? "", fg: "", bom: "", part: "", partsNo: "", qty: null, mo: "",
});

/** Nothing typed in it beyond what it took from the row before. */
export const typedEmpty = (r: TypedRow) => !r.fg && !r.bom && !r.part && !r.partsNo && r.qty === null && !r.mo;

/** A recorded row duplicated (Ctrl + D): every field but its quantity, on the day shown. */
export const typedFrom = (e: LogEntry, key: number, date: string): TypedRow => ({
  key, date, shift: e.shift, stage: e.stage, machine: e.machine, fg: e.fg, bom: e.bom, part: e.part, partsNo: e.partsNo, qty: null, mo: e.mo,
});

const qtyOf = (s: string): number | null => {
  const n = Number(s.replace(/,/g, "").trim());
  return s.trim() !== "" && Number.isFinite(n) ? n : null;
};

/** The rows of a paste from Excel (tab-separated): by its first line's heads when it has them, else in the Log's column
 *  order. A day that is not YYYY-MM-DD is the day shown; empty lines are left out. */
/** A pasted day as Excel copies it: 2026-12-16, 16/12/2026 (16-12-26), or its day serial; any other text is kept as
 *  typed so the review refuses that row (never put quietly on the day shown). */
export function dayOfPaste(v: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(v);
  if (dmy) { const d = calendarDate(dmy[3].length === 2 ? 2000 + +dmy[3] : +dmy[3], +dmy[2], +dmy[1]); return d ? toISODate(d) : v; }
  return /^\d{5}$/.test(v) ? isoOf(+v) : v;
}

export function typedOfPaste(text: string, date: string, firstKey: number): TypedRow[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "").map((l) => l.split("\t"));
  if (!lines.length) return [];
  const heads = lines[0].map(head);
  const named = heads.filter(Boolean).length >= 2;
  const fields = named ? heads : PASTE_ORDER;
  return (named ? lines.slice(1) : lines).map((cells, i) => {
    const r = blankTyped(firstKey + i, date);
    cells.forEach((c, k) => {
      const f = fields[k], v = c.trim();
      if (!f) return;
      if (f === "qty") r.qty = qtyOf(v);
      else if (f === "date") r.date = v ? dayOfPaste(v) : date;
      else r[f] = v;
    });
    // with no heads the fourth column is the Log's "FG · BOM": a code that is no FG's is a BoM
    if (!named && r.fg && !/^(FG|TX)-/i.test(r.fg)) { r.bom = r.fg; r.fg = ""; }
    return r;
  }).filter((r) => !typedEmpty(r) || r.stage);
}

/** An attendance row being typed on Log › Attendance (Beda 16-12: rows added as on Production): its shift, department
 *  and the paper's six figures; `key` keeps it while it is typed. */
export interface AttTyped { key: number; shift: string; dept: string; present: number | null; absent: number | null; vacation: number | null; rental: number | null; overtime: number | null; leadman: number | null }
export const ATT_TYPED_FIGURES = ["present", "absent", "vacation", "rental", "overtime", "leadman"] as const;
type AttTypedField = Exclude<keyof AttTyped, "key">;
const ATT_PASTE_ORDER: readonly AttTypedField[] = ["shift", "dept", ...ATT_TYPED_FIGURES];
const ATT_HEADS: Record<string, AttTypedField> = {
  shift: "shift", department: "dept", dept: "dept", present: "present", absent: "absent", vacation: "vacation", rental: "rental", overtime: "overtime", ot: "overtime", leadman: "leadman",
};

/** A new attendance row taking the shift of the row before it. */
export const blankAttTyped = (key: number, like?: Partial<AttTyped>): AttTyped => ({
  key, shift: like?.shift ?? "", dept: like?.dept ?? "", present: null, absent: null, vacation: null, rental: null, overtime: null, leadman: null,
});
/** No figure typed in it. */
export const attTypedEmpty = (r: AttTyped) => ATT_TYPED_FIGURES.every((k) => r[k] === null);

/** The attendance rows of a paste from Excel (tab-separated): by its heads when it has them, else Shift, Department,
 *  Present, Absent, Vacation, Rental, Overtime, Leadman. */
export function attTypedOfPaste(text: string, firstKey: number): AttTyped[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "").map((l) => l.split("\t"));
  if (!lines.length) return [];
  const heads = lines[0].map((s) => ATT_HEADS[s.trim().toLowerCase()]);
  const named = heads.filter(Boolean).length >= 2;
  const fields = named ? heads : ATT_PASTE_ORDER;
  return (named ? lines.slice(1) : lines).map((cells, i) => {
    const r = blankAttTyped(firstKey + i);
    cells.forEach((c, k) => {
      const f = fields[k], v = c.trim();
      if (!f) return;
      if (f === "shift" || f === "dept") r[f] = v;
      else r[f] = qtyOf(v);
    });
    return r;
  }).filter((r) => r.dept || !attTypedEmpty(r));
}
