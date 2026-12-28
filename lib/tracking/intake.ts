// The papers' intake of the production report: the rows typed off a paper on Record papers (or sent by Claude through
// the API), how each is checked and turned into a Log / Attendance row of the engine's inputs (the sheet's own
// columns, so the engine counts it exactly like a row typed in the sheet), and the factory's rules for reading a
// paper. No AI reads papers in the app (Beda 13-12, #591). Pure; the record is lib/server/paperIntake.ts.
// the engine's inner files, not its entry: the Log and Read-papers screens load this file, and the entry would bring
// the whole engine into their bundles (#291, docs/performance.md)
import type { Cell, TrackInputs } from "./engine";
import { partNos } from "@/lib/domain/rules/partNumbers";
import { PLAN, RECORD_STAGES } from "./engine/layout";
import { attendanceDepts } from "./engine/report/att";
import { ATT_COLS as ATT, LOG_COLS as LOG, partsMapLines } from "./engine/inputs/tables";
import { factoryClockHHMM, factoryDayISO, isoOf, serialOf } from "@/lib/domain/dates";
import { ATTENDANCE_TIME, SHIFT_NAMES, type ShiftName } from "@/lib/domain/shifts";
import { RECORD_PERM } from "@/lib/domain/permissions";
import { normMo } from "@/lib/domain/mo";
import type { ProductLine } from "@/lib/domain/lines";
import { formatFigure } from "@/lib/domain/format";

export { SHIFT_NAMES, type ShiftName };

/** Who may read papers into the report and record them (`report.record`, tickable since #271). */
export const INTAKE_PERM = RECORD_PERM;

/** App-recorded rows are numbered from here, after every row the sheet can have (TrackRow.rowNo). */
export const APP_ROW0 = 1_000_000;

/** When each shift starts on the factory's clock (the plant's shift times: day 07:00, night 19:00). */
export const SHIFT_START: Record<ShiftName, string> = { Day: ATTENDANCE_TIME.day.slice(0, 5), Night: ATTENDANCE_TIME.night.slice(0, 5) };
/** The factory's "now" on its clock (factoryZoneAt): its day and its clock, "HH:MM". */
export interface FactoryNow { today: string; hhmm: string }
export const factoryNow = (at: Date): FactoryNow => ({ today: factoryDayISO(at), hhmm: factoryClockHHMM(at) });
/** The day before an ISO day. */
export const dayBefore = (iso: string): string => isoOf((serialOf(iso) ?? 0) - 1);
/** Whether a day's shift has begun by `now` (a day before today always has; a later day never). */
export function shiftStarted(date: string, shift: ShiftName | "", now: FactoryNow): boolean {
  if (date !== now.today) return date < now.today;
  return !shift || now.hhmm >= SHIFT_START[shift];
}
/** The day a paper of this shift is taken on when it names none: `dayISO`, or the day before when that day's shift has
 *  not begun yet (a night paper read the next morning is last night's, never tonight's). */
export function shiftDay(dayISO: string, shift: ShiftName | "", now: FactoryNow): string {
  return dayISO === now.today && !shiftStarted(dayISO, shift, now) ? dayBefore(dayISO) : dayISO;
}

/** The shift running at `now` and the day it started on: Night from its start until the Day shift begins the next
 *  morning (a night shift is its start day's). What a row names when the person gave no day or shift. */
export function shiftNow(now: FactoryNow): { date: string; shift: ShiftName } {
  if (now.hhmm >= SHIFT_START.Night) return { date: now.today, shift: "Night" };
  return now.hhmm >= SHIFT_START.Day ? { date: now.today, shift: "Day" } : { date: dayBefore(now.today), shift: "Night" };
}

/** The lists a read row is checked against (ADR 0083: none of them is the retired Lists tab). Stages: the engine's;
 *  departments: Plant setup's (what attendance counts by); machines: the one machine list's active names (Factory settings › Machines);
 *  parts: the lines' components (Configuration), the parts maps' part names and the library's cut parts; MOs, BOMs
 *  and FGs: the orders open in the plans in force (FLOW-3); null when they are not known (a row's MO and FG are then
 *  not checked). */
export interface IntakeVocab {
  stages: string[];
  machines: string[];
  depts: string[];
  fgs: string[] | null;
  parts: string[];
  mos: string[] | null;
  boms: string[] | null;
}

const uniq = (xs: Iterable<string>) => [...new Set([...xs].map((x) => x.trim()).filter(Boolean))];

