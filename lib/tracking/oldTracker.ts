// The old Plan Tracker's rows, filled from the tracking engine (Beda 09-12 15:29: "the old app, its look, order and
// speed, with the new logic inside"). The numbers are the engine's plan tabs (TX / MB / LV), so
// every page and report shows one count. Pure: the engine's inputs and result in, the old rows out.
import { planRowKey } from "@/lib/domain/orderBoard";
import type { PlanSteps } from "@/lib/domain/planGrid";
import { PLAN_PARTS } from "@/lib/domain/componentName";
import { LOG_COLS, MTR_COLS, TX_PART, attendanceRecords, logLines, productionRecords, type Cell, type LogLine, type PlanCell, type PlanOrderLine, type PlanStage, type TrackInputs, type TrackOutput } from "./engine";
import { isoOf, MONTH_NAMES, MONTH_SHORT } from "@/lib/domain/dates";
import { SHIFT_NAMES, TYPED_NOTE, type ShiftName } from "./intake";
import { CARRIED_NOTE, lc, trimS } from "./engine/values";
import { noAttendanceOf } from "./paperChecks";
import { ITEMS, type Item } from "@/lib/domain/constants";
import type { HoldView } from "@/lib/domain/hold";
import type { LvState } from "@/lib/domain/lv";
import { achievementOr, remainingOr } from "@/lib/domain/achievement";
import { isCancelledOrder } from "@/lib/domain/trackerSummary";
import { manHours } from "@/lib/domain/attendanceFigures";
import { mbPiecesOfPlanPart } from "@/lib/domain/rules/meterBoxPieces";
import { mbBoxAverage, mbBoxState, mbKindOfProduct, MB_PART_ITEM, type MbKind, type MbPart, type MbPartState } from "@/lib/domain/meterBox";
import type { MasterTrackerRow, LvTrackerRow } from "@/lib/tracking/trackerRows";
import type { TraceEntry } from "./placedLog";
import type { RosterDept } from "@/lib/domain/shifts";
import { cellKey, cellText } from "./cells";
import { isShotBlastStage } from "@/lib/domain/terms";

const orNull = (c: Cell | null | undefined) => { const s = cellText(c); return s && s !== "-" ? s : null; };
const low = (c: Cell | null | undefined) => cellText(c).toLowerCase();
const n = (c: Cell | null | undefined) => (typeof c === "number" ? c : 0);
const NO_HOLD: HoldView = { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null };

/** 'Nov-2026' (the plan's month) as the old tracker names a month: 'November 2026'. */
export function monthName(c: Cell | null | undefined): string | null {
  const m = /^([A-Za-z]{3})-(\d{4})$/.exec(cellText(c));
  const i = m ? MONTH_SHORT.indexOf(m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()) : -1;
  return i < 0 ? null : `${MONTH_NAMES[i]} ${m![2]}`;
}

// The TX plan's components as the old tracker's items (the plan's codes, but the arrester bracket is AR here, AB on the plan)
export const TX_ITEM_PART: Partial<Record<Item, string>> = { CF: TX_PART.CF, TC: TX_PART.TC, TN: TX_PART.TN, CB: TX_PART.CB, MB: TX_PART.MB, AR: TX_PART.AB };
const stagesOf = (line: PlanOrderLine, part: string | undefined): PlanCell[] => line.parts.find((p) => p.part === part)?.stages ?? [];
/** The Log's TX component names (lower case) as the old tracker's items (Trace, shot blast, the Machine plan). */
export const TX_ITEM: Readonly<Record<string, Item>> = Object.fromEntries(
  (Object.entries(TX_ITEM_PART) as [Item, string][]).map(([it, part]) => [part.toLowerCase(), it]),
);

/** Where the TX shot blasting to date went, per Log row: the engine gives each order's total only (result.ts
 *  shotBlastToDate), Trace lists the papers behind it and the Plan Tracker shows what fits no order (audit LOG-7). The
 *  same placement as the engine's, step for step; oldTracker.test.ts holds the two equal on every recorded day. */
