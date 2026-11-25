// The daily production report — the plant's own Excel workbook ("Daily
// Production Report — 23 Nov 2026"), uploaded on the Plan Tracker and read
// into what the app records: the transformers' pieces per MO, component and
// department, the LV panels' and meter boxes' pieces per MO, part and stage,
// and each department's attendance for the day. Read here without the AI —
// the layout is the plant's and is matched by its headings, so a column moved
// or a sheet renamed still reads — and shown in a popup to check before
// anything is saved (components/DailySheetImport.tsx). The AI reads the same
// workbook when the layout is not one of these, or when the person asks it
// to look (app/api/daily-sheet). Pure: no database (lib/domain/dailySheet.test.ts).

import { ITEMS, DEPTS, DELIVERED_STAGE, deptLabel, stageItemError, type Item } from "./constants";
import { LV_ITEM, LV_PRESS, LV_STAGE_LABEL, type LvMakeStep } from "./lv";
import { LV_PARTS, MB_PART_ITEM, MB_PART_LABEL, isPressItem, type MbPart } from "./meterBox";
import { isRosterDept, type RosterDept } from "./shifts";
import { WORKER_DEPT_LABEL } from "./workerSections";
import { resolvePhotoTarget, type PhotoOrder } from "./photoOutput";
import type { DayScope } from "./importGuard";

/** A cell as the workbook gives it, merged cells filled across their range. */
export type SheetCell = string | number | boolean | null;
export interface SheetGrid {
  name: string;
  cells: SheetCell[][];
}

/** The largest workbook taken (bytes) — a day's report is a few dozen KB. */
export const DAILY_SHEET_MAX_BYTES = 4_000_000;
/** At most this many rows of each kind in one save. */
export const DAILY_SHEET_MAX_ROWS = 600;

/** The transformer stages a daily report records: the four departments and Delivered. */
export const DAILY_TR_DEPTS = [...DEPTS, DELIVERED_STAGE] as const;
export type DailyTrDept = (typeof DAILY_TR_DEPTS)[number];
export const isDailyTrDept = (x: string): x is DailyTrDept => (DAILY_TR_DEPTS as readonly string[]).includes(x);
export const dailyTrDeptLabel = (d: string) => (d === DELIVERED_STAGE ? "Delivered" : deptLabel(d));

/** The LV steps a daily report records: the three stages and the press. */
export const DAILY_LV_STEPS = ["Punching", LV_PRESS, "Bending", "Painting"] as const satisfies readonly LvMakeStep[];
export type DailyLvStep = (typeof DAILY_LV_STEPS)[number];
export const isDailyLvStep = (x: string): x is DailyLvStep => (DAILY_LV_STEPS as readonly string[]).includes(x);

/** One transformer line of the report: pieces made of one component at one stage on one MO. */
export interface DailyTrRow {
  key: string;
  /** Where it was read: the sheet and its row (1-based), for the person to find it. */
  sheet: string;
  rowNum: number;
  /** The MO as the report writes it — matched against the open orders. */
  mo: string;
  bom: string;
  item: Item;
  dept: DailyTrDept;
  qty: number;
}

/** One LV line of the report: pieces made of one part (or the whole panel) at one step on one MO. */
export interface DailyLvRow {
  key: string;
  sheet: string;
  rowNum: number;
  mo: string;
  bom: string;
  /** The part as the report names it ("SM Inner Top door assy", "SKID Base"). */
  part: string;
  /** The ledger item it records on: PNL (the whole panel or box), a part's
   *  code, or "" while it is not known (the person picks it). */
  item: string;
  step: DailyLvStep;
  qty: number;
}

/** One department's attendance on the day, as the report gives it. */
export interface DailyAttendance {
  key: string;
  sheet: string;
  rowNum: number;
  line: "TR" | "LV";
  /** The department as written ("Fabrication", "LV Punching"). */
  label: string;
  /** The roster department it is, or "" when the app keeps no attendance for it (LV welding). */
  dept: RosterDept | "";
  roster: number | null;
  present: number;
  absent: number | null;
  /** The overtime figure as written — people on overtime, or hours (the person says which). */
  overtime: number;
}