/** An order open in the plans in force (TR, LV or MB): its MO, its BOM (a box order's design, else its FG) and FG, and
 *  its line when the Plan Tracker's run gave it (the Log's Fix form groups the orders by it, #904). */
export interface OpenOrder { mo: string; bom: string; fg: string; line?: ProductLine }
/** The departments an attendance row may name: the ones the engine counts (#347; Plant setup's, ADR 0083). */
export const attendanceDeptNames = (inp: TrackInputs): string[] => uniq(attendanceDepts(inp.settings.depts).map((d) => String(d.dept)));

export function intakeVocab(inp: TrackInputs, from: { open?: readonly OpenOrder[] } = {}): IntakeVocab {
  const { settings } = inp, { open } = from;
  // a panel project's cutting programs, as papers write them (ADR 0150)
  const programs = (settings.programs ?? []).flatMap((p) => [p.name, `${p.no}`, `Program ${p.no}`, ...p.also.split(",").map((w) => w.trim()).filter(Boolean)]);
  const mapNames = partsMapLines(inp.pmap).slice(1).map((l) => String(l.name ?? "")); // row 0 = the map's header
  return {
    stages: [...RECORD_STAGES], // the engine's one list (#347)
    machines: uniq(settings.machines), // the one machine list, as papers write it (ADR 0114)
    depts: attendanceDeptNames(inp),
    fgs: open ? uniq(open.map((o) => o.fg)) : null,
    parts: uniq([...settings.txParts, ...settings.lvParts, ...mapNames, ...programs]),
    mos: open ? uniq(open.map((o) => o.mo)) : null,
    boms: open ? uniq(open.map((o) => o.bom)) : null,
  };
}

/** The orders still open in the plans in force, all three lines (FLOW-3): an MO the Plan Tracker shows open (its rows:
 *  `status`, and the BOM as it reads it), with the FG of its plan row. */
export function openOrdersOf(inp: TrackInputs, tracker: { tr: readonly TrackerRef[]; lv: readonly TrackerRef[] }): OpenOrder[] {
  const fgOf = new Map<string, string>();
  for (const tab of ["TX", "LV", "MB"] as const) {
    const P = PLAN[tab];
    for (const r of inp.plans[tab] ?? []) {
      const mo = normMo(r[P.mo]), fg = String(r[P.fg] ?? "").trim();
      if (mo && fg && !fgOf.has(mo)) fgOf.set(mo, fg);
    }
  }
  const of = (rows: readonly TrackerRef[], lineOf: (r: TrackerRef) => ProductLine): OpenOrder[] => rows.filter((r) => r.status === "open" && r.mo.trim())
    .map((r) => ({ mo: r.mo.trim(), bom: r.bom.trim(), fg: fgOf.get(normMo(r.mo)) ?? "", line: lineOf(r) }));
  return [...of(tracker.tr, () => "TR"), ...of(tracker.lv, (r) => (r.family === "MB" ? "MB" : "LV"))];
}
/** A Plan Tracker row as the open orders read it; a panels' / boxes' row names its plan (`family`: "MB" the boxes'). */
type TrackerRef = { mo: string; bom: string; status: string; family?: string };

/** A production row as read and as the review edits it (a Log row of the sheet). */
export interface LogDraft {
  date: string; // YYYY-MM-DD, the shift's start day
  shift: ShiftName | "";
  stage: string;
  machine: string;
  fg: string;
  part: string;
  qty: number | null;
  partsNo: string;
  mo: string;
  bom: string;
  note: string;
  sure: boolean;
  file: number; // which uploaded file it came from (-1: added by hand in the review)
  /** the day was moved back one: the read day's shift had not begun yet (shiftDay) */
  moved?: boolean;
  /** the date as written when it is not a day (2026-11-31, 08-12-2026): the row has no date until the person picks one */
  unreadDate?: string;
  /** the person ticked "record anyway" on this row (a flagged row: paperFlags) */
  anyway?: boolean;
  /** why the row takes its stage past the stage before it (welding ahead of cutting), when given: kept in its note on
   *  such a row only, never needed (ADR 0090) */
  ahead?: string;
}

