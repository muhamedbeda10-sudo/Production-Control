// The recording log (H4, Beda 10-12 04:16 + 04:18): every production row that entered the app, with where it came from,
// who recorded it, the MO the engine placed it on, and its fixes and voids. Pure: the rows in, the view out
// (lib/server/tracking.ts reads the database; app/log shows it).
// the engine's inner file, not its entry: the Log screen loads this file in the browser (#291)
import type { Cell, LogCheck, OrderFigures, OrderParts, TrackOutput } from "./engine";
import { ATT_COLS as ATT_COL, LOG_COLS as LOG, PMAP_COLS, WEEKLY_COLS as WEEK, ZERO_COLS as ZERO } from "./engine/inputs/tables";
import { paperPieces, partNos } from "@/lib/domain/rules/partNumbers";
import { isoOf } from "@/lib/domain/dates";
import { fgLine, paperRowLine } from "./paperLine";
import { SHIFT_NAMES, type LogDraft } from "./intake";
import { mapRowSubject, norm } from "./partsMap";
import { EXTRA_TAB, extraLineOf, extraSubject } from "./extraWork";
import { linesOfShop, screenLineOf, shopOf, type ShopLine, type ProductLine } from "@/lib/domain/lines";

const text = (c: Cell | undefined) => (c === undefined || c === null ? "" : String(c).trim());
const dayOf = (c: Cell | undefined) => (typeof c === "number" ? isoOf(Math.floor(c)) : text(c));

/** What a Change history row is about: a production row's MO (else its department and day), an attendance row's day,
 *  shift and department (as typed attendance writes it), a Parts Map row's map and line. */
export function rowSubject(tab: string, cells: readonly Cell[]): string {
  if (tab === "att") return `Attendance ${dayOf(cells[ATT_COL.date])} ${text(cells[ATT_COL.shift])} ${text(cells[ATT_COL.dept])}`.trim();
  if (tab === "log") return text(cells[LOG.mo]) || `Production ${dayOf(cells[LOG.date])} ${text(cells[LOG.stage])}`.trim();
  if (tab === "weekly") return `Weekly plan ${text(cells[WEEK.week])} ${text(cells[WEEK.mo])}`.trim();
  if (tab === "pmap") return mapRowSubject(cells);
  if (tab === EXTRA_TAB) return extraSubject(cells);
  return tab;
}

/** The line a recorded row's Change history row is on (AuditLog.line): a production row's (lineOfLog, by its FG or
 *  machine), an attendance or "No production" row's shop (LV for the box shop), a Parts Map row's line, else none. */
export function auditLineOf(tab: string, cells: readonly Cell[]): ProductLine | null {
  if (tab === "log") return lineOfLog(cells, undefined);
  if (tab === "att") return lineOfDept(text(cells[ATT_COL.dept]));
  if (tab === "zero") return lineOfDept(text(cells[ZERO.dept]));
  if (tab === "pmap") return screenLineOf(cells[PMAP_COLS.line]);
  if (tab === EXTRA_TAB) return extraLineOf(cells);
  return null;
}

/** The lines a recorded row is on, for the Log's fix / void right (#635): a production row's line when it is known for
 *  sure (its MO's plan, else its FG: paperRowLine), an attendance row's shop's lines (the box shop: LV and MB); none
 *  when nothing says (such a row needs the right on some line only, as Record papers does). */
export function rowLines(tab: "log" | "att" | typeof EXTRA_TAB, cells: readonly Cell[], mos: ReadonlyMap<string, ProductLine>): ProductLine[] {
  if (tab === "att") return linesOfShop(lineOfDept(text(cells[ATT_COL.dept])));
  if (tab === EXTRA_TAB) { const l = extraLineOf(cells); return l ? [l] : []; }
  const line = paperRowLine({ mo: text(cells[LOG.mo]), fg: text(cells[LOG.fg]) }, mos);
  return line ? [line] : [];
}