export interface ShotBlast {
  /** Each Log row's pieces on an order (`i` its index in the Log). */
  placed: { i: number; mo: string; item: Item; qty: number }[];
  /** Per item: the pieces of valid shot-blast papers no order could take (its orders full or finished, its FG not on
   *  the plan), shown as such, never dropped silently. */
  unplaced: Partial<Record<Item, number>>;
}
export function txShotPlacement(inp: TrackInputs, out: TrackOutput): ShotBlast {
  const rd = typeof inp.rd === "number" ? inp.rd : Infinity, checks = out.result.logChecks, lines = out.result.plans.TX;
  const got = new Map<string, number>(), placed: ShotBlast["placed"] = [], unplaced: ShotBlast["unplaced"] = {};
  const open = (x: PlanOrderLine, part: string) => {
    const st = stagesOf(x, part);
    return st.length && !st.some((c) => c.mark === "osp") && !st.every((c) => c.mark === "none") ? n(x.qty) : 0;
  };
  productionRecords(inp.log).forEach((r, i) => {
    const item = TX_ITEM[low(r.part)], part = item && TX_ITEM_PART[item], q = r.qty, day = r.date;
    if (!item || !part || !isShotBlastStage(cellText(r.stage)) || cellText(r.partsNo) || typeof q !== "number" || q <= 0 || typeof day !== "number" || day > rd) return;
    if (!checks[i]?.check.startsWith("✓") || checks[i].line !== "TX") return;
    const mo = low(r.mo), fg = low(r.fg), bom = low(r.bom);
    const fits = lines.filter((x) => low(x.fg) === fg && (!bom || low(x.bom) === bom));
    const pinned = mo ? fits.filter((x) => low(x.mo) === mo || low(x.mo).endsWith(`/${mo}`)) : [];
    // an order the plan marks Finished takes only what names it
    let left = q;
    for (const x of [...pinned, ...fits.filter((y) => y.status !== "Finished")]) {
      if (left <= 0) break;
      const key = `${lines.indexOf(x)}|${part}`, have = got.get(key) ?? 0, put = Math.min(left, Math.max(0, open(x, part) - have));
      if (put > 0) { got.set(key, have + put); placed.push({ i, mo: cellText(x.mo), item, qty: put }); left -= put; }
    }
    if (left > 0) unplaced[item] = (unplaced[item] ?? 0) + left;
  });
  return { placed, unplaced };
}

/** Painting closes shot blasting (#797): what an item's SHB on the Plan Tracker (the engine's shot blasting to date)
 *  holds beyond the shot-blast papers Trace lists on its MO, one carried line per MO and item, so Trace's shot-blast
 *  lines add up to the Plan Tracker's. */
export function shotClosedByPainting(rows: readonly MasterTrackerRow[], lines: readonly TraceEntry[]): TraceEntry[] {
  return rows.flatMap((r) => (Object.entries(TX_ITEM_PART) as [Item, string][]).flatMap(([it, part]): TraceEntry[] => {
    const mo = r.mo.toUpperCase(), name = part.toLowerCase(), c = r.items[it]; // a paper's part as written: case aside, as the engine reads it
    const papers = lines.filter((l) => l.mo.toUpperCase() === mo && l.part.trim().toLowerCase() === name && isShotBlastStage(l.stage)).reduce((t, l) => t + l.qty, 0);
    const rest = c.eligible ? c.shp - papers : 0;
    return rest > 0 ? [{ day: null, shift: "", stage: "Shot Blasting", part, mo: r.mo, qty: rest, partsNo: "", pieces: null, machine: "", kind: "carried", source: "Counted from its painting: painting closes shot blasting", i: null }] : [];
  }));
}

/** The last day the MTR has a delivery on (serial), null when it has none: TX Delivered, and with it Finished /
 *  Completed, stand still after it until the MTR comes in again (audit LOG-6), so the screens say up to when. */
export function lastMtrDay(inp: TrackInputs): number | null {
  let last: number | null = null;
  for (const r of inp.mtr ?? []) { const day = r[MTR_COLS.date]; if (typeof day === "number" && typeof r[MTR_COLS.qty] === "number" && (last === null || day > last)) last = day; }
  return last;
}