/** An attendance row as read and as the review edits it (an Attendance row of the sheet). */
export interface AttDraft {
  date: string;
  shift: ShiftName | "";
  dept: string;
  present: number | null;
  absent: number | null;
  vacation: number | null;
  rental: number | null;
  overtime: number | null;
  leadman: number | null;
  note: string;
  sure: boolean;
  file: number;
  moved?: boolean;
  unreadDate?: string;
  /** the person ticked "record anyway" on this row (a flagged row: paperFlags) */
  anyway?: boolean;
  /** the person ticked "replace the typed figure" on it (a figure typed on Shifts stands for its shift) */
  replace?: boolean;
}

const ATT_NUMS = ["present", "absent", "vacation", "rental", "overtime", "leadman"] as const;

/** The factory's rules for reading its papers, one per line: what Claude reads a paper by through the API
 *  (get_recording_lists). `ctx`: the day and shift a paper that shows none is taken on. */
export function paperReadingRules(ctx: { dayISO: string; shift: ShiftName | ""; /** The person is there to be asked for a day or a shift the paper lacks. */ ask?: boolean }): string[] {
  return [
    `- Date = the day the shift STARTED, YYYY-MM-DD. A night paper's written date IS its start day. ${ctx.ask ? "A paper that shows no date is asked for, never chosen" : `When the paper shows no date use ${ctx.dayISO}`}.`,
    `- Shift = Day or Night as on the paper${ctx.ask ? "; when the paper does not say, it is asked for" : ctx.shift ? `; when the paper does not say, use ${ctx.shift}` : "; when the paper does not say, use Day (a typed machine sheet with no shift is a day sheet) and say so in note"}. Never leave it empty.`,
    "- A panel's project with a list of cutting programs (Setup, Cutting programs): one Cutting row per machine + program, part = the program's name, qty = how many times it ran (one sheet = one run), its MO or FG named. A whole-unit row of that project is kept and compared, never counted beside its programs.",
    "- One production row per machine + item + part. qty = the number written for that line (pieces; for TX whole components count as units). Never add lines up across machines.",
    "- Stage: choose from the stage list. Laser / punch / blanking = Cutting; press brake (B5-xx) = Bending ('Pressing' only for meter-box BODY / BOTT on the MB Press); TX welding = Welding; meter-box welding steps keep their own stage (Stud / Spot / Assembly / Full Welding, Grinding).",
    "- The MB Production Report (Excel, #743): each MB WELDING step row by its own stage (stud + 'Automatic Stud welding machine' = Stud Welding; wire mesh, assembly, hinges, lock + 'Robot welding machine BODY' = Assembly Welding; spot = Spot Welding; full welding + 'MAIN DOOR CORNER WELDING' = Full Welding); the summary sheet's MB WELDING total per part = Welding (the welding done; its grinding rows are inside it, never recorded again), the main door's (M. D.) too: its final output is its grinding, its Stud Welding rows are a step (from 21-12, ADR 0128; on a day before, its total = Grinding and its stud rows count); every row with a figure is recorded, none skipped.",
    "- Machine: write it exactly as in the machine list (e.g. 'B523' on paper = 'B5-23'; Bodor 6 kW = 'Bodor 1 (B4-09)', Bodor 3 kW = 'Bodor 2 (B4-10)'). A Cutting row ALWAYS has a machine: when the paper names none, take it from the kind of paper (a tube / angle / channel laser sheet with frame angles, channels or hooks and an operator + helper = 'Hegstar', the TX tube laser) and set sure = false. Other stages: empty when the paper names none.",
    "- MO: write it as in the MO list (PF01/MO/12345 or PF01/MO/12345-001; 'SF01/MO/...' for USS). BOM = the model code like 12007E17M15. FG = the FG code (FG-12007). Fill what the paper gives; leave the rest empty.",
    "- Part: as in the part list (TX components: Core, Top Cover, Tank, Cable Box, Mono Box, Arrester Bracket, Fins, Mono Frame, Drain Valve; meter box: BODY, M. D., IN. D. T, IN. D. B, BOTT, HNG COV, Glass, Aluminum; USS: ENCLOSURE, SKID BASE).",
    "- A parts form with ticked part numbers: put the numbers in partsNo ('1, 3-5') and the component in part.",
    "- Attendance: one row per department as in the department list. A number written only in a 'PRESENT (= 8H + OT)' box means all of those worked overtime (present = overtime = that number). A machine sheet that names its operator and helper with their hours and no department: one row for the machine's department (Hegstar and the Bodors = Laser Cutting TX), present = the people named, overtime = those with more than 8 hours, sure = false. Forklift crews are added by the system: do not read them.",
    "- sure = false when any figure or code was hard to read or chosen by you; say what in note.",
  ];
}