/** A production row in words, as a flag on the Log names it: its quantity, part, stage, day and shift. */
export const logRowWords = (cells: readonly Cell[]): string =>
  `${text(cells[LOG.qty])} × ${text(cells[LOG.part]) || "units"} at ${text(cells[LOG.stage])}, ${dayOf(cells[LOG.date])} ${text(cells[LOG.shift])}`.trim();

/** The line a production row is on: the engine's own word for it (its LogCheck: TX / LV / MB), else its FG code. */
export function lineOfLog(cells: readonly Cell[], engineLine: Cell | undefined): ProductLine {
  const l = text(engineLine).toUpperCase();
  if (l === "TX") return "TR";
  if (l === "LV" || l === "MB") return l;
  // no line from the engine (a standard part with no FG): the FG, else the machine (GR / GF / punches / blanking are
  // the box shop's: LV, as the panels and the boxes share it)
  const fg = fgLine(text(cells[LOG.fg]));
  if (fg === "MB") return "MB";
  return fg === "LV" || /^(gf|gr|punch|blanking)\b/i.test(text(cells[LOG.machine])) ? "LV" : "TR";
}

/** One production row as the Log shows it. */
export interface LogEntry {
  id: number;
  day: string;
  shift: string;
  stage: string;
  machine: string;
  fg: string;
  part: string;
  /** The Parts # as the paper wrote it ("1, 3-5"; "" when the row is not a part row, #453). */
  partsNo: string;
  qty: number | null;
  mo: string;
  bom: string;
  note: string;
  line: ProductLine;
  /** Where the engine put it ("PF01/MO/49333 ×6"), and whether it took it (✓) or flagged it. */
  placed: string;
  placedOk: boolean;
  /** the MO the row names, else the one the engine placed it on ("" when neither) */
  placedMo: string;
  origin: "sheet" | "app";
  by: string | null;
  at: string | null;
  source: string;
  recording: number | null;
  changed: boolean;
  voided: { at: string; by: string | null; reason: string | null } | null;
  /** Extra work (ADR 0090): the kind of a row that is on no plan (Recut, Repair…); absent on a production row. */
  extra?: string;
}

/** The database row the Log is built from. */
export interface LogSourceRow {
  id: number;
  rowNo: number;
  cells: Cell[];
  origin: string;
  recordedBy: string | null;
  recordedAt: Date | null;
  fromFile: string | null;
  recordingId: number | null;
  changedAt: Date | null;
  voidedAt: Date | null;
  voidedBy: string | null;
  voidReason: string | null;
}

/** An MO number at the start of a text (SF01/MO/16503-001, PF01/MO/44762): the Log's placements, Change history subjects. */
export const MO_AT_START = /^[A-Z]{2}\d{2}\/MO\/\S+/;

/** The Log tab's rows (in rowNo order, as the engine reads them: the n-th is checks[n]) as Log entries. */
export function logEntries(rows: readonly LogSourceRow[], checks: readonly LogCheck[]): LogEntry[] {
  return [...rows].sort((a, b) => a.rowNo - b.rowNo).map((r, n) => {
    const c = r.cells, ck = checks?.[n];
    const qty = c[LOG.qty];
    return {
      id: r.id,
      day: dayOf(c[LOG.date]),
      shift: text(c[LOG.shift]),
      stage: text(c[LOG.stage]),
      machine: text(c[LOG.machine]),
      fg: text(c[LOG.fg]),
      part: text(c[LOG.part]),
      partsNo: text(c[LOG.partsNo]),
      qty: typeof qty === "number" ? qty : null,
      mo: text(c[LOG.mo]),
      bom: text(c[LOG.bom]),
      note: text(c[LOG.note]),
      line: lineOfLog(c, ck?.line),
      placed: r.voidedAt ? "" : ck?.placed ?? "",
      placedOk: !r.voidedAt && !!ck?.check.startsWith("✓"), // the engine's own isOk: '✓' or '✓ · …'
      placedMo: text(c[LOG.mo]) || (r.voidedAt ? "" : (ck?.placements[0]?.mos[0] ?? "")),
      origin: r.origin === "app" ? "app" : "sheet",
      by: r.recordedBy,
      at: r.recordedAt?.toISOString() ?? null,
      // a sheet-era row names its paper inside its note; an app row has the file it was read from
      source: r.origin === "app" ? r.fromFile ?? "" : "the planning sheet",
      recording: r.recordingId,
      changed: r.changedAt !== null,
      voided: r.voidedAt ? { at: r.voidedAt.toISOString(), by: r.voidedBy, reason: r.voidReason } : null,
    };
  });
}