export interface DailyRead {
  /** The report's own day, YYYY-MM-DD, when its title or file name gives one. */
  sheetDate: string | null;
  tr: DailyTrRow[];
  lv: DailyLvRow[];
  attendance: DailyAttendance[];
  /** What was not read, and why — a column the app has no stage for, a sheet of another layout. */
  notes: string[];
  /** Sheets whose layout is none of the three — the AI can read them. */
  unread: string[];
}

// ------------------------------------------------------------ cells

export const cellStr = (v: SheetCell | undefined): string => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());
/** A positive whole number of pieces in a cell, or 0 ("-", blank, text, 0). */
export function cellQty(v: SheetCell | undefined): number {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
  const s = cellStr(v);
  if (!/^\d+(\.\d+)?$/.test(s)) return 0;
  const n = Math.round(Number(s));
  return n > 0 ? n : 0;
}
/** A whole number ≥ 0 in a cell, or null when it holds none. */
function cellCount(v: SheetCell | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
  const s = cellStr(v);
  return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s)) : null;
}
const low = (v: SheetCell | undefined) => cellStr(v).toLowerCase();
export function colLetter(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// ------------------------------------------------------------ the date

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso = (y: number, m: number, d: number): string | null => {
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const s = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s ? s : null;
};
/** A day written in a title or a file name: "23 Nov 2026", "23-11-2026", "2026-11-23", "23/11/2026". */
export function dayInText(text: string): string | null {
  const t = text.toLowerCase();
  let m = /(\d{1,2})[\s\-./]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-./,]*(\d{4})/.exec(t);
  if (m) return iso(Number(m[3]), MONTHS[m[2]], Number(m[1]));
  m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /(\d{1,2})[-/._](\d{1,2})[-/._](\d{4})/.exec(t);
  if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

// ------------------------------------------------------------ words

/** A transformer stage heading: FAB, WELD, SHB, PAINT, DLV … */
export function trStageWord(v: SheetCell | undefined): DailyTrDept | null {
  const s = low(v).replace(/[^a-z]/g, "");
  if (!s) return null;
  if (["fab", "fabrication", "cut", "cutting"].includes(s)) return "Cut";
  if (["weld", "welding", "wld"].includes(s)) return "Welding";
  if (["shb", "sb", "shotblast", "blast", "sandblast"].includes(s)) return "ShotBlast";
  if (["paint", "painting", "pnt"].includes(s)) return "Painting";
  if (["dlv", "dlvd", "delivered", "delivery", "del"].includes(s)) return DELIVERED_STAGE;
  return null;
}

const ITEM_NAMES: [RegExp, Item][] = [
  [/core\s*frame/, "CF"], [/top\s*cover/, "TC"], [/\btank\b/, "TN"], [/cable\s*box/, "CB"], [/arrester/, "AR"], [/mono\s*box|monobox/, "MB"],
];
/** A component heading: "CF Core Frame", "TN Tank", "Mono Box" … */
export function trItemWord(v: SheetCell | undefined): Item | null {
  const s = cellStr(v);
  const first = s.split(/[\s\-–:]+/)[0]?.toUpperCase() ?? "";
  if ((ITEMS as readonly string[]).includes(first)) return first as Item;
  const l = s.toLowerCase();
  return ITEM_NAMES.find(([re]) => re.test(l))?.[1] ?? null;
}

/** An LV stage heading: Punching, Laser … Cutting (the punches' bay), Pressing, Bending, Painting; Welding is none. */
export function lvStepWord(v: SheetCell | undefined): DailyLvStep | "Welding" | null {
  const s = low(v);
  if (!s) return null;
  if (/press/.test(s)) return LV_PRESS;
  if (/punch|laser|cutting|blank/.test(s)) return "Punching";
  if (/bend/.test(s)) return "Bending";
  if (/paint/.test(s)) return "Painting";
  if (/weld/.test(s)) return "Welding";
  return null;
}

/** The part of a meter box or a USS panel a report's line names, or null. */
export function lvPartOfName(name: string): MbPart | null {
  const s = name.toLowerCase();
  if (/inner\s*top\s*door/.test(s)) return "ITD";
  if (/inner\s*bottom\s*door/.test(s)) return "IBD";
  if (/main\s*door/.test(s)) return "DOOR";
  if (/bottom\s*cover/.test(s)) return "BTM";
  if (/hinge/.test(s)) return "HNG";
  if (/glass/.test(s)) return "GLS";
  if (/insulation/.test(s)) return "INS";
  if (/skid/.test(s)) return "SKID";
  if (/\bcase\b/.test(s)) return "CASE";
  if (/\bbox\s*assy/.test(s) && !/door|cover/.test(s)) return "BOX";
  return null;
}

/** The roster department an attendance line names, on its line. */
export function attendanceDept(label: string, line: "TR" | "LV"): RosterDept | "" {
  const s = label.toLowerCase().replace(/\blv\b/g, "").replace(/[^a-z]/g, "");
  if (line === "LV") {
    if (/punch|laser|cut/.test(s)) return "Punching";
    if (/bend/.test(s)) return "Bending";
    if (/paint/.test(s)) return "PaintingLV";
    return "";
  }
  if (/fab|cut|laser/.test(s)) return "Cut";
  if (/weld/.test(s)) return "Welding";
  if (/shot|blast|shb/.test(s)) return "ShotBlast";
  if (/paint/.test(s)) return "Painting";
  return "";
}
export const attendanceDeptLabel = (d: string): string => (isRosterDept(d) ? WORKER_DEPT_LABEL[d] : d || "—");

// ------------------------------------------------------------ the layouts

const isTotal = (row: readonly SheetCell[]) => row.slice(0, 3).some((c) => /^(grand\s*)?total$/i.test(cellStr(c)));
const findCol = (row: readonly SheetCell[], re: RegExp) => row.findIndex((c) => re.test(cellStr(c)));
const MO_HEAD = /^(mo|m\.o\.?|mo\s*no\.?|mo\s*number|manufacturing\s*order)$/i;
const SO_HEAD = /^(so|soi|so\s*no\.?|sales\s*order)$/i;
const BOM_HEAD = /^(bom|fg|fg\s*no\.?|product|item\s*code\s*fg)$/i;

/** The row (index) whose cells head the sheet's table: the one naming the MO column. */
function headRowOf(cells: readonly SheetCell[][], extra?: RegExp): number {
  for (let r = 0; r < Math.min(cells.length, 15); r++) {
    const row = cells[r] ?? [];
    if (findCol(row, MO_HEAD) >= 0 && (!extra || findCol(row, extra) >= 0)) return r;
  }
  return -1;
}

/** The transformers' sheet: SOI · MO · FG · Required, then a band per
 *  component (CF Core Frame …) over its stages (FAB WELD SHB PAINT DLV). */
function readTr(g: SheetGrid, notes: string[]): DailyTrRow[] | null {
  const h = headRowOf(g.cells);
  if (h < 0) return null;
  const head = g.cells[h] ?? [];
  const sub = g.cells[h + 1] ?? [];
  const moCol = findCol(head, MO_HEAD);
  const bomCol = findCol(head, BOM_HEAD);
  const width = Math.max(head.length, sub.length);
  // each column with a component above and a stage below
  const cols: { c: number; item: Item; dept: DailyTrDept }[] = [];
  const other: number[] = [];
  for (let c = 0; c < width; c++) {
    if (c === moCol || c === bomCol) continue;
    const item = trItemWord(head[c]);
    const dept = trStageWord(sub[c]);
    if (item && dept) cols.push({ c, item, dept });
    else if (cellStr(head[c]) && !SO_HEAD.test(cellStr(head[c])) && !/^(required|req\.?|qty|quantity|order\s*qty|remarks?)$/i.test(cellStr(head[c]))) other.push(c);
  }
  if (cols.length < 3) return null;
  const rows: DailyTrRow[] = [];
  const skipped = new Map<number, number>();
  for (let r = h + 2; r < g.cells.length; r++) {
    const row = g.cells[r] ?? [];
    if (isTotal(row)) continue;
    const mo = cellStr(row[moCol]);
    const bom = bomCol >= 0 ? cellStr(row[bomCol]) : "";
    if (!mo && !bom) continue;
    for (const { c, item, dept } of cols) {
      const qty = cellQty(row[c]);
      if (!qty) continue;
      // the core frame is shot blasted, never painted — a figure under its PAINT is kept for the person to see
      rows.push({ key: `tr:${g.name}:${r}:${c}`, sheet: g.name, rowNum: r + 1, mo, bom, item, dept, qty });
    }
    for (const c of other) if (cellQty(row[c])) skipped.set(c, (skipped.get(c) ?? 0) + cellQty(row[c]));
  }
  for (const [c, n] of skipped) notes.push(`${g.name}: column ${colLetter(c)} "${cellStr(head[c])}" (${n} pcs) is not a component stage the app records — not read.`);
  return rows;
}

/** The panels' and meter boxes' sheets: SO · MO · BOM · Part, then a column per stage. */
function readLv(g: SheetGrid, notes: string[]): DailyLvRow[] | null {
  const h = headRowOf(g.cells);
  if (h < 0) return null;
  const head = g.cells[h] ?? [];
  const moCol = findCol(head, MO_HEAD);
  const bomCol = findCol(head, BOM_HEAD);
  const partCol = findCol(head, /^(part|part\s*name|description|item)$/i);
  const cols: { c: number; step: DailyLvStep | "Welding" }[] = [];
  head.forEach((v, c) => {
    if (c === moCol || c === bomCol || c === partCol) return;
    const step = lvStepWord(v);
    if (step) cols.push({ c, step });
  });
  if (cols.filter((x) => x.step !== "Welding").length < 2) return null;
  const rows: DailyLvRow[] = [];
  let weldPcs = 0;
  // a meter box's parts sit on the lines under its MO, the MO written once
  let mo = "", bom = "";
  for (let r = h + 1; r < g.cells.length; r++) {
    const row = g.cells[r] ?? [];
    if (isTotal(row)) continue;
    const ownMo = cellStr(row[moCol]);
    const ownBom = bomCol >= 0 ? cellStr(row[bomCol]) : "";
    const part = partCol >= 0 ? cellStr(row[partCol]) : "";
    if (ownMo) { mo = ownMo; bom = ownBom; } else if (ownBom) bom = ownBom;
    if (!part && !ownMo) continue;
    for (const { c, step } of cols) {
      const qty = cellQty(row[c]);
      if (!qty) continue;
      if (step === "Welding") { weldPcs += qty; continue; }
      rows.push({ key: `lv:${g.name}:${r}:${c}`, sheet: g.name, rowNum: r + 1, mo, bom, part: part || ownMo, item: "", step, qty });
    }
  }
  if (weldPcs) notes.push(`${g.name}: Welding (${weldPcs} pcs) — the panels are no longer welded in the app, so it is not read.`);
  return rows;
}

/** An attendance sheet: Department · Roster · Present · Absent · Overtime. */
function readAttendance(g: SheetGrid, notes: string[]): DailyAttendance[] | null {
  let h = -1;
  for (let r = 0; r < Math.min(g.cells.length, 15); r++) {
    const row = g.cells[r] ?? [];
    if (findCol(row, /^(department|dept|section)$/i) >= 0 && findCol(row, /present/i) >= 0) { h = r; break; }
  }
  if (h < 0) return null;
  const head = g.cells[h];
  const dCol = findCol(head, /^(department|dept|section)$/i);
  const rosterCol = findCol(head, /roster|man.?power|total|strength/i);
  const presentCol = findCol(head, /present/i);
  const absentCol = findCol(head, /absent/i);
  const otCol = findCol(head, /over\s*time|^ot$/i);
  const sheetLv = /\blv\b|panel|meter/i.test(g.name);
  const out: DailyAttendance[] = [];
  for (let r = h + 1; r < g.cells.length; r++) {
    const row = g.cells[r] ?? [];
    const label = cellStr(row[dCol]);
    if (!label || /^total$/i.test(label)) continue;
    const present = cellCount(row[presentCol]);
    const roster = rosterCol >= 0 ? cellCount(row[rosterCol]) : null;
    const absent = absentCol >= 0 ? cellCount(row[absentCol]) : null;
    const overtime = otCol >= 0 ? cellCount(row[otCol]) ?? 0 : 0;
    const line: "TR" | "LV" = sheetLv || /^lv\b/i.test(label) ? "LV" : "TR";
    if (present === null && roster === null) {
      notes.push(`${g.name}: ${label} has no figures — not read.`);
      continue;
    }
    out.push({ key: `att:${g.name}:${r}`, sheet: g.name, rowNum: r + 1, line, label, dept: attendanceDept(label, line), roster, present: present ?? 0, absent, overtime });
  }
  return out;
}

/** The whole workbook: each sheet read by the layout it has. */
export function readDailySheet(sheets: readonly SheetGrid[], fileName = ""): DailyRead {
  const notes: string[] = [];
  const tr: DailyTrRow[] = [], lv: DailyLvRow[] = [], attendance: DailyAttendance[] = [];
  const unread: string[] = [];
  let sheetDate: string | null = null;
  for (const g of sheets) {
    // the title over the table names the day
    for (const row of g.cells.slice(0, 3)) for (const c of row) sheetDate ??= typeof c === "string" ? dayInText(c) : null;
    const att = readAttendance(g, notes);
    if (att) { attendance.push(...att); continue; }
    const t = readTr(g, notes);
    if (t) { tr.push(...t); continue; }
    const l = readLv(g, notes);
    if (l) { lv.push(...l); continue; }
    if (g.cells.some((r) => r.some((c) => cellStr(c)))) unread.push(g.name);
  }
  sheetDate ??= dayInText(fileName);
  if (unread.length) notes.push(`Not read (a layout the app does not know): ${unread.join(", ")} — ask the AI to read them.`);
  return { sheetDate, tr, lv, attendance, notes, unread };
}

// ------------------------------------------------------------ matching

/** An LV open order as a report's line is matched against: its parts, when it is made part by part. */
export interface DailyLvOrder extends PhotoOrder {
  /** The ledger items of its parts — empty when it is made in one piece. */
  parts: string[];
}

/** The open order a report's MO means (exact, or the one ending with it), or null. */
export function matchDailyOrder<T extends PhotoOrder>(mo: string, orders: readonly T[]): T | null {
  const t = resolvePhotoTarget(mo, orders);
  return t?.kind === "mo" ? orders.find((o) => o.mo === t.code) ?? null : null;
}

/** What a transformer line records on, on the report's day — the same on the popup and on Save
 *  (lib/domain/importGuard.ts). Null when its MO matches no open order. */
export function dailyTrScope(r: { mo: string; item: string; dept: string }, orders: readonly PhotoOrder[], dayISO: string): DayScope | null {
  const o = matchDailyOrder(r.mo, orders);
  return o ? { dayISO, dept: r.dept, item: r.item, mo: o.mo, bom: o.bom } : null;
}
/** What an LV line records on, on the report's day. */
export function dailyLvScope(r: { mo: string; item: string; step: string }, orders: readonly DailyLvOrder[], dayISO: string): DayScope | null {
  const o = matchDailyOrder(r.mo, orders);
  return o ? { dayISO, dept: r.step, item: r.item, mo: o.mo, bom: o.bom } : null;
}

/** The item an LV line records on, once its order is known: its part when the
 *  order is made part by part (and has it); the whole panel when the order is
 *  made in one piece; "" when the person has to pick. */
export function dailyLvItem(part: string, order: DailyLvOrder | null): string {
  if (!order) return "";
  if (order.parts.length === 0) return LV_ITEM;
  const p = lvPartOfName(part);
  const item = p ? MB_PART_ITEM[p] : "";
  return item && order.parts.includes(item) ? item : "";
}

/** The parts' names for the item picker. */
export const lvItemChoiceLabel = (item: string): string => {
  if (item === LV_ITEM) return "Whole (one piece)";
  const p = LV_PARTS.find((x) => MB_PART_ITEM[x] === item);
  return p ? MB_PART_LABEL[p] : item;
};

/** Why nothing can be saved on this MO, whatever the line — null when it means
 *  an open order that is not on hold. One reason for the whole order: the
 *  popup says it once, on the order's card (components/DailyLines.tsx). */
export function dailyMoIssue(mo: string, orders: readonly PhotoOrder[], kind: "transformer" | "LV"): string | null {
  if (!mo.trim()) return "Type the MO.";
  const o = matchDailyOrder(mo, orders);
  if (!o) return `"${mo.trim()}" is no open ${kind} order — type the right MO.`;
  if (o.onHold) return `${o.mo} is on hold — nothing is recorded on it until it is released.`;
  return null;
}

/** Why a transformer line cannot be saved as it stands — null when it can. `depts`: the stages this person records. */
export function dailyTrIssue(r: Pick<DailyTrRow, "mo" | "item" | "dept" | "qty">, orders: readonly PhotoOrder[], depts: readonly string[]): string | null {
  const stop = dailyMoIssue(r.mo, orders, "transformer");
  if (stop) return stop;
  const rule = stageItemError(r.dept, r.item);
  if (rule) return rule;
  if (!depts.includes(r.dept)) return `You do not record ${dailyTrDeptLabel(r.dept)}.`;
  if (!Number.isInteger(r.qty) || r.qty <= 0) return "Enter the pieces made (a whole number above 0).";
  return null;
}

/** Why an LV line cannot be saved as it stands — null when it can. `steps`: the steps this person records. */
export function dailyLvIssue(r: Pick<DailyLvRow, "mo" | "item" | "step" | "qty">, orders: readonly DailyLvOrder[], steps: readonly string[]): string | null {
  const stop = dailyMoIssue(r.mo, orders, "LV");
  if (stop) return stop;
  const o = matchDailyOrder(r.mo, orders)!;
  if (!r.item) return "Pick the part this line is.";
  if (r.item !== LV_ITEM && !o.parts.includes(r.item)) return `${o.mo} is not made of ${lvItemChoiceLabel(r.item)}.`;
  if (r.step === LV_PRESS && !isPressItem(r.item)) return "Only a meter box's Box assy and Bottom cover assy are pressed.";
  if (!steps.includes(r.step)) return `You do not record ${LV_STAGE_LABEL[r.step]}.`;
  if (!Number.isInteger(r.qty) || r.qty <= 0) return "Enter the pieces made (a whole number above 0).";
  return null;
}

/** A department's man-hours of the day: the present on the day shift, and
 *  the overtime — the people who stayed, each the overtime period of Settings. */
export function attendanceHours(a: Pick<DailyAttendance, "present" | "overtime">, shiftH: number, overtimeH: number): { hours: number; overtimeHours: number } {
  const ot = a.overtime * overtimeH;
  return { hours: Math.round((a.present * shiftH + ot) * 10) / 10, overtimeHours: Math.round(ot * 10) / 10 };
}

/** The absent when the line does not say: the roster less the present. */
export const absentOf = (a: Pick<DailyAttendance, "roster" | "present" | "absent">): number | null =>
  a.absent ?? (a.roster !== null ? Math.max(0, a.roster - a.present) : null);

/** A department's man-power on the Shifts tab — not typed there: the figure
 *  the day was recorded with (the daily report, an earlier save, or its
 *  worker-by-worker rows), else the active workers registered in the
 *  department (Workers). Null when neither is known. */
export const dayManpower = (r: { source: string | null; roster: number | null; listed: number }): number | null =>
  r.source && r.roster !== null ? r.roster : r.listed > 0 ? r.listed : null;

/** Why a department's attendance cannot be saved — null when it can. `depts`: the roster departments this person records. */
export function attendanceIssue(a: Pick<DailyAttendance, "dept" | "present" | "roster" | "absent" | "overtime">, depts: readonly string[]): string | null {
  if (!a.dept) return "The app keeps no attendance for this department.";
  if (!depts.includes(a.dept)) return `You do not record ${attendanceDeptLabel(a.dept)}'s attendance.`;
  for (const n of [a.present, a.overtime, a.roster ?? 0, a.absent ?? 0]) if (!Number.isInteger(n) || n < 0 || n > 5000) return "Man-power, present, absent and overtime are whole numbers ≥ 0.";
  if (a.roster !== null && a.present > a.roster) return `${a.present} present is more than the ${a.roster} man-power.`;
  if (a.overtime > a.present) return `${a.overtime} on overtime is more than the ${a.present} present.`;
  return null;
}

/** A warning that does not stop the save: the roster does not add up. */
export function attendanceWarning(a: Pick<DailyAttendance, "present" | "roster" | "absent">): string | null {
  if (a.roster !== null && a.absent !== null && a.present + a.absent !== a.roster) return `Present ${a.present} + absent ${a.absent} = ${a.present + a.absent}, not the roster's ${a.roster} — check the sheet.`;
  return null;
}

/** The transformer lines in the order they are saved: by MO, each stage after the one before it —
 *  the day's welding lands after the day's fabrication of the same order, so the chain holds. */
export function trSaveOrder<T extends { mo: string; dept: string }>(rows: readonly T[]): T[] {
  const rank = (d: string) => (DAILY_TR_DEPTS as readonly string[]).indexOf(d);
  return [...rows].sort((a, b) => a.mo.localeCompare(b.mo) || rank(a.dept) - rank(b.dept));
}
/** The LV lines in the order they are saved: by MO, each step after the one before it. */
export function lvSaveOrder<T extends { mo: string; step: string }>(rows: readonly T[]): T[] {
  const rank = (d: string) => (DAILY_LV_STEPS as readonly string[]).indexOf(d);
  return [...rows].sort((a, b) => a.mo.localeCompare(b.mo) || rank(a.step) - rank(b.step));
}

// ------------------------------------------------------------ the AI's read

/** The model that reads a workbook the layouts above do not, or checks one they did. */
export const DAILY_SHEET_MODEL = "claude-opus-5-5";

/** The workbook as text for the AI: each sheet's non-empty cells, row by row. */
export function dailySheetDigest(fileName: string, sheets: readonly SheetGrid[], maxChars = 120_000): string {
  const out: string[] = [`File: ${fileName || "(none)"}`];
  for (const g of sheets) {
    out.push("", `=== Sheet ${JSON.stringify(g.name)} — ${g.cells.length} rows`);
    g.cells.forEach((row, r) => {
      const cells = row.flatMap((v, c) => (cellStr(v) ? [`${colLetter(c)}:${cellStr(v)}`] : []));
      if (cells.length) out.push(`${r + 1}\t${cells.join(" | ")}`);
    });
  }
  const text = out.join("\n");
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n… (cut here)` : text;
}

/** The instructions the AI reads the workbook by. */
export function dailySheetPrompt(o: { todayISO: string; trOrders: readonly PhotoOrder[]; lvOrders: readonly DailyLvOrder[]; direct: DailyRead; question?: string }): string {
  const trList = o.trOrders.map((x) => `${x.mo}\t${x.bom}\t${x.required}`).join("\n");
  const lvList = o.lvOrders.map((x) => `${x.mo}\t${x.bom}\t${x.required}\t${x.parts.join(",") || "one piece"}`).join("\n");
  return [
    "You read a factory's daily production report (an Excel workbook, given as text: each line is a row number, then column:value cells) and return what it says was made and who attended, as JSON in the format given.",
    "Two product lines. Transformers (TR): components CF (Core Frame), TC (Top Cover), TN (Tank), CB (Cable Box), AR (Arrester Bracket), MB (Mono Box); stages Cut (FAB / Fabrication), Welding (WELD), ShotBlast (SHB), Painting (PAINT), Delivered (DLV). The core frame is never painted.",
    `LV panels and meter boxes (LV): steps Punching (punching, laser cutting, blanking / coil cutting), Pressing (only a meter box's Box assy and Bottom cover assy), Bending, Painting. The panels are not welded in the app — skip welding figures and say so in notes. A meter box made part by part records each part: item is one of ${LV_PARTS.map((p) => `${MB_PART_ITEM[p]} (${MB_PART_LABEL[p]})`).join(", ")}; an order made in one piece takes item ${LV_ITEM}. An MO written once covers the part lines under it until the next MO.`,
    "Each figure in a stage column is the pieces made on the report's day — not a running total. Return one row per MO, component (or part) and stage with a figure; skip blanks, dashes, zeros and Total rows. Copy the MO exactly as written.",
    "Attendance: one entry per department line (Fabrication, Welding, ShotBlast, Painting; LV Punching, LV Bending, LV Painting …): roster (total man-power), present, absent, overtime as written. Skip Total rows.",
    "In notes, list in short sentences anything that looks wrong or that you could not read: a figure above the order quantity, a later stage above an earlier one on the same line, present + absent not equal to the roster, an MO that matches no open order, a column you skipped and why. Answer the person's question there too, if they asked one.",
    `Today on the factory clock is ${o.todayISO}. Return the report's own date in sheetDate (YYYY-MM-DD) when it shows one.`,
    `The app's own reader found ${o.direct.tr.length} transformer lines, ${o.direct.lv.length} LV lines and ${o.direct.attendance.length} attendance lines${o.direct.unread.length ? `, and could not read the sheets ${o.direct.unread.join(", ")}` : ""}.`,
    o.question ? `The person asks: ${o.question}` : null,
    "",
    "Open transformer orders (MO\tBOM\tqty):",
    trList || "(none)",
    "",
    "Open LV orders (MO\tBOM\tqty\tparts):",
    lvList || "(none)",
  ].filter((l): l is string => l !== null).join("\n");
}

/** The JSON the AI answers in (structured outputs). */
export const DAILY_SHEET_FORMAT = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      tr: {
        type: "array",
        items: {
          type: "object",
          properties: {
            sheet: { type: "string" }, row: { type: "integer" }, mo: { type: "string" }, bom: { type: "string" },
            item: { type: "string", enum: [...ITEMS] }, dept: { type: "string", enum: [...DAILY_TR_DEPTS] }, qty: { type: "integer" },
          },
          required: ["sheet", "row", "mo", "item", "dept", "qty"],
          additionalProperties: false,
        },
      },
      lv: {
        type: "array",
        items: {
          type: "object",
          properties: {
            sheet: { type: "string" }, row: { type: "integer" }, mo: { type: "string" }, bom: { type: "string" },
            part: { type: "string", description: "The part as the report names it." },
            item: { type: "string", description: `${LV_ITEM}, a part's code, or empty when unsure.` },
            step: { type: "string", enum: [...DAILY_LV_STEPS] }, qty: { type: "integer" },
          },
          required: ["sheet", "row", "mo", "part", "item", "step", "qty"],
          additionalProperties: false,
        },
      },
      attendance: {
        type: "array",
        items: {
          type: "object",
          properties: {
            sheet: { type: "string" }, row: { type: "integer" }, line: { type: "string", enum: ["TR", "LV"] }, label: { type: "string" },
            roster: { type: "integer" }, present: { type: "integer" }, absent: { type: "integer" }, overtime: { type: "integer" },
          },
          required: ["sheet", "row", "line", "label", "present"],
          additionalProperties: false,
        },
      },
      sheetDate: { type: "string" },
      notes: { type: "array", items: { type: "string" } },
    },
    required: ["tr", "lv", "attendance", "notes"],
    additionalProperties: false,
  },
};