/** The most a production row may carry, and an attendance figure (the papers' largest so far: 2,700 pieces, 27 people). */
export const MAX_QTY = 99_999;
export const MAX_PEOPLE = 999;

/** A row's day and shift: a real calendar day, not after today, a shift that has begun (Day 07:00, Night 19:00). */
export function whenIssues(r: { date: string; shift: string; moved?: boolean; unreadDate?: string }, now: FactoryNow, block: string[], warn: string[]) {
  const { date, shift, moved } = r;
  if (r.unreadDate !== undefined) block.push(`date not readable: "${r.unreadDate}", pick the day`);
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) block.push("no date");
  else if (serialOf(date) === null) block.push("not a day on the calendar");
  else if (date > now.today) block.push("date in the future");
  else if ((shift === "Day" || shift === "Night") && !shiftStarted(date, shift, now)) block.push(`the ${shift} shift of ${date} has not started yet (${SHIFT_START[shift]})`);
  if (!SHIFT_NAMES.includes(shift as ShiftName)) block.push("no shift");
  if (moved) warn.push(`taken as ${date}: the next day's ${shift} shift had not begun, check the paper's date`);
}

/** What stops a production row being recorded (`block`) and what only needs a look (`warn`). */
export function logIssues(r: LogDraft, v: IntakeVocab, now: FactoryNow): { block: string[]; warn: string[] } {
  const block: string[] = [], warn: string[] = [];
  whenIssues(r, now, block, warn);
  if (!r.stage) block.push("no stage");
  else if (!v.stages.includes(r.stage)) block.push("stage not in the list");
  if (r.stage === "Cutting" && !r.machine) block.push("no machine");
  if (!r.part) block.push("no part");
  if (r.qty === null) block.push("no quantity");
  else if (!Number.isInteger(r.qty) || r.qty <= 0) block.push("quantity must be a whole number above 0");
  else if (r.qty > MAX_QTY) block.push(`quantity above ${formatFigure(MAX_QTY)}`);
  if (r.partsNo.length > PARTS_MAX) block.push(`parts # longer than ${PARTS_MAX} characters: use ranges or split the row`);
  else if (r.partsNo && partNos(r.partsNo) === null) block.push("parts # not readable (e.g. 1, 3-5)");
  if (r.machine && !v.machines.includes(r.machine)) warn.push("machine not in the list");
  if (v.mos && r.mo && !v.mos.includes(r.mo)) warn.push("MO not open in the plan");
  if (v.fgs && r.fg && !v.fgs.includes(r.fg)) warn.push("FG not on an open order");
  if (r.part && !v.parts.includes(r.part)) warn.push("part not in the list (counted as pieces only)");
  if (!r.mo && !r.fg && !r.bom) warn.push("no MO, FG or BOM: counted as pieces only");
  if (!r.sure) warn.push("hard to read: check it");
  return { block, warn };
}

export function attIssues(r: AttDraft, v: IntakeVocab, now: FactoryNow): { block: string[]; warn: string[] } {
  const block: string[] = [], warn: string[] = [];
  whenIssues(r, now, block, warn);
  if (!r.dept) block.push("no department");
  else if (!v.depts.includes(r.dept)) block.push("department not in the list");
  if (ATT_NUMS.every((k) => r[k] === null)) block.push("no figures");
  if (ATT_NUMS.some((k) => r[k] !== null && (!Number.isInteger(r[k]) || (r[k] as number) < 0 || (r[k] as number) > MAX_PEOPLE))) block.push(`figures must be whole numbers from 0 to ${MAX_PEOPLE}`);
  if (!r.sure) warn.push("hard to read: check it");
  return { block, warn };
}

// What Confirm takes from the browser is checked again cell by cell (audit AI-5): text is text, trimmed and capped,
// numbers are numbers, the shift one of the two, anything else empty: no other kind of value reaches the engine's cells.
const TEXT_MAX = 120, NOTE_MAX = 300, PARTS_MAX = 60;
/** The longest reason a row ahead of the stage before takes (#401). */
export const AHEAD_MAX = 200;
const textIn = (x: unknown, max = TEXT_MAX) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const numIn = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const objOf = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const commonOf = (o: Record<string, unknown>) => ({
  date: textIn(o.date, 10),
  shift: SHIFT_NAMES.find((s) => s === o.shift) ?? ("" as const),
  note: textIn(o.note, NOTE_MAX),
  sure: o.sure !== false,
  file: Number.isInteger(o.file) && (o.file as number) >= 0 ? (o.file as number) : -1,
  ...(o.moved === true ? { moved: true } : {}),
  ...(typeof o.unreadDate === "string" ? { unreadDate: textIn(o.unreadDate, 40) } : {}),
  ...(o.anyway === true ? { anyway: true } : {}),
});