/** A fix of a production row: the fields the Log lets change. */
export interface LogFix { day: string; shift: string; stage: string; machine: string; fg: string; part: string; qty: number | null; mo: string; bom: string }

/** A production row as a fix starts from it: its fields as they are (the Log's Fix form opens on the same). */
export function logFixOf(cells: readonly Cell[]): LogFix {
  const qty = cells[LOG.qty];
  return { day: dayOf(cells[LOG.date]), shift: text(cells[LOG.shift]), stage: text(cells[LOG.stage]), machine: text(cells[LOG.machine]), fg: text(cells[LOG.fg]), part: text(cells[LOG.part]), qty: typeof qty === "number" ? qty : null, mo: text(cells[LOG.mo]), bom: text(cells[LOG.bom]) };
}

/** A fix as the Record papers checks take a row (logIssues): the parts # and note it keeps from the row's cells. */
export function fixDraft(cells: readonly Cell[], fix: LogFix): LogDraft {
  return { date: fix.day, shift: SHIFT_NAMES.find((s) => s === fix.shift) ?? "", stage: fix.stage, machine: fix.machine, fg: fix.fg, part: fix.part, qty: fix.qty, partsNo: text(cells[LOG.partsNo]), mo: fix.mo, bom: fix.bom, note: text(cells[LOG.note]), sure: true, file: -1 };
}

/** The row's cells with a fix applied (the note, parts number and any later cell kept). */
export function fixedLogCells(cells: readonly Cell[], fix: LogFix, serial: number): Cell[] {
  const out = [...cells];
  while (out.length < 11) out.push("");
  out[LOG.date] = serial;
  out[LOG.shift] = fix.shift;
  out[LOG.stage] = fix.stage;
  out[LOG.machine] = fix.machine;
  out[LOG.fg] = fix.fg;
  out[LOG.part] = fix.part;
  out[LOG.qty] = fix.qty ?? "";
  out[LOG.mo] = fix.mo;
  out[LOG.bom] = fix.bom;
  return out;
}

/** The fields a fix changed, by name (Change history's "changed"). */
export function fixedFields(before: readonly Cell[], after: readonly Cell[]): string[] {
  return (Object.keys(LOG) as (keyof typeof LOG)[]).filter((k) => text(before[LOG[k]]) !== text(after[LOG[k]]));
}

/** An MO whose figures a fix or a void would move, from -> to. */
export interface MovedMo { mo: string; line: string; was: { done: number; status: string }; now: { done: number; status: string } }

/** An MO's own figures, the line's projection left out (ADR 0062): a paper on one order moves every later order's
 *  projected finish, which is not a figure of theirs that moved. */
const madeOf = ({ projectedFinish: _p, atRisk: _r, dueDay: _d, ...own }: OrderFigures) => own;

/** Every MO whose figures differ between two runs (its complete units, status or stage figures). `status` = the plan's
 *  delivery status column, as the engine's orders have always shown here. */
