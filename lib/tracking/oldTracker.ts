// The old Plan Tracker's rows, filled from the tracking engine (Beda 09-12 15:29: "the old app, its look, order and
// speed, with the new logic inside"). The screens are the old ones (components/MasterTrackerTable.tsx,
// LvTrackerTable.tsx); their numbers are the engine's plan tabs (TX / MB / LV), so the Plan Tracker and every report
// screen show one count. Pure: the engine's inputs and result in, the old rows out.
import { LOG_COLS, TX_PART, attendanceRecords, logLines, type Cell, type LogLine, type PlanCell, type PlanOrderLine, type PlanStage, type TrackInputs, type TrackOutput } from "./engine";
import { isoOf } from "./views";
import { TYPED_NOTE } from "./intake";
import { ITEMS, type Item } from "@/lib/domain/constants";
import type { HoldView } from "@/lib/domain/hold";
import type { LvState } from "@/lib/domain/lv";
import { mbBoxAverage, mbBoxState, mbKindOfProduct, partPerBox, MB_PART_ITEM, type MbKind, type MbPart, type MbPartState } from "@/lib/domain/meterBox";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import type { LvTrackerRow } from "@/lib/server/lvTracker";
import type { RosterDept } from "@/lib/domain/shifts";
import type { OrderRow } from "@/lib/domain/registryView";

const str = (c: Cell | null | undefined) => (c === undefined || c === null ? "" : String(c).trim());
const orNull = (c: Cell | null | undefined) => { const s = str(c); return s && s !== "-" ? s : null; };
const low = (c: Cell | null | undefined) => str(c).toLowerCase();
const n = (c: Cell | null | undefined) => (typeof c === "number" ? c : 0);
const NO_HOLD: HoldView = { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

/** 'Nov-2026' (the plan's month) as the old tracker names a month: 'November 2026'. */
export function monthName(c: Cell | null | undefined): string | null {
  const m = /^([A-Za-z]{3})-(\d{4})$/.exec(str(c));
  const i = m ? SHORT.indexOf(m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()) : -1;
  return i < 0 ? null : `${MONTHS[i]} ${m![2]}`;
}

// The TX plan's components as the old tracker's items (the plan's codes, but the arrester bracket is AR here, AB on the plan)
const TX_ITEM_PART: Partial<Record<Item, string>> = { CF: TX_PART.CF, TC: TX_PART.TC, TN: TX_PART.TN, CB: TX_PART.CB, MB: TX_PART.MB, AR: TX_PART.AB };
const stagesOf = (line: PlanOrderLine, part: string | undefined): PlanCell[] => line.parts.find((p) => p.part === part)?.stages ?? [];

/** The transformers' Plan Tracker (one row per MO) from the engine's TX plan. Fab = the plan's Cut (TX bending = cutting,
 *  D148); SHB = the Log's shot blasting to date (the engine's shotBlast; the core, never painted on the old tracker, also
 *  counts its plan Paint, the core's last plan stage); an order the plan marks Finished is closed (out of the open list). */
export function trTrackerRows(out: TrackOutput): MasterTrackerRow[] {
  return out.result.plans.TX.map((line) => {
    const required = n(line.qty);
    const items = {} as MasterTrackerRow["items"];
    for (const it of ITEMS) {
      const part = TX_ITEM_PART[it], band = stagesOf(line, part);
      const osp = band.some((c) => c.mark === "osp"), eligible = band.length > 0 && !band.every((c) => c.mark === "none");
      const v = (st: PlanStage) => (osp ? 0 : band.find((c) => c.stage === st)?.done ?? 0);
      const shp = (part && line.shotBlast[part]) || 0;
      items[it] = { cut: v("Cutting"), weld: v("Welding"), paint: v("Painting"), shp: it === "CF" ? Math.max(shp, v("Painting")) : shp, delivered: v("Delivery"), osp: osp ? required : 0, excluded: false, eligible };
    }
    const need = ITEMS.filter((it) => items[it].eligible);
    const welded = need.length ? Math.min(required, ...need.map((it) => items[it].weld + items[it].osp)) : 0;
    const complete = n(line.done), fins = stagesOf(line, "Fins").find((c) => c.stage === "Welding")?.value;
    return {
      mo: str(line.mo), bom: str(line.bom), soi: orNull(line.soi), customer: orNull(line.customer),
      urgent: /^y/i.test(str(line.urgent)), kva: orNull(line.kva), rating: orNull(line.rating),
      // Fins = fins welded to date (the plan's Fins · Weld cell), OSP where the plan buys them (audit 09-12)
      fins: str(line.fins).toUpperCase() === "OSP" ? "OSP" : typeof fins === "number" ? String(fins) : orNull(fins), crcSize: orNull(line.crc), colorRal: orNull(line.ral), sfm: orNull(line.sfm),
      required, items, welded, complete,
      remaining: typeof line.remaining === "number" ? line.remaining : Math.max(0, required - complete),
      achievement: typeof line.achievement === "number" ? line.achievement : required > 0 ? complete / required : null,
      status: line.status === "Finished" ? "closed" : "open", hold: NO_HOLD, priority: false,
      months: [monthName(line.month)].filter((m): m is string => !!m), planWeek: null, pendingQty: null,
    };
  });
}

// The MB / LV plans' parts as the old tracker's parts (lib/domain/meterBox.ts), by the part name's letters
const PART_OF: Record<string, MbPart> = {
  BODY: "BOX", MD: "DOOR", INDT: "ITD", INDB: "IBD", BOTT: "BTM", HNGCOV: "HNG", GLASS: "GLS", ALUMINUM: "INS",
  ENCLOSURE: "CASE", SKIDBASE: "SKID",
};
const partKey = (c: string) => c.toUpperCase().replace(/[^A-Z]/g, "");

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
      const per = kind ? partPerBox(part) : 1, has = (st: PlanStage) => stages.some((c) => c.stage === st);
      const pcs = (st: PlanStage) => { const k = stages.findIndex((c) => c.stage === st); return k < 0 ? 0 : done[k] * per; };
      const rest = { bend: pcs(has("Bending") ? "Bending" : "Pressing"), ...(has("Welding") ? { weld: pcs("Welding") } : {}), paint: pcs("Painting"), delivered: pcs("Delivery") };
      const state: LvState = has("Pressing")
        ? { required: required * per, punched: pcs("Cutting"), punch: pcs("Pressing"), ...rest }
        : { required: required * per, punch: pcs("Cutting"), ...rest };
      return [{ part, item: MB_PART_ITEM[part], state }];
    });
    const state = mbBoxState(required, partStates, 0);
    const avg = partStates.length > 1 ? mbBoxAverage(required, partStates, 0) : undefined;
    const complete = n(line.done);
    return {
      mo: str(line.mo), bom: str(line.design) || str(line.fg), soi: orNull(line.soi), urgent: false, customer: null, product,
      family: family === "MB" ? "MB" : "", fgCode: orNull(line.fg), secItem: orNull(line.secItem), colorRal: null, ospEncloser: 0,
      remarks: null, materialsRemarks: null, state, ...(avg ? { avg } : {}), mbKind: kind, mbKindSet: null, parts: kind ? partStates : null, complete,
      remaining: typeof line.remaining === "number" ? line.remaining : Math.max(0, required - complete),
      achievement: typeof line.achievement === "number" ? line.achievement : required > 0 ? complete / required : null,
      status: required > 0 && complete >= required ? "closed" : "open", hold: NO_HOLD, priority: false,
      months: [monthName(line.month)].filter((m): m is string => !!m), planWeek: null,
    };
  }));
}