/** A production row as the browser sent it, typed field by field. */
export function logDraftOf(x: unknown): LogDraft {
  const o = objOf(x);
  const ahead = textIn(o.ahead, AHEAD_MAX);
  // Keep one extra character so logIssues rejects an oversized list instead of accepting a truncated part number.
  return { ...commonOf(o), stage: textIn(o.stage), machine: textIn(o.machine), fg: textIn(o.fg), part: textIn(o.part), qty: numIn(o.qty), partsNo: textIn(o.partsNo, PARTS_MAX + 1), mo: textIn(o.mo), bom: textIn(o.bom), ...(ahead ? { ahead } : {}) };
}

/** An attendance row as the browser sent it, typed field by field. */
export function attDraftOf(x: unknown): AttDraft {
  const o = objOf(x);
  return { ...commonOf(o), dept: textIn(o.dept), present: numIn(o.present), absent: numIn(o.absent), vacation: numIn(o.vacation), rental: numIn(o.rental), overtime: numIn(o.overtime), leadman: numIn(o.leadman), ...(o.replace === true ? { replace: true } : {}) };
}

/** How a row's reason for going past the stage before it reads in its note (#401). */
const AHEAD_NOTE = "ahead of the stage before: ";
const tail = (note: string, from: string, sure: boolean, ahead = "") =>
  [note, ahead ? `${AHEAD_NOTE}${ahead}` : "", from ? `from ${from}` : "typed in the app", sure ? "" : "conf Low"].filter(Boolean).join(" · ");

/** The Log row (the sheet's columns A:K) a checked production row is recorded as; `ahead`: the reason it goes past the
 *  stage before, given only for a row that does (#401). */
export function logCells(r: LogDraft, from: string, ahead?: string): Cell[] {
  return [serialOf(r.date) ?? "", r.shift, r.stage, r.machine, r.fg, r.part, r.qty ?? "", tail(r.note, from, r.sure, ahead), r.partsNo, r.mo, r.bom];
}

/** The Attendance row (the sheet's columns A:J). */
export function attCells(r: AttDraft, from: string): Cell[] {
  return [serialOf(r.date) ?? "", r.shift, r.dept, ...ATT_NUMS.map((k) => r[k] ?? ""), tail(r.note, from, r.sure)];
}

/** The figures the Shifts form shows of a department's attendance row. */
export type AttSeen = { present: number | null; absent: number | null; overtime: number | null };
/** present null = clear the department's row of that day + shift. `was` = the figures the form started from (null: none
 *  recorded): the save is refused when the recorded figures moved since; absent = not checked. */
export interface TypedAtt extends AttSeen { date: string; shift: ShiftName; dept: string; was?: AttSeen | null }
/** A department's recorded figures of a day + shift, as the Shifts form starts from them. */
export type AttFigures = AttSeen & { from: string };
const figure = (c: Cell | undefined) => (typeof c === "number" ? c : null);
/** An attendance row's figures as the Shifts form shows them. */
export const attFiguresOf = (cells: readonly Cell[]): AttSeen => ({ present: figure(cells[3]), absent: figure(cells[4]), overtime: figure(cells[7]) });
/** A department shift's figures over its rows (each paper's own add up, ADR 0120): a figure no row gives stays null. */
export const sumFigures = (xs: readonly AttSeen[]): AttSeen => {
  const add = (k: keyof AttSeen) => (xs.every((x) => x[k] === null) ? null : xs.reduce((t, x) => t + (x[k] ?? 0), 0));
  return { present: add("present"), absent: add("absent"), overtime: add("overtime") };
};
/** Whether two sets of shown figures are the same (null: nothing recorded). */
export const sameFigures = (a: AttSeen | null, b: AttSeen | null) => (a === null || b === null ? a === b : a.present === b.present && a.absent === b.absent && a.overtime === b.overtime);
/** The note on an attendance row typed on Shifts (what tells it apart from a paper's row). */
export const TYPED_NOTE = "typed on Shifts";
/** Whether an attendance row is a figure typed on Shifts (a stand-in for the papers, ADR 0120), not a paper's own. */
export const isTypedAtt = (cells: readonly Cell[]) => String(cells[ATT.note] ?? "") === TYPED_NOTE;
/** A department's attendance typed on the Shifts tab (Beda 09-12 18:01: manual and Record papers both): its Attendance row,
 *  keeping the figures the form does not show (vacation, rental, leadman) from the row it replaces. */
