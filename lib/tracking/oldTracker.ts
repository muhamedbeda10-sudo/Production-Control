// The old Plan Tracker's rows, filled from the tracking engine (Beda 09-12 15:29: "the old app, its look, order and
// speed, with the new logic inside"). The screens are the old ones (components/MasterTrackerTable.tsx,
// LvTrackerTable.tsx); their numbers are the engine's plan tabs (TX / MB / LV), so the Plan Tracker and every report
// screen show one count. Pure: the engine's inputs and result in, the old rows out.
import type { Cell, TrackInputs, TrackOutput } from "./engine";
import { planCols } from "./plans";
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

type PlanCols = { fg: number; qty: number; soi: number; mo: number; bom?: number; product?: number; kva?: number; rating?: number; doneFrom: number; doneTo: number; lastData: number };

const str = (c: Cell | undefined) => (c === undefined || c === null ? "" : String(c).trim());
const orNull = (c: Cell | undefined) => { const s = str(c); return s && s !== "-" ? s : null; };
const n = (c: Cell | undefined) => (typeof c === "number" ? c : 0);
const NO_HOLD: HoldView = { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

/** 'Nov-2026' (the plan's month) as the old tracker names a month: 'November 2026'. */
export function monthName(c: Cell | undefined): string | null {
  const m = /^([A-Za-z]{3})-(\d{4})$/.exec(str(c));
  const i = m ? SHORT.indexOf(m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()) : -1;
  return i < 0 ? null : `${MONTHS[i]} ${m![2]}`;
}

/** Each order row of a plan tab with its engine values: [the typed row, its done cells, Planned / Done / Remaining / Achievement, status]. */
function planOrders(inp: TrackInputs, out: TrackOutput, line: "TX" | "MB" | "LV") {
  const P = planCols<PlanCols>(inp, out, line), src = inp.plans[line] ?? [], po = out.plans?.[line] ?? {};
  const rows: { r: Cell[]; done: Cell[]; sum: Cell[]; status: string }[] = [];
  for (let i = 0; i < Math.max(0, P.lastData - 3); i++) {
    const r = src[3 + i] ?? [];
    if (!str(r[P.mo])) continue; // a row with no MO is no order
    rows.push({ r, done: (po.grid?.[i] ?? []) as Cell[], sum: (po.sum?.[i] ?? []) as Cell[], status: str(po.status?.[i]?.[0]) });
  }
  return { P, rows, groups: src[1] ?? [], heads: src[2] ?? [] };
}

// The TX plan's component bands, in its order (CF, TC, TN, CB, MB, AB), each five columns: Cut, Bend, Weld, Paint, Delivery
const TX_BAND: Item[] = ["CF", "TC", "TN", "CB", "MB", "AR"];
const [CUT, , WELD, PAINT, DELIVERY] = [0, 1, 2, 3, 4];
const FINS_WELD = TX_BAND.length * 5; // the done grid's cell after the six bands: Fins · Weld

const lc = (c: Cell | undefined) => str(c).toLowerCase();
// The Log's TX component names as the old tracker's items
const TX_ITEM: Record<string, Item> = { core: "CF", "top cover": "TC", tank: "TN", "cable box": "CB", "mono box": "MB", "arrester bracket": "AR" };

/** Shot blasting to date as the app places it (the engine counts shot blasting per day only: no plan column, no MO). */
export interface ShotBlast {
  /** Per Plan Tracker row (its index) and item: the pieces shot blasted on it. */
  byRow: Map<number, Partial<Record<Item, number>>>;
  /** Each Log row's pieces on the orders (`i` its index in the Log, `row` the Plan Tracker row). */
  placed: { i: number; row: number; item: Item; qty: number }[];
  /** Per item: the pieces of valid shot-blast papers no order could take (more than its orders have welded, its
   *  orders finished, its FG not on the plan), shown as such, never dropped silently (audit LOG-7). */
  unplaced: Partial<Record<Item, number>>;
}

/** Shot blasting to date (the run's day), per plan row and item: the Log's valid TX 'Shot Blasting' rows of whole
 *  components (a row with Parts # is pieces and makes no unit), put on the TX plan's orders of their FG (and BOM when
 *  the row names one): the MO the row names first, else oldest first in the plan's order among the orders not yet
 *  Finished, never past what the order has welded of that component (welded >= shot blasted, audit LOG-7). The plan has
 *  no shot-blast column (the engine reports it per day only); this is its to-date figure, and what fits no order is
 *  counted apart (`unplaced`). */
function shotBlastOf(inp: TrackInputs, out: TrackOutput, rows: { r: Cell[]; status: string }[], P: PlanCols, open: (row: number, it: Item) => number): ShotBlast {
  const rd = typeof inp.rd === "number" ? inp.rd : Infinity, ij = (out.logIJ ?? []) as Cell[][];
  const byRow = new Map<number, Partial<Record<Item, number>>>(), placed: ShotBlast["placed"] = [], unplaced: ShotBlast["unplaced"] = {};
  const give = (i: number, row: number, it: Item, q: number) => {
    const m = byRow.get(row) ?? {}, have = m[it] ?? 0, put = Math.min(q, Math.max(0, open(row, it) - have));
    if (put > 0) { byRow.set(row, { ...m, [it]: have + put }); placed.push({ i, row, item: it, qty: put }); }
    return q - put;
  };
  (inp.log ?? []).forEach((r, i) => {
    const it = TX_ITEM[lc(r[5])], q = r[6], day = r[0];
    if (!it || !/^shot blast/i.test(str(r[2])) || str(r[8]) || typeof q !== "number" || q <= 0 || typeof day !== "number" || day > rd) return;
    if (!str(ij[i]?.[0]).startsWith("✓") || str(ij[i]?.[1]) !== "TX") return;
    const mo = lc(r[9]), fg = lc(r[4]), bom = lc(r[10]);
    const fits = rows.map((x, k) => ({ x, k })).filter(({ x }) => lc(x.r[P.fg]) === fg && (!bom || lc(x.r[P.bom ?? P.fg]) === bom));
    const pinned = mo ? fits.filter(({ x }) => lc(x.r[P.mo]) === mo || lc(x.r[P.mo]).endsWith(`/${mo}`)) : [];
    // an order the plan marks Finished takes only what names it
    const open = fits.filter(({ x }) => x.status !== "Finished");
    let left = q;
    for (const { k } of [...pinned, ...open]) if (left > 0) left = give(i, k, it, left);
    if (left > 0) unplaced[it] = (unplaced[it] ?? 0) + left;
  });
  return { byRow, placed, unplaced };
}

/** The transformers' Plan Tracker (one row per MO) from the engine's TX plan. Fab = the plan's Cut (TX bending = cutting,
 *  D148); SHB = the Log's shot blasting to date (shotBlastOf; the core, never painted on the old tracker, also counts
 *  its plan Paint, the core's last plan stage); an order the plan marks Finished is closed (out of the open list). */
export function trTrackerRows(inp: TrackInputs, out: TrackOutput): MasterTrackerRow[] {
  return trTracker(inp, out).rows;
}

/** trTrackerRows, with where the shot blasting went (Trace lists it; the Plan Tracker shows what fits no order). */
export function trTracker(inp: TrackInputs, out: TrackOutput): { rows: MasterTrackerRow[]; shot: ShotBlast } {
  const { P, rows } = planOrders(inp, out, "TX");
  const col = { month: 0, soi: P.soi, urgent: 4, customer: 5, fins: 15, sfm: 18, ral: 19, crc: 20 };
  const cellOf = (row: number, it: Item, s: number) => rows[row].done[TX_BAND.indexOf(it) * 5 + s];
  // an order takes the shot blasting of a component up to what it has welded of it (never past its quantity)
  const shot = shotBlastOf(inp, out, rows, P, (row, it) => {
    const cells = [0, 1, 2, 3, 4].map((s) => str(cellOf(row, it, s)));
    return TX_BAND.includes(it) && !cells.includes("OSP") && !cells.every((c) => c === "-") ? Math.min(n(rows[row].r[P.qty]), n(cellOf(row, it, WELD))) : 0;
  });
  return { shot, rows: rows.map(({ r, done, sum, status }, row) => {
    const required = n(r[P.qty]);
    const items = {} as MasterTrackerRow["items"];
    for (const it of ITEMS) {
      const k = TX_BAND.indexOf(it), cell = (s: number) => done[k * 5 + s];
      const cells = [0, 1, 2, 3, 4].map(cell), osp = cells.some((c) => str(c) === "OSP");
      const eligible = k >= 0 && !cells.every((c) => str(c) === "-");
      const v = (s: number) => (osp ? 0 : n(cell(s)));
      const shp = shot.byRow.get(row)?.[it] ?? 0;
      items[it] = { cut: v(CUT), weld: v(WELD), paint: v(PAINT), shp: it === "CF" ? Math.max(shp, v(PAINT)) : shp, delivered: v(DELIVERY), osp: osp ? required : 0, excluded: false, eligible };
    }
    const need = ITEMS.filter((it) => items[it].eligible);
    const welded = need.length ? Math.min(required, ...need.map((it) => items[it].weld + items[it].osp)) : 0;
    const complete = n(sum[1]);
    return {
      mo: str(r[P.mo]), bom: str(r[P.bom ?? P.fg]), soi: orNull(r[col.soi]), customer: orNull(r[col.customer]),
      urgent: /^y/i.test(str(r[col.urgent])), kva: orNull(r[P.kva ?? -1]), rating: orNull(r[P.rating ?? -1]),
      // Fins = fins welded to date (the plan's Fins · Weld cell), OSP where the plan buys them (audit 09-12)
      fins: str(r[col.fins]).toUpperCase() === "OSP" ? "OSP" : typeof done[FINS_WELD] === "number" ? String(done[FINS_WELD]) : orNull(done[FINS_WELD]), crcSize: orNull(r[col.crc]), colorRal: orNull(r[col.ral]), sfm: orNull(r[col.sfm]),
      required, items, welded, complete,
      remaining: typeof sum[2] === "number" ? sum[2] : Math.max(0, required - complete),
      achievement: typeof sum[3] === "number" ? sum[3] : required > 0 ? complete / required : null,
      status: status === "Finished" ? "closed" : "open", hold: NO_HOLD, priority: false,
      months: [monthName(r[col.month])].filter((m): m is string => !!m), planWeek: null, pendingQty: null,
    };
  }) };
}

/** The last day the MTR has a delivery on (serial), null when it has none: TX Delivered, and with it Finished /
 *  Completed, stand still after it until the MTR comes in again (audit LOG-6), so the screens say up to when. */
export function lastMtrDay(inp: TrackInputs): number | null {
  let last: number | null = null;
  for (const r of inp.mtr ?? []) if (typeof r[0] === "number" && typeof r[7] === "number" && (last === null || r[0] > last)) last = r[0];
  return last;
}

// The MB / LV plans' part bands as the old tracker's parts (lib/domain/meterBox.ts)
const PART_OF: Record<string, MbPart> = {
  BODY: "BOX", MD: "DOOR", INDT: "ITD", INDB: "IBD", BOTT: "BTM", HNGCOV: "HNG", GLASS: "GLS", ALUMINUM: "INS",
  ENCLOSURE: "CASE", SKIDBASE: "SKID",
};
const partKey = (c: Cell | undefined) => str(c).toUpperCase().replace(/[^A-Z]/g, "");

/** The panels' and meter boxes' Plan Tracker (one row per MO) from the engine's MB and LV plans: each part's stages
 *  (Cut = punching; a pressed part's Press; Bend; Weld, shown only; Paint), a stage the plan marks '-' standing where the stage before it
 *  does; the box where its slowest part stands; Done / Remaining as the plan counts them. */
export function lvTrackerRows(inp: TrackInputs, out: TrackOutput): LvTrackerRow[] {
  return (["MB", "LV"] as const).flatMap((line) => {
    const { P, rows, groups, heads } = planOrders(inp, out, line);
    const bands: { part: MbPart; at: number }[] = [];
    for (let c = P.doneFrom; c <= P.doneTo; c += 5) { const part = PART_OF[partKey(groups[c])]; if (part) bands.push({ part, at: c - P.doneFrom }); }
    const stageAt = (at: number, name: RegExp) => { for (let s = 0; s < 5; s++) if (name.test(str(heads[P.doneFrom + at + s]))) return s; return -1; };
    return rows.map(({ r, done, sum }): LvTrackerRow => {
      const required = n(r[P.qty]), product = orNull(r[P.product ?? -1]);
      const kind: MbKind | null = mbKindOfProduct(product);
      const partStates: MbPartState[] = bands.map(({ part, at }) => {
        let last = required; // a stage marked '-' stands where the one before it does (punching: the order)
        const at5 = [0, 1, 2, 3, 4].map((s) => { const c = done[at + s]; last = str(c) === "-" ? last : n(c); return last; });
        const per = kind ? partPerBox(part) : 1, pcs = (s: number) => (s < 0 ? 0 : at5[s] * per);
        const press = stageAt(at, /^Press/i), bend = stageAt(at, /^Bend/i);
        const weld = stageAt(at, /^Weld/i);
        const rest = { bend: pcs(bend >= 0 ? bend : press), ...(weld >= 0 ? { weld: pcs(weld) } : {}), paint: pcs(stageAt(at, /^Paint/i)), delivered: pcs(stageAt(at, /^Deliver/i)) };
        const state: LvState = press >= 0
          ? { required: required * per, punched: pcs(stageAt(at, /^Cut/i)), punch: pcs(press), ...rest }
          : { required: required * per, punch: pcs(stageAt(at, /^Cut/i)), ...rest };
        return { part, item: MB_PART_ITEM[part], state };
      });
      const state = mbBoxState(required, partStates, 0);
      const avg = partStates.length > 1 ? mbBoxAverage(required, partStates, 0) : undefined;
      const complete = n(sum[1]);
      return {
        mo: str(r[P.mo]), bom: str(r[6]) || str(r[P.fg]), soi: orNull(r[P.soi]), urgent: false, customer: null, product,
        family: line === "MB" ? "MB" : "", fgCode: orNull(r[P.fg]), secItem: orNull(r[7]), colorRal: null, ospEncloser: 0,
        remarks: null, materialsRemarks: null, state, ...(avg ? { avg } : {}), mbKind: kind, mbKindSet: null, parts: kind ? partStates : null, complete,
        remaining: typeof sum[2] === "number" ? sum[2] : Math.max(0, required - complete),
        achievement: typeof sum[3] === "number" ? sum[3] : required > 0 ? complete / required : null,
        status: required > 0 && complete >= required ? "closed" : "open", hold: NO_HOLD, priority: false,
        months: [monthName(r[1])].filter((m): m is string => !!m), planWeek: null,
      };
    });
  });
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

/** The day's attendance by line, off the engine's whole-day Daily Report (its ATTENDANCE tables). `recorded`: the day
 *  has its own row for the department (else the engine carried the last one, or it is the fixed forklift count). */
export function engineAttendance(inp: TrackInputs, out: TrackOutput, rd: number): { line: "TR" | "LV"; rows: EngineAttRow[] }[] {
  const day = (inp.att ?? []).filter((r) => r[0] === rd);
  const own = new Set(day.map((r) => lc(r[2]))), typed = new Set(day.filter((r) => r[9] === TYPED_NOTE).map((r) => lc(r[2])));
  const res: { line: "TR" | "LV"; rows: EngineAttRow[] }[] = [];
  for (const r of ((out.dr?.body ?? []) as Cell[][]).map((b) => b.slice(12))) {
    const head = str(r[1]);
    if (/^ATTENDANCE/.test(head)) { res.push({ line: /·\s*TR\b/.test(head) ? "TR" : "LV", rows: [] }); continue; }
    if (!res.length || head === "Department" || head === "Total" || typeof r[2] !== "number") continue;
    res[res.length - 1].rows.push({ dept: head, total: n(r[2]), present: n(r[3]), absent: n(r[4]), overtime: n(r[7]), recorded: own.has(lc(head)), typed: typed.has(lc(head)) });
  }
  return res.filter((g) => g.rows.length);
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
  for (const r of inp.att ?? []) {
    const d = ATT_ROSTER[lc(r[2])];
    if (typeof r[0] !== "number" || !d || !depts.has(d)) continue;
    const iso = isoOf(r[0]);
    let day = by.get(iso);
    if (!day) by.set(iso, (day = { dateISO: iso, day: 0, night: 0, absent: 0, overtime: 0, hours: 0, depts: new Set() }));
    const present = n(r[3]), overtime = n(r[7]);
    if (lc(r[1]) === "night") day.night += present; else day.day += present;
    day.absent += n(r[4]);
    day.overtime += overtime;
    day.hours = Math.round((day.hours + present * hrs.short + overtime * hrs.overtime) * 10) / 10;
    day.depts.add(d);
  }
  return by;
}

/** The days each old roster department has attendance on (the sheet's own rows), for the Shifts 30-day strip. */
export function attendanceDays(inp: TrackInputs): Map<string, Set<RosterDept>> {
  const by = new Map<string, Set<RosterDept>>();
  for (const r of inp.att ?? []) {
    const d = ATT_ROSTER[lc(r[2])];
    if (typeof r[0] !== "number" || !d) continue;
    const iso = isoOf(r[0]);
    by.set(iso, (by.get(iso) ?? new Set<RosterDept>()).add(d));
  }
  return by;
}