export function movedMos(before: TrackOutput, after: TrackOutput): MovedMo[] {
  const fig = (o: OrderFigures) => ({ done: Number(o.done) || 0, status: text(o.planStatus) });
  const none = { done: 0, status: "" }, row = (o: OrderFigures, was: MovedMo["was"], now: MovedMo["now"]): MovedMo => ({ mo: text(o.mo) || text(o.key), line: text(o.lineLabel), was, now });
  const was = new Map(before.result.orders.map((o) => [text(o.key), o]));
  const moved = after.result.orders.flatMap((o) => {
    const k = text(o.key), old = was.get(k); was.delete(k);
    return old && JSON.stringify(madeOf(old)) === JSON.stringify(madeOf(o)) ? [] : [row(o, old ? fig(old) : none, fig(o))];
  });
  // what is left had an order before and none after: cancelled by the change (quantity 0, ADR 0081), it moves to nothing
  return [...moved, ...[...was.values()].map((o) => row(o, fig(o), none))];
}

/** A part's pieces on a stage a change moves: before -> after against what the order needs (brief 03). */
export interface MovedPart { no: number | null; name: string; was: number; now: number; needed: number; left: number; excess: number; next: number | null }
/** A component stage a change moves: whole sets before -> after of the plan, what is left, and the parts that moved
 *  (pieces, excess, and the pieces still short for the next set). */
export interface MovedStage { mo: string; line: string; component: string; stage: string; plan: number; was: number; now: number; left: number; parts: MovedPart[] }

/** Every MO stage whose sets or pieces differ between two runs of the engine (the card's preview and its recheck): the
 *  engine's own Parts window figures (`orderPartsOf`), compared, no figure of its own. */
export function movedStages(before: readonly OrderParts[], after: readonly OrderParts[]): MovedStage[] {
  const at = (o: OrderParts, c: string, s: string) => `${o.key}|${c}|${s}`;
  const was = new Map<string, OrderParts["components"][number]["stages"][number]>();
  for (const o of before) for (const c of o.components) for (const s of c.stages) was.set(at(o, c.component, s.stage), s);
  return after.flatMap((o) => o.components.flatMap((c) => c.stages.flatMap((s): MovedStage[] => {
    const old = was.get(at(o, c.component, s.stage));
    const oldPcs = new Map((old?.parts ?? []).map((p) => [`${p.no}|${p.name}`, p.done]));
    const parts = s.parts.flatMap((p): MovedPart[] => {
      const w = oldPcs.get(`${p.no}|${p.name}`) ?? 0;
      return w === p.done ? [] : [{ no: p.no, name: p.name, was: w, now: p.done, needed: p.needed, left: p.left, excess: Math.max(p.done - p.needed, 0), next: p.next }];
    });
    return (old?.done ?? 0) === s.done && !parts.length ? []
      : [{ mo: o.mo || o.key, line: o.line, component: c.component, stage: s.stage, plan: s.plan, was: old?.done ?? 0, now: s.done, left: s.left, parts }];
  })));
}

// ---- a TrackRow's line in Change history (lib/domain/audit.ts): papers, attendance, plan rows, fixes and voids ----

type Stored = unknown;
/** The cells a Change history row kept: the cells themselves (typed attendance, plan rows) or { cells, … } (H4). */
const cellsIn = (v: Stored): Cell[] | null => (Array.isArray(v) ? (v as Cell[]) : v && typeof v === "object" && Array.isArray((v as { cells?: unknown }).cells) ? (v as { cells: Cell[] }).cells : null);
/** The file a row came in by (a paper, a plan file), as Change history keeps it. */
const fileIn = (v: Stored) => (v && typeof v === "object" && !Array.isArray(v) && typeof (v as { file?: unknown }).file === "string" ? (v as { file: string }).file : "");
/** The reason an older row kept inside its `after` (a row logged since #289 keeps it in AuditLog.reason). */
export const trackRowReason = (v: Stored) => (v && typeof v === "object" && !Array.isArray(v) && typeof (v as { reason?: unknown }).reason === "string" ? (v as { reason: string }).reason : "");