// ---------- the old Orders Registry, from the same plan rows (D212: the sheet's orders on Orders) ----------

/** The Orders Registry's monthly rows of a line: the Plan Tracker's orders as the registry lists them, read only.
 *  `source` carries the plan month (the registry's Source filter becomes a Month filter); no import date. */
export function sheetOrderRows(tracker: { tr: MasterTrackerRow[]; lv: LvTrackerRow[] }, line: "TR" | "LV"): OrderRow[] {
  const base = { createdAt: "", updatedAt: "", planWeek: null, product: null, secItem: null, ospEncloser: 0, materialsRemarks: null, remarks: null };
  if (line === "TR") return tracker.tr.map((r, id) => ({
    ...base, id, mo: r.mo, soi: r.soi, urgent: r.urgent, customer: r.customer, fgCode: null, bom: r.bom, kva: r.kva, rating: r.rating,
    planQty: r.required, colorRal: r.colorRal, source: r.months[0] ?? null,
  }));
  return tracker.lv.map((r, id) => ({
    ...base, id, mo: r.mo, soi: r.soi, urgent: r.urgent, customer: r.customer, fgCode: r.fgCode, bom: r.bom, kva: null, rating: null,
    planQty: r.state.required, colorRal: r.colorRal, source: r.months[0] ?? null, product: r.product, secItem: r.secItem,
  }));
}

// ---------- the old Shifts screen's attendance, from the engine (Beda 09-12 15:48) ----------

/** One department's day as the engine's Daily Report counts it (its carry and forklift rules applied). */
export interface EngineAttRow { dept: string; total: number; present: number; absent: number; overtime: number; recorded: boolean; typed: boolean }

/** The sheet's attendance departments as the old roster's (Shifts' line / section filter and its 30-day strip); a
 *  department the old roster has no row for (forklift, material handler, LV welding) has none. */
export const ATT_ROSTER: Record<string, RosterDept> = {
  "laser cutting tx": "Cut", "bending tx": "Cut", "fin folding": "Cut", "welding tx": "Welding", "shot blasting": "ShotBlast",
  "transformer painting": "Painting", "laser cutting lv/mb": "Punching", "punching lv/mb": "Punching", "robot press machine": "Punching",
  "bending lv/mb": "Bending", "uss/mb painting": "PaintingLV",
};

/** The day's attendance by line, as the engine counts it for the report day (`out`: a whole-day run of `rd`).
 *  `recorded`: the day has its own row for the department (else the engine carried the last one, or it is the fixed
 *  forklift count); `typed`: that row was typed on Shifts. */
export function engineAttendance(inp: TrackInputs, out: TrackOutput, rd: number): { line: "TR" | "LV"; rows: EngineAttRow[] }[] {
  const day = attendanceRecords(inp.att).filter((r) => r.date === rd);
  const own = new Set(day.map((r) => low(r.dept))), typed = new Set(day.filter((r) => r.note === TYPED_NOTE).map((r) => low(r.dept)));
  return out.result.attendance
    .map(({ area, depts }) => ({ line: area, rows: depts.map((d): EngineAttRow => {
      const dept = str(d.dept);
      return { dept, total: d.total, present: d.present, absent: d.absent, overtime: d.overtime, recorded: own.has(low(dept)), typed: typed.has(low(dept)) };
    }) }))
    .filter((g) => g.rows.length);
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
  const up = (c: Cell | undefined) => str(c).toUpperCase();
  return logLines(inp.log.filter((r) => typeof r[LOG_COLS.date] === "number" && r[LOG_COLS.qty] !== "" && r[LOG_COLS.qty] !== null && (mo ? up(r[LOG_COLS.mo]) === mo : up(r[LOG_COLS.bom]) === bom)));
}