/** The day the to-date run counts to (SCR-2): the newest paper day, or the MTR's last delivery day when it is later (a
 *  Friday's deliveries, papers not read yet), never after today. Undefined when there is neither. */
export function toDateDay(paperDay: number | undefined, mtrDay: number | null, today: number): number | undefined {
  if (mtrDay === null || Math.floor(mtrDay) <= (paperDay ?? -Infinity)) return paperDay;
  return Math.max(paperDay ?? -Infinity, Math.min(Math.floor(mtrDay), today));
}

/** The transformers' Plan Tracker (one row per MO) from the engine's TX plan. Fab = the plan's Cut (TX bending = cutting,
 *  D148); SHB = the engine's shot blasting to date (its papers, never below the part's plan Paint: painting closes it,
 *  #797); an order the plan marks Finished is closed (out of the open list). */
export function trTrackerRows(out: TrackOutput): MasterTrackerRow[] {
  return out.result.plans.TX.map((line) => {
    const required = n(line.qty);
    const items = {} as MasterTrackerRow["items"];
    for (const it of ITEMS) {
      const part = TX_ITEM_PART[it], band = stagesOf(line, part);
      const osp = band.some((c) => c.mark === "osp"), eligible = band.length > 0 && !band.every((c) => c.mark === "none");
      const v = (st: PlanStage) => (osp ? 0 : band.find((c) => c.stage === st)?.done ?? 0);
      const shp = (part && line.shotBlast[part]) || 0;
      items[it] = { cut: v("Cutting"), weld: v("Welding"), paint: v("Painting"), shp, delivered: v("Delivery"), osp: osp ? required : 0, excluded: false, eligible };
    }
    const need = ITEMS.filter((it) => items[it].eligible);
    const welded = need.length ? Math.min(required, ...need.map((it) => items[it].weld + items[it].osp)) : 0;
    const complete = n(line.done), fins = stagesOf(line, "Fins").find((c) => c.stage === "Welding")?.value;
    return {
      mo: cellText(line.mo), bom: cellText(line.bom), soi: orNull(line.soi), customer: orNull(line.customer),
      urgent: /^y/i.test(cellText(line.urgent)), kva: orNull(line.kva), rating: orNull(line.rating),
      // Fins = fins welded to date (the plan's Fins · Weld cell), OSP where the plan buys them (audit 09-12)
      fins: cellText(line.fins).toUpperCase() === "OSP" ? "OSP" : typeof fins === "number" ? String(fins) : orNull(fins), crcSize: orNull(line.crc), colorRal: orNull(line.ral), sfm: orNull(line.sfm),
      required, items, welded, complete,
      remaining: remainingOr(line.remaining, complete, required), achievement: achievementOr(line.achievement, complete, required),
      // a quantity-0 order is cancelled (#400): closed, whatever the engine's status
      status: line.status === "Finished" || isCancelledOrder(line.qty) ? "closed" : "open", hold: NO_HOLD, priority: false,
      months: [monthName(line.month)].filter((m): m is string => !!m), planWeek: null, pendingQty: null,
    };
  });
}

/** The fins still to make (their one step is welding) of the open transformer orders, by plan row (`planRowKey`); none where they are bought
 *  outside or the model has none (a dry type). */
export function finsLeftOf(out: TrackOutput): ReadonlyMap<string, number> {
  return new Map(out.result.plans.TX.flatMap((line) => {
    const c = stagesOf(line, "Fins").find((s) => s.stage === "Welding"), left = c && c.mark === null ? n(line.qty) - c.done : 0;
    return left > 0 && line.status !== "Finished" ? [[planRowKey(cellText(line.mo), monthName(line.month)), left] as const] : [];
  }));
}

const TR_STEP: Partial<Record<PlanStage, string>> = { Cutting: "Cut", Welding: "Welding", Painting: "Painting", Delivery: "Delivered" };
const BOX_STEP: Partial<Record<PlanStage, string>> = { Cutting: "Punching", Pressing: "Pressing", Bending: "Bending", Welding: "Welding", Painting: "Painting" };
/** What each order's plan row asks for, by the board's own names (`planRowKey`, lib/domain/planGrid.ts): a component's
 *  stages without those the plan marks '-' or does not write, which the tracker's rows carry at the stage before; and the
 *  fins, welded of those asked for. */