/** A production row in words: "6 × BODY at Cutting (Punch 3), 08-12 Day". */
function production(c: readonly Cell[]): string {
  const qty = c[LOG.qty], part = text(c[LOG.part]) || "units";
  const where = [text(c[LOG.stage]), text(c[LOG.machine]) ? `(${text(c[LOG.machine])})` : ""].filter(Boolean).join(" ");
  return `${typeof qty === "number" ? qty : "?"} × ${part}${where ? ` at ${where}` : ""}, ${dayOf(c[LOG.date])} ${text(c[LOG.shift])}`.trim();
}

/** What a TrackRow's Change history row did, in one sentence. */
export function trackRowSentence(r: { action: string; subject: string | null; changed: readonly string[]; before: Stored; after: Stored }): string {
  const subject = r.subject ?? "";
  const now = cellsIn(r.after), was = cellsIn(r.before), row = now ?? was ?? [];
  const from = fileIn(r.after) ? ` — from ${fileIn(r.after)}` : "";
  if (subject.startsWith("Attendance ")) {
    const fig = (c: readonly Cell[] | null) => (c ? `present ${text(c[ATT_COL.present]) || "—"}, absent ${text(c[ATT_COL.absent]) || "—"}` : "");
    if (r.action === "delete") return `Removed the attendance of ${subject.slice(11)} (${fig(was)})`;
    return was && now ? `Changed the attendance of ${subject.slice(11)}: ${fig(was)} → ${fig(now)}` : `Recorded the attendance of ${subject.slice(11)}: ${fig(now)}${from}`;
  }
  if (subject.startsWith("Plan ")) return `${r.action === "insert" ? "Added" : r.action === "delete" ? "Removed" : "Changed"} the plan order ${subject.slice(5)}${from}`;
  // the reason is the line's own (AuditLine.reason), not the sentence's
  if (r.changed.includes("voided")) return `Voided the record of ${production(row)}`;
  if (r.changed.includes("restored")) return `Put back the record of ${production(row)}`;
  if (r.action === "insert") return `Recorded ${production(row)}${from}`;
  if (r.action === "delete") return `Removed the record of ${production(row)}`;
  return `Fixed the record of ${production(was ?? row)}`;
}

const FIX_LABEL: Partial<Record<keyof typeof LOG, string>> = { date: "Day", mo: "MO", bom: "BoM", fg: "FG", partsNo: "Parts no." };

/** A fix's changed fields, each before and after. */
export function trackRowChanges(r: { subject: string | null; changed: readonly string[]; before: Stored; after: Stored }): { label: string; from: string; to: string }[] {
  const was = cellsIn(r.before), now = cellsIn(r.after);
  if (!was || !now) return [];
  const subject = r.subject ?? "";
  if (subject.startsWith("Attendance ")) return [];
  if (subject.startsWith("Plan ")) {
    // a plan order's changed fields (lib/tracking/planUpload.ts FIELDS: Quantity, Remarks) are its changed cells, in column order
    const cols = now.flatMap((c, i) => (text(c) !== text(was[i]) ? [i] : []));
    return cols.length === r.changed.length ? cols.map((c, i) => ({ label: r.changed[i], from: text(was[c]) || "—", to: text(now[c]) || "—" })) : [];
  }
  return r.changed.filter((k): k is keyof typeof LOG => k in LOG).map((k) => {
    const v = (c: readonly Cell[]) => (k === "date" ? dayOf(c[LOG.date]) : text(c[LOG[k]])) || "—";
    return { label: FIX_LABEL[k] ?? k[0].toUpperCase() + k.slice(1), from: v(was), to: v(now) };
  });
}

// ---- attendance rows, as the Log's day summary shows them beside the production ----


export interface AttEntry {
  id: number;
  day: string;
  shift: string;
  dept: string;
  present: number | null;
  absent: number | null;
  overtime: number | null;
  note: string;
  origin: "sheet" | "app";
  by: string | null;
  at: string | null;
  source: string;
  recording: number | null;
  voided: { at: string; by: string | null; reason: string | null } | null;
}