export function typedAttCells(t: TypedAtt, was?: readonly Cell[]): Cell[] {
  const keep = (i: number) => (was && was[i] !== undefined ? was[i] : "");
  return [serialOf(t.date) ?? "", t.shift, t.dept, t.present ?? "", t.absent ?? "", keep(5), keep(6), t.overtime ?? "", keep(8), TYPED_NOTE];
}

/** What blocks a typed attendance row (the same rules as a read one, the present figure required). */
export function typedAttIssue(t: TypedAtt, depts: readonly string[], now: FactoryNow): string | null {
  if (serialOf(t.date) === null) return "no date";
  if (t.date > now.today) return "that day has not come yet";
  if (!SHIFT_NAMES.includes(t.shift)) return "no shift";
  if (!shiftStarted(t.date, t.shift, now)) return `the ${t.shift} shift of ${t.date} has not started yet (${SHIFT_START[t.shift]})`;
  if (!depts.includes(t.dept)) return `${t.dept}: not in the attendance list`;
  const nums = [t.present, t.absent, t.overtime];
  if (nums.some((n) => n !== null && (!Number.isInteger(n) || n < 0 || n > MAX_PEOPLE))) return `${t.dept}: figures must be whole numbers from 0 to ${MAX_PEOPLE}`;
  return null;
}

// the day column (`day`) by its whole day, the rest as text
const keyOf = (cells: readonly Cell[], idx: readonly number[], day: number) => idx.map((i) => { const c = cells[i]; return i === day && typeof c === "number" ? String(Math.floor(c)) : String(c ?? "").trim().toLowerCase(); }).join("|");
/** A production line's identity on its paper: day, shift, stage, machine, FG, part, parts #, MO and BOM (two lines of
 *  one paper differ in one of them, e.g. part # 1 = 8 and part # 2 = 8 of one Core); its quantity aside. */
const LOG_LINE = [LOG.date, LOG.shift, LOG.stage, LOG.machine, LOG.fg, LOG.part, LOG.partsNo, LOG.mo, LOG.bom] as const;
const LOG_QTY = LOG.qty;
const ATT_KEY = [ATT.date, ATT.shift, ATT.dept] as const;
/** An attendance row's identity: its day, shift and department (one row each is counted). */
export const attKeyOf = (cells: readonly Cell[]) => keyOf(cells, ATT_KEY, ATT.date);
// The same set written as a range, in another order or in Arabic digits is the same paper line.
const lineOf = (cells: readonly Cell[]) => {
  const parts = partNos(cells[LOG.partsNo] ?? "");
  if (!parts?.length) return keyOf(cells, LOG_LINE, LOG.date);
  const normalized = [...cells];
  normalized[LOG.partsNo] = parts.join(",");
  return keyOf(normalized, LOG_LINE, LOG.date);
};
const fullOf = (cells: readonly Cell[]) => `${lineOf(cells)}#${keyOf(cells, [LOG_QTY], LOG.date)}`;
const blankCell = (c: Cell | undefined) => c === "" || c === null || c === undefined;

/** Why a reviewed row is not simply recorded: the reasons, and which of the two ticks each asks for (ADR 0133): `again` =
 *  "record anyway" (it looks recorded already), `replaces` = "replace the typed figure" (it takes the place of a figure
 *  typed on Shifts). A tick passes its own question only. `same`: its very work is recorded with these figures, not
 *  another quantity or crew (#1419). Null: clean. */
export interface RowFlag { why: string[]; again: boolean; replaces: boolean; same?: true }
export interface PaperFlags { log: (RowFlag | null)[]; att: (RowFlag | null)[]; /** extra work (ADR 0090), set by the recording */ extra?: (RowFlag | null)[] }
/** The rows already recorded that a review is checked against (live rows only: a voided row counts for nothing). */
export interface HeldRows { log: readonly (readonly Cell[])[]; att: readonly (readonly Cell[])[]; /** the machine list, read off the attendance notes */ machines?: readonly MachineName[] }
export const PAPER_AGAIN = "this paper was recorded before";