const int = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
const str = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** The AI's answer as the popup's lines — every value checked; what does not fit is dropped. */
export function dailyReadOfAi(v: unknown, todayISO: string): DailyRead {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const arr = (k: string) => (Array.isArray(o[k]) ? (o[k] as Record<string, unknown>[]).slice(0, DAILY_SHEET_MAX_ROWS) : []);
  const tr: DailyTrRow[] = arr("tr").flatMap((x, i) => {
    const item = str(x.item).toUpperCase(), dept = str(x.dept), qty = int(x.qty) ?? 0;
    if (!(ITEMS as readonly string[]).includes(item) || !isDailyTrDept(dept) || qty <= 0) return [];
    return [{ key: `ai:tr:${i}`, sheet: str(x.sheet, 60), rowNum: int(x.row) ?? 0, mo: str(x.mo, 80), bom: str(x.bom, 80), item: item as Item, dept, qty }];
  });
  const lv: DailyLvRow[] = arr("lv").flatMap((x, i) => {
    const step = str(x.step), qty = int(x.qty) ?? 0, item = str(x.item).toUpperCase();
    if (!isDailyLvStep(step) || qty <= 0) return [];
    return [{ key: `ai:lv:${i}`, sheet: str(x.sheet, 60), rowNum: int(x.row) ?? 0, mo: str(x.mo, 80), bom: str(x.bom, 80), part: str(x.part, 120), item: item === LV_ITEM || Object.values(MB_PART_ITEM).includes(item) ? item : "", step, qty }];
  });
  const attendance: DailyAttendance[] = arr("attendance").flatMap((x, i) => {
    const line = x.line === "LV" ? "LV" : "TR";
    const label = str(x.label, 80);
    const present = int(x.present);
    if (!label || present === null || present < 0) return [];
    const nn = (k: string) => { const n = int(x[k]); return n !== null && n >= 0 ? n : null; };
    return [{ key: `ai:att:${i}`, sheet: str(x.sheet, 60), rowNum: int(x.row) ?? 0, line, label, dept: attendanceDept(label, line), roster: nn("roster"), present, absent: nn("absent"), overtime: nn("overtime") ?? 0 }];
  });
  const date = str(o.sheetDate, 10);
  const sheetDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && iso(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8))) && date <= todayISO ? date : null;
  const notes = (Array.isArray(o.notes) ? o.notes : []).map((n) => str(n, 400)).filter(Boolean).slice(0, 40);
  return { sheetDate, tr, lv, attendance, notes, unread: [] };
}