/** Who recorded a row, when, from what, and its void: the same on every tab the Log lists. */
function recordedOf(r: LogSourceRow) {
  return {
    origin: r.origin === "app" ? "app" as const : "sheet" as const, by: r.recordedBy, at: r.recordedAt?.toISOString() ?? null,
    source: r.origin === "app" ? r.fromFile ?? "" : "the planning sheet", recording: r.recordingId,
    voided: r.voidedAt ? { at: r.voidedAt.toISOString(), by: r.voidedBy, reason: r.voidReason } : null,
  };
}

export function attEntries(rows: readonly LogSourceRow[]): AttEntry[] {
  const n = (c: Cell | undefined) => (typeof c === "number" ? c : null);
  return rows.map((r) => {
    const c = r.cells;
    return {
      id: r.id, day: dayOf(c[ATT_COL.date]), shift: text(c[ATT_COL.shift]), dept: text(c[ATT_COL.dept]),
      present: n(c[ATT_COL.present]), absent: n(c[ATT_COL.absent]), overtime: n(c[ATT_COL.overtime]), note: text(c[ATT_COL.note]),
      ...recordedOf(r),
    };
  });
}

/** A department shift ticked "No production" on Shifts (its Zero Papers row, lib/tracking/zeroPapers.ts), as the Log
 *  lists it beside the attendance. `line` blank: every line of the department. Ticked and unticked on Shifts only. */
export interface ZeroEntry extends ReturnType<typeof recordedOf> {
  id: number;
  day: string;
  shift: string;
  dept: string;
  line: string;
  note: string;
}

/** The note a Zero Papers row carries: the sheet's fifth column, after ZERO_COLS (zeroCells writes it). */
const ZERO_NOTE_COL = 4;

export function zeroEntries(rows: readonly LogSourceRow[]): ZeroEntry[] {
  return rows.map((r) => {
    const c = r.cells;
    return { id: r.id, day: dayOf(c[ZERO.date]), shift: text(c[ZERO.shift]), dept: text(c[ZERO.dept]), line: text(c[ZERO.line]), note: text(c[ZERO_NOTE_COL]), ...recordedOf(r) };
  });
}

/** The attendance department a production row's work belongs to (the Attendance tab's names), by its stage, line and
 *  machine; "" when none fits (the row still shows, under its stage). */
export function attDeptOf(e: Pick<LogEntry, "stage" | "machine" | "line" | "part">): string {
  const s = e.stage.toLowerCase(), m = e.machine.toLowerCase();
  if (e.line === "TR") {
    if (s.includes("cut")) return "Laser Cutting TX";
    if (s.includes("bend")) return "Bending TX";
    if (s.includes("shot")) return "Shot Blasting";
    if (s.includes("paint")) return "Transformer Painting";
    if (s.includes("weld")) return e.part.toLowerCase().includes("fin") ? "Fin Folding" : "Welding TX";
    return "";
  }
  if (s.includes("cut")) return m.includes("punch") || m.includes("blank") ? "Punching LV/MB" : "Laser Cutting LV/MB";
  if (s.includes("bend")) return m.includes("robot") ? "Robot Press Machine" : "Bending LV/MB";
  if (s.includes("paint")) return "USS/MB Painting";
  if (s.includes("shot")) return "Shot Blasting";
  if (s.includes("weld") || s.includes("grind") || s.includes("assembl")) return "Welding USS/LV";
  return "";
}

/** The attendance line a department works for: the transformers', or the panels' and boxes' shared one (LV). */
export const lineOfDept = (d: string): ShopLine => (/(LV|MB|USS)/.test(d) || d === "Robot Press Machine" ? "LV" : "TR");

/** One department of the day summary: its attendance, and its machines with what each made. */
export interface SummaryDept {
  line: ShopLine;
  dept: string;
  att: AttEntry[];
  /** the shifts it was ticked "No production" on Shifts (#338) */
  idle: string[];
  machines: { machine: string; rows: LogEntry[]; qty: number }[];
}