export function planStepsOf(out: TrackOutput): ReadonlyMap<string, PlanSteps> {
  const all = new Map<string, PlanSteps>(), partOf = new Map((Object.entries(TX_ITEM_PART) as [Item, string][]).map(([it, part]) => [part, it as string]));
  for (const code of ["TX", "LV", "MB"] as const) for (const line of out.result.plans[code]) {
    const key = planRowKey(cellText(line.mo), monthName(line.month)), word = code === "TX" ? TR_STEP : BOX_STEP, parts: Record<string, readonly string[]> = { ...all.get(key)?.parts };
    for (const { part, stages } of line.parts) {
      const own = code === "TX" ? partOf.get(part) : PART_OF[partKey(part)];
      if (own) parts[own] = [...new Set([...(parts[own] ?? []), ...stages.flatMap((c) => (c.mark === "none" || !word[c.stage] ? [] : [word[c.stage]!]))])];
    }
    const c = code === "TX" ? stagesOf(line, "Fins").find((s) => s.stage === "Welding") : undefined, need = n(line.qty);
    all.set(key, { parts, fins: !c || c.mark === "none" ? null : c.mark === "osp" ? "outside" : { need, done: Math.min(c.done, need) } });
  }
  return all;
}

// The MB / LV plans' parts as the old tracker's parts (lib/domain/componentName.ts), by the part name's letters
const partKey = (c: string) => c.toUpperCase().replace(/[^A-Z]/g, "");
const PART_OF: Record<string, MbPart> = Object.fromEntries(Object.entries(PLAN_PARTS).map(([k, p]) => [partKey(k), p]));

/** The panels' and meter boxes' Plan Tracker (one row per MO) from the engine's MB and LV plans: each part's stages
 *  (Cut = punching; a pressed part's Press; Bend; Weld, shown only; Paint), a stage the plan marks '-' standing where the stage before it
 *  does; the box where its slowest part stands; Done / Remaining as the plan counts them. */
export function lvTrackerRows(out: TrackOutput): LvTrackerRow[] {
  return (["MB", "LV"] as const).flatMap((family) => out.result.plans[family].map((line): LvTrackerRow => {
    const required = n(line.qty), product = orNull(line.product);
    const kind: MbKind | null = mbKindOfProduct(product);
    const partStates: MbPartState[] = line.parts.flatMap(({ part: name, stages }) => {
      const part = PART_OF[partKey(name)];
      if (!part) return [];
      let last = required; // a stage marked '-' stands where the one before it does (punching: the order)
      const done = stages.map((c) => (last = c.mark === "none" ? last : c.done));
      // pieces a box by the plan it is on and the plan's part name, the engine's own table (MB_PIECES; a kind that takes
      // another number by its product, #733), else not by the product's name (#273)
      const per = family === "MB" ? mbPiecesOfPlanPart(name, kind) : 1, has = (st: PlanStage) => stages.some((c) => c.stage === st);
      const pcs = (st: PlanStage) => { const k = stages.findIndex((c) => c.stage === st); return k < 0 ? 0 : done[k] * per; };
      const rest = { bend: pcs(has("Bending") ? "Bending" : "Pressing"), ...(has("Welding") ? { weld: pcs("Welding") } : {}), paint: pcs("Painting"), delivered: pcs("Delivery") };
      const state: LvState = has("Pressing")
        ? { required: required * per, punched: pcs("Cutting"), punch: pcs("Pressing"), ...rest }
        : { required: required * per, punch: pcs("Cutting"), ...rest };
      return [{ part, item: MB_PART_ITEM[part], state }];
    });
    const state = mbBoxState(required, partStates, 0, kind);
    const avg = partStates.length > 1 ? mbBoxAverage(required, partStates, 0, kind) : undefined;
    const complete = n(line.done);
    return {
      mo: cellText(line.mo), bom: cellText(line.design) || cellText(line.fg), soi: orNull(line.soi), urgent: false, customer: null, product,
      family: family === "MB" ? "MB" : "", fgCode: orNull(line.fg), secItem: orNull(line.secItem), colorRal: null, ospEncloser: 0,
      remarks: null, materialsRemarks: null, state, ...(avg ? { avg } : {}), mbKind: kind, mbKindSet: null, parts: partStates.length ? partStates : null, complete,
      remaining: remainingOr(line.remaining, complete, required), achievement: achievementOr(line.achievement, complete, required),
      // a quantity-0 order is cancelled (#400): closed
      status: isCancelledOrder(line.qty) || (required > 0 && complete >= required) ? "closed" : "open", hold: NO_HOLD, priority: false,
      months: [monthName(line.month)].filter((m): m is string => !!m), planWeek: null,
    };
  }));
}