// ---- attendance recorded once (ADR 0133) ----
/** A machine as the one machine list names it: its name and its asset code. */
export interface MachineName { name: string; code?: string | null }
/** Lines a crew's note names that the machine list does not hold (no paper records a machine by it). */
const OFF_LIST_MACHINES: readonly MachineName[] = [{ name: "Angle line" }];
const MACHINE_CODE = /^[a-z]\d-\d+$/;
const spaced = (s: string) => s.toLowerCase().replace(/[-_\s]+/g, " ").trim();
/** What the row itself says, without the part naming its source ("… · from B4-09.jpg"): a file's name is no machine.
 *  What a person writes after that part still counts. */
const SOURCE = /^(?:read by .*?)?from /i;
const ownNote = (cells: readonly Cell[]) => String(cells[ATT.note] ?? "").split(" · ").filter((p) => !SOURCE.test(p.trim())).join(" · ");
/** The listed machines an attendance row's own note names ("B4-09 crew one" and "Bodor 1" are one machine). */
export function noteMachines(cells: readonly Cell[], machines: readonly MachineName[]): Set<string> {
  const note = spaced(ownNote(cells)), out = new Set<string>();
  if (!note) return out;
  for (const m of [...machines, ...OFF_LIST_MACHINES]) {
    const inside = /\(([^)]*)\)/.exec(m.name)?.[1].trim().toLowerCase() ?? "", code = m.code?.trim().toLowerCase() || (MACHINE_CODE.test(inside) ? inside : "");
    // two machines written as one ("B5-29 / B5-23") are listed on their own too
    const name = m.name.replace(/\([^)]*\)/g, "").trim();
    if (name.includes("/")) continue;
    const words = [name, code].filter(Boolean).map((w) => spaced(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, " ?"));
    if (words.length && new RegExp(`(?<![a-z0-9])(?:${words.join("|")})(?![a-z0-9])`).test(note)) out.add(name);
  }
  return out;
}
const ATT_FIGURE_COLS = [ATT.present, ATT.absent, ATT.vacation, ATT.rental, ATT.overtime, ATT.leadman] as const;
const figuresOf = (cells: readonly Cell[]) => ATT_FIGURE_COLS.map((i) => Number(cells[i]) || 0).join("|");
/** One department shift with the same figures. */
export const samePeople = (a: readonly Cell[], b: readonly Cell[]): boolean => attKeyOf(a) === attKeyOf(b) && figuresOf(a) === figuresOf(b);
const presentWords = (cells: readonly Cell[]) => `${blankCell(cells[ATT.present]) ? "no" : cells[ATT.present]} present`;
/** Why an attendance row looks like another one of its department's shift, or null (the one rule: a paper recorded, a row
 *  typed, put back or fixed): one of them typed on Shifts (it stands for the whole shift, papers add up beside it); the
 *  same machine named in both notes; or the same figures (a blank = 0), unless the notes name different machines. */
export function attRepeat(row: readonly Cell[], other: readonly Cell[], machines: readonly MachineName[]): string | null {
  if (attKeyOf(row) !== attKeyOf(other)) return null;
  if (isTypedAtt(other)) return `typed on Shifts for this shift: ${presentWords(other)}`;
  if (isTypedAtt(row)) return `a paper is recorded for this shift: ${presentWords(other)}`;
  const mine = noteMachines(row, machines), its = noteMachines(other, machines), both = [...mine].filter((m) => its.has(m));
  if (both.length) return `possible repeat: ${both.join(", ")} already recorded for this shift, ${presentWords(other)}`;
  if (figuresOf(row) === figuresOf(other) && !(mine.size && its.size)) return `possible repeat: the same figures already recorded for this shift, ${presentWords(other)}`;
  return null;
}

/** The rows under review against what is recorded and against each other (audit LOG-1, LOG-3):
 *  - production: the same line with the same quantity already recorded ("already recorded"), the same line recorded
 *    with another quantity ("possible re-read": a paper read again with one figure read differently), the same line and
 *    quantity earlier in this review (a photo and a PDF of one paper);
 *  - attendance: each paper's figures add to the other papers' of the department's day + shift (ADR 0120), a row that
 *    looks like one recorded asks first (`attRepeat`, ADR 0133); a figure typed on Shifts for it stood in for the papers
 *    ("recording this replaces it"); the department's shift twice in this review asks too (two crews, or one read twice);
 *  - either: its paper (the file's hash) was recorded before and is still counted (`samePaper`).
 *  Two lines of one review that differ only in quantity are two lines of a paper, never a re-read. */