export function recordedPieces(e: Pick<LogEntry, "qty" | "partsNo">): number | null {
  const parts = partNos(e.partsNo);
  return e.qty === null || parts === null ? null : paperPieces(e.qty, parts);
}

/** The day summary (Beda 10-12 04:50-04:52): everything recorded on a day (one shift or both), by line and department:
 *  who was there (the attendance rows), the shifts ticked "No production" and what each machine made (the production rows); voided rows left out. */
export function daySummary(entries: readonly LogEntry[], att: readonly AttEntry[], shift = "", zero: readonly ZeroEntry[] = []): SummaryDept[] {
  const on = (x: { shift: string; voided: unknown }) => !x.voided && (!shift || x.shift.toLowerCase() === shift.toLowerCase());
  const depts = new Map<string, SummaryDept>();
  const get = (line: ShopLine, dept: string) => {
    const k = `${line}|${dept}`;
    let d = depts.get(k);
    if (!d) depts.set(k, (d = { line, dept, att: [], idle: [], machines: [] }));
    return d;
  };
  for (const a of att.filter(on)) get(lineOfDept(a.dept), a.dept).att.push(a);
  for (const z of zero.filter(on)) { const d = get(lineOfDept(z.dept), z.dept); if (!d.idle.includes(z.shift)) d.idle.push(z.shift); }
  for (const e of entries.filter(on)) {
    // a department is one card on the line its attendance belongs to (Shot Blasting serves both lines)
    const dept = attDeptOf(e), d = dept ? get(lineOfDept(dept), dept) : get(shopOf(e.line), e.stage || "Other");
    const name = e.machine || "—";
    let m = d.machines.find((x) => x.machine === name);
    if (!m) d.machines.push((m = { machine: name, rows: [], qty: 0 }));
    m.rows.push(e);
    m.qty += recordedPieces(e) ?? 0;
  }
  const order = (d: SummaryDept) => (d.machines.length ? 0 : 1);
  return [...depts.values()].sort((a, b) => a.line.localeCompare(b.line) * -1 || order(a) - order(b) || a.dept.localeCompare(b.dept));
}

/** A paper row Data quality names beside the engine's own checks (#716): the same row recorded twice (all its fields,
 *  quantity and Parts # alike), or a Parts # that cannot be read on a row the engine still counted (a row it could not
 *  count is Data quality's "not counted" already). `row` = its index in the Log grid. */
export interface PaperFlag { reason: "Possible duplicate" | "Unreadable Parts #"; line: ProductLine; row: number; day: string; mo: string; bom: string; pieces: number | null; detail: string }

export function paperFlags(log: readonly (readonly Cell[])[], checks: readonly LogCheck[]): PaperFlag[] {
  const seen = new Map<string, number>(), flags: PaperFlag[] = [];
  log.forEach((row, i) => {
    const ck = checks[i], qty = row[LOG.qty];
    if (!ck || typeof qty !== "number" || qty <= 0) return;
    const numbers = partNos(text(row[LOG.partsNo]));
    const add = (reason: PaperFlag["reason"], why: string) => flags.push({
      reason, line: lineOfLog(row, ck.line), row: i, day: dayOf(row[LOG.date]), mo: text(row[LOG.mo]), bom: text(row[LOG.bom]),
      pieces: numbers ? paperPieces(qty, numbers) : null,
      detail: [row[LOG.stage], row[LOG.machine], row[LOG.part], row[LOG.partsNo] && "#" + row[LOG.partsNo], why].filter(Boolean).join(" · "),
    });
    if (!numbers) { if (ck.check.startsWith("✓")) add("Unreadable Parts #", "Parts # cannot be read"); return; }
    const key = JSON.stringify([row[LOG.date], ...[LOG.shift, LOG.stage, LOG.machine, LOG.fg, LOG.part, LOG.mo, LOG.bom].map((k) => norm(row[k])), qty, numbers]);
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    else add("Possible duplicate", `same as Log row ${first + 2}`);
  });
  return flags;
}