// ---------- the old Shifts screen's attendance, from the engine (Beda 09-12 15:48) ----------

/** Where a department's attendance of one shift comes from (#402): read from the papers, typed on Shifts, carried from
 *  an earlier day (`from`, the sheet's old carried rows; the app carries nothing since 09-12), or none although the shift
 *  recorded production ("noPaper": counted 0 people). A shift with neither attendance nor production is left out. */
export interface AttShiftState { shift: ShiftName; state: "papers" | "typed" | "carried" | "noPaper"; from?: string }
const SHIFT_WORDS: Record<AttShiftState["state"], (s: AttShiftState) => string> = {
  papers: () => "from the papers",
  typed: () => "typed on Shifts",
  carried: (s) => `carried from ${s.from}`,
  noPaper: () => "production recorded, no attendance paper (counted 0)",
};
/** A shift's state in words, as Shifts and the assistant say it. */
export const attShiftText = (s: AttShiftState) => `${s.shift}: ${SHIFT_WORDS[s.state](s)}`;
/** What a department with no shift listed says: no row of its own and no production. */
export const NO_ATT_ROW = "No attendance row · fixed count or none";
/** One department's day as the engine's Daily Report counts it (its carry and forklift rules applied), and its shifts. */
export interface EngineAttRow { dept: string; total: number; present: number; absent: number; overtime: number; shifts: AttShiftState[] }

/** The sheet's attendance departments as the old roster's (Shifts' line / section filter and its 30-day strip); a
 *  department the old roster has no row for (forklift, material handler, LV welding) has none. */
export const ATT_ROSTER: Record<string, RosterDept> = {
  "laser cutting tx": "Cut", "bending tx": "Cut", "fin folding": "Cut", "welding tx": "Welding", "shot blasting": "ShotBlast",
  "transformer painting": "Painting", "laser cutting lv/mb": "Punching", "punching lv/mb": "Punching", "robot press machine": "Punching",
  "bending lv/mb": "Bending", "uss/mb painting": "PaintingLV",
};

/** A department as the engine matches it (trimmed, inner spaces collapsed, any case); a shift by its name, any case. */
const deptKey = (c: Cell | undefined) => lc(trimS(c));
const shiftOfCell = (c: Cell | undefined) => SHIFT_NAMES.find((s) => s.toLowerCase() === cellKey(c));

/** The day's attendance by line, as the engine counts it for the report day (`out`: a whole-day run of `rd`), with each
 *  department's shifts: where its attendance comes from, or production with no attendance sheet (the engine's Paper gaps,
 *  `noAttendance`). A department with no shift listed has no row of its own (the fixed forklift count, or nobody). */