export function paperFlags(held: HeldRows, log: readonly (readonly Cell[])[], att: readonly (readonly Cell[])[], samePaper: { log: readonly boolean[]; att: readonly boolean[] } = { log: [], att: [] }): PaperFlags {
  const qtys = new Map<string, Cell[]>(), full = new Set<string>();
  // A re-read can split a grouped paper into individual lines (or combine them). Flag overlapping
  // numbers for the same quantity without treating distinct pieces or different shifts as repeats.
  const partsSeen = new Map<string, Set<number>>();
  const rememberParts = (cells: readonly Cell[]) => {
    const numbers = partNos(cells[LOG.partsNo] ?? "");
    if (!numbers?.length) return [];
    const key = keyOf(cells, [...LOG_LINE.filter((i) => i !== LOG.partsNo), LOG_QTY], LOG.date);
    const seen = partsSeen.get(key) ?? new Set<number>();
    const overlap = numbers.filter((n) => seen.has(n));
    numbers.forEach((n) => seen.add(n));
    partsSeen.set(key, seen);
    return overlap;
  };
  for (const r of held.log) {
    if (typeof r[LOG.date] !== "number" || blankCell(r[LOG_QTY])) continue;
    full.add(fullOf(r));
    rememberParts(r);
    const k = lineOf(r), list = qtys.get(k);
    if (list) list.push(r[LOG_QTY]); else qtys.set(k, [r[LOG_QTY]]);
  }
  const flag = (why: string[], same: boolean, replaces?: string): RowFlag | null => (why.length || replaces ? { why: replaces ? [replaces, ...why] : why, again: why.length > 0, replaces: !!replaces, ...(same && { same }) } : null);
  const inLog = new Set<string>();
  const logFlags = log.map((c, i) => {
    const why: string[] = [], f = fullOf(c), was = qtys.get(lineOf(c));
    if (full.has(f)) why.push("already recorded");
    else if (was) why.push(`possible re-read: ${was.join(" + ")} already recorded on this line`);
    if (inLog.has(f)) why.push("twice in this review");
    const overlap = rememberParts(c);
    if (!why.length && overlap.length) why.push(`check repeated parts # ${overlap.join(", ")} with the same quantity`);
    inLog.add(f);
    if (samePaper.log[i]) why.push(PAPER_AGAIN);
    return flag(why, full.has(f));
  });
  const attHeld = new Map<string, (readonly Cell[])[]>(), asked = new Set(att.map(attKeyOf));
  for (const r of held.att) {
    const k = typeof r[ATT.date] === "number" ? attKeyOf(r) : "";
    if (asked.has(k)) attHeld.set(k, [...(attHeld.get(k) ?? []), r]);
  }
  const inAtt = new Set<string>();
  const attFlags = att.map((c, i) => {
    const k = attKeyOf(c), same = attHeld.get(k) ?? [], typed = same.find(isTypedAtt);
    const why = [...new Set(same.filter((r) => !isTypedAtt(r)).flatMap((r) => attRepeat(c, r, held.machines ?? []) ?? []))];
    if (inAtt.has(k)) why.push("this department's shift is twice in this review");
    inAtt.add(k);
    if (samePaper.att[i]) why.push(PAPER_AGAIN);
    // the same people: typed with these figures, on this very paper, or of a machine both notes name. Two crews of a
    // department are often of one size, so equal figures alone say nothing
    const mine = noteMachines(c, held.machines ?? []), again = same.some((r) => figuresOf(r) === figuresOf(c) && (isTypedAtt(r) || samePaper.att[i] || [...noteMachines(r, held.machines ?? [])].some((m) => mine.has(m))));
    return flag(why, again, typed && `already typed on Shifts: ${presentWords(typed)}, recording this paper's replaces it`);
  });
  return { log: logFlags, att: attFlags };
}

/** The person's yes on a flagged row: record it anyway, replace the figure typed on Shifts. */
export interface RowTicks { anyway?: boolean; replace?: boolean }
/** Whether a row keeps Confirm from recording: a question of its flag has no tick of its own. */
export const flagStops = (f: RowFlag | null | undefined, t: RowTicks) => !!f && ((f.again && !t.anyway) || (f.replaces && !t.replace));