export function engineAttendance(inp: TrackInputs, out: TrackOutput, rd: number): { line: "TR" | "LV"; rows: EngineAttRow[] }[] {
  const seen = new Map<string, AttShiftState>(); // dept|shift -> its state; a real row wins over a carried one (D127)
  for (const r of attendanceRecords(inp.att)) {
    const shift = r.date === rd ? shiftOfCell(r.shift) : undefined;
    if (!shift) continue;
    const k = `${deptKey(r.dept)}|${shift}`, carried = CARRIED_NOTE.exec(cellText(r.note));
    if (carried) { if (!seen.has(k)) seen.set(k, { shift, state: "carried", from: carried[1] }); }
    else if (seen.get(k)?.state !== "papers") seen.set(k, { shift, state: r.note === TYPED_NOTE ? "typed" : "papers" });
  }
  for (const g of noAttendanceOf(out)) {
    const shift = shiftOfCell(g.shift), k = `${deptKey(g.dept)}|${shift}`;
    if (shift && !seen.has(k)) seen.set(k, { shift, state: "noPaper" });
  }
  return out.result.attendance
    .map(({ area, depts }) => ({ line: area, rows: depts.map((d): EngineAttRow => {
      const dept = cellText(d.dept), key = deptKey(dept);
      const shifts = SHIFT_NAMES.flatMap((s) => seen.get(`${key}|${s}`) ?? []);
      return { dept, total: d.total, present: d.present, absent: d.absent, overtime: d.overtime, shifts };
    }) }))
    .filter((g) => g.rows.length);
}

/** One day of the engine's attendance rows (papers read and typed on Shifts), summed over the departments asked for:
 *  present on the day and on the night shift, absent, overtime people, man-hours (present × the day shift + overtime
 *  people × the overtime hours, as the Shifts table counts them) and the departments with a row. */
export interface AttHistoryDay { dateISO: string; day: number; night: number; absent: number; overtime: number; hours: number; depts: Set<RosterDept> }

/** The engine's attendance rows by day, for the Shifts history and its 30-day strip: only the departments of the old
 *  roster asked for (a department without one — forklift, material handler, LV welding — has none). Rows of the same
 *  department and shift add up, as the engine adds them. */
export function attendanceHistory(inp: TrackInputs, depts: ReadonlySet<RosterDept>, hrs: { short: number; overtime: number }): Map<string, AttHistoryDay> {
  const by = new Map<string, AttHistoryDay>();
  for (const r of attendanceRecords(inp.att)) {
    const d = ATT_ROSTER[low(r.dept)];
    if (typeof r.date !== "number" || !d || !depts.has(d)) continue;
    const iso = isoOf(r.date);
    let day = by.get(iso);
    if (!day) by.set(iso, (day = { dateISO: iso, day: 0, night: 0, absent: 0, overtime: 0, hours: 0, depts: new Set() }));
    const present = n(r.present), overtime = n(r.overtime);
    if (low(r.shift) === "night") day.night += present; else day.day += present;
    day.absent += n(r.absent);
    day.overtime += overtime;
    day.hours = Math.round((day.hours + manHours({ present, overtime }, hrs.short, hrs.overtime)) * 10) / 10;
    day.depts.add(d);
  }
  return by;
}

/** The days each old roster department has attendance on (the sheet's own rows), for the Shifts 30-day strip. */
export function attendanceDays(inp: TrackInputs): Map<string, Set<RosterDept>> {
  const by = new Map<string, Set<RosterDept>>();
  for (const r of attendanceRecords(inp.att)) {
    const d = ATT_ROSTER[low(r.dept)];
    if (typeof r.date !== "number" || !d) continue;
    const iso = isoOf(r.date);
    by.set(iso, (by.get(iso) ?? new Set<RosterDept>()).add(d));
  }
  return by;
}

// ---------- Trace: the papers recorded for an order ----------

/** The Log rows (the papers recorded, as recorded) of an order or a code, oldest first: an MO's own rows, or a BOM's. */
export function logOf(inp: TrackInputs, scope: { mo?: string; bom?: string }): LogLine[] {
  const mo = (scope.mo ?? "").trim().toUpperCase(), bom = (scope.bom ?? "").trim().toUpperCase();
  if (!mo && !bom) return [];
  const up = (c: Cell | undefined) => cellText(c).toUpperCase();
  return logLines(inp.log.filter((r) => typeof r[LOG_COLS.date] === "number" && r[LOG_COLS.qty] !== "" && r[LOG_COLS.qty] !== null && (mo ? up(r[LOG_COLS.mo]) === mo : up(r[LOG_COLS.bom]) === bom)));
}
