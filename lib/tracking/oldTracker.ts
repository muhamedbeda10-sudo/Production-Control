// The old Plan Tracker's rows, filled from the tracking engine (Beda 09-12 15:29: "the old app, its look, order and
// speed, with the new logic inside"). The screens are the old ones (components/MasterTrackerTable.tsx,
// LvTrackerTable.tsx); their numbers are the engine's plan tabs (TX / MB / LV), so the Plan Tracker and every report
// screen show one count. Pure: the engine's inputs and result in, the old rows out.
import { ENG, type Cell, type TrackInputs, type TrackOutput } from "./engine";
import { ITEMS, type Item } from "@/lib/domain/constants";
import type { HoldView } from "@/lib/domain/hold";
import type { LvState } from "@/lib/domain/lv";
import { mbBoxState, mbKindOfProduct, partPerBox, MB_PART_ITEM, type MbKind, type MbPart, type MbPartState } from "@/lib/domain/meterBox";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import type { LvTrackerRow } from "@/lib/server/lvTracker";
import { LOG_SOURCE_PAPER, type LogRow } from "@/lib/domain/dailyLogView";
import type { ReportOrder } from "@/lib/domain/dailyReport";
import { monthEndISO } from "@/lib/domain/dates";
import type { RosterDept } from "@/lib/domain/shifts";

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
  const P = ENG.PLAN[line] as unknown as PlanCols, src = inp.plans[line] ?? [], po = out.plans?.[line] ?? {};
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

const lc = (c: Cell | undefined) => str(c).toLowerCase();
// The Log's TX component names as the old tracker's items
const TX_ITEM: Record<string, Item> = { core: "CF", "top cover": "TC", tank: "TN", "cable box": "CB", "mono box": "MB", "arrester bracket": "AR" };

/** Shot blasting to date (the run's day), per plan row and item: the Log's valid TX 'Shot Blasting' rows of whole
 *  components (a row with Parts # is pieces and makes no unit), put on the TX plan's orders of their FG (and BOM when
 *  the row names one): the MO the row names first, else oldest first in the plan's order among the orders not yet
 *  Finished, never past an order's quantity. The plan has no shot-blast column (the engine reports it per day only); this is its to-date figure. */
function shotBlastOf(inp: TrackInputs, out: TrackOutput, rows: { r: Cell[]; status: string }[], P: PlanCols, open: (row: number, it: Item) => number): Map<number, Partial<Record<Item, number>>> {
  const rd = typeof inp.rd === "number" ? inp.rd : Infinity, ij = (out.logIJ ?? []) as Cell[][];
  const got = new Map<number, Partial<Record<Item, number>>>();
  const give = (row: number, it: Item, q: number) => {
    const m = got.get(row) ?? {}, have = m[it] ?? 0, put = Math.min(q, Math.max(0, open(row, it) - have));
    if (put > 0) got.set(row, { ...m, [it]: have + put });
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
    for (const { k } of [...pinned, ...open]) if (left > 0) left = give(k, it, left);
  });
  return got;
}

/** The transformers' Plan Tracker (one row per MO) from the engine's TX plan. Fab = the plan's Cut (TX bending = cutting,
 *  D148); SHB = the Log's shot blasting to date (shotBlastOf; the core, never painted on the old tracker, also counts
 *  its plan Paint, the core's last plan stage); an order the plan marks Finished is closed (out of the open list). */
export function trTrackerRows(inp: TrackInputs, out: TrackOutput): MasterTrackerRow[] {
  const { P, rows } = planOrders(inp, out, "TX");
  const col = { month: 0, soi: P.soi, urgent: 4, customer: 5, fins: 15, sfm: 18, ral: 19, crc: 20 };
  const cellOf = (row: number, it: Item, s: number) => rows[row].done[TX_BAND.indexOf(it) * 5 + s];
  const shot = shotBlastOf(inp, out, rows, P, (row, it) => {
    const cells = [0, 1, 2, 3, 4].map((s) => str(cellOf(row, it, s)));
    return TX_BAND.includes(it) && !cells.includes("OSP") && !cells.every((c) => c === "-") ? n(rows[row].r[P.qty]) : 0;
  });
  return rows.map(({ r, done, sum, status }, row) => {
    const required = n(r[P.qty]);
    const items = {} as MasterTrackerRow["items"];
    for (const it of ITEMS) {
      const k = TX_BAND.indexOf(it), cell = (s: number) => done[k * 5 + s];
      const cells = [0, 1, 2, 3, 4].map(cell), osp = cells.some((c) => str(c) === "OSP");
      const eligible = k >= 0 && !cells.every((c) => str(c) === "-");
      const v = (s: number) => (osp ? 0 : n(cell(s)));
      const shp = shot.get(row)?.[it] ?? 0;
      items[it] = { cut: v(CUT), weld: v(WELD), paint: v(PAINT), shp: it === "CF" ? Math.max(shp, v(PAINT)) : shp, delivered: v(DELIVERY), osp: osp ? required : 0, excluded: false, eligible };
    }
    const need = ITEMS.filter((it) => items[it].eligible);
    const welded = need.length ? Math.min(required, ...need.map((it) => items[it].weld + items[it].osp)) : 0;
    const complete = n(sum[1]);
    return {
      mo: str(r[P.mo]), bom: str(r[P.bom ?? P.fg]), soi: orNull(r[col.soi]), customer: orNull(r[col.customer]),
      urgent: /^y/i.test(str(r[col.urgent])), kva: orNull(r[P.kva ?? -1]), rating: orNull(r[P.rating ?? -1]),
      fins: orNull(r[col.fins]), crcSize: orNull(r[col.crc]), colorRal: orNull(r[col.ral]), sfm: orNull(r[col.sfm]),
      required, items, welded, complete,
      remaining: typeof sum[2] === "number" ? sum[2] : Math.max(0, required - complete),
      achievement: typeof sum[3] === "number" ? sum[3] : required > 0 ? complete / required : null,
      status: status === "Finished" ? "closed" : "open", hold: NO_HOLD, priority: false,
      months: [monthName(r[col.month])].filter((m): m is string => !!m), planWeek: null, pendingQty: null,
    };
  });
}

// The MB / LV plans' part bands as the old tracker's parts (lib/domain/meterBox.ts)
const PART_OF: Record<string, MbPart> = {
  BODY: "BOX", MD: "DOOR", INDT: "ITD", INDB: "IBD", BOTT: "BTM", HNGCOV: "HNG", GLASS: "GLS", ALUMINUM: "INS",
  ENCLOSURE: "CASE", SKIDBASE: "SKID",
};
const partKey = (c: Cell | undefined) => str(c).toUpperCase().replace(/[^A-Z]/g, "");

/** The panels' and meter boxes' Plan Tracker (one row per MO) from the engine's MB and LV plans: each part's stages
 *  (Cut = punching; a pressed part's Press; Bend; Paint), a stage the plan marks '-' standing where the stage before it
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
        const rest = { bend: pcs(bend >= 0 ? bend : press), paint: pcs(stageAt(at, /^Paint/i)), delivered: pcs(stageAt(at, /^Deliver/i)) };
        const state: LvState = press >= 0
          ? { required: required * per, punched: pcs(stageAt(at, /^Cut/i)), punch: pcs(press), ...rest }
          : { required: required * per, punch: pcs(stageAt(at, /^Cut/i)), ...rest };
        return { part, item: MB_PART_ITEM[part], state };
      });
      const state = mbBoxState(required, partStates, 0);
      const complete = n(sum[1]);
      return {
        mo: str(r[P.mo]), bom: str(r[6]) || str(r[P.fg]), soi: orNull(r[P.soi]), urgent: false, customer: null, product,
        family: line === "MB" ? "MB" : "", fgCode: orNull(r[P.fg]), secItem: orNull(r[7]), colorRal: null, ospEncloser: 0,
        remarks: null, materialsRemarks: null, state, mbKind: kind, mbKindSet: null, parts: kind ? partStates : null, complete,
        remaining: typeof sum[2] === "number" ? sum[2] : Math.max(0, required - complete),
        achievement: typeof sum[3] === "number" ? sum[3] : required > 0 ? complete / required : null,
        status: required > 0 && complete >= required ? "closed" : "open", hold: NO_HOLD, priority: false,
        months: [monthName(r[1])].filter((m): m is string => !!m), planWeek: null,
      };
    });
  });
}

// ---------- the old Daily log screens (Entries, Report), filled from the engine (Beda 09-12 15:48) ----------

const TR_DEPT: Record<string, string> = { cutting: "Cut", welding: "Welding", "shot blasting": "ShotBlast", painting: "Painting", delivery: "Delivered" };
const LV_DEPT: Record<string, string> = { cutting: "Punching", punching: "Punching", pressing: "Pressing", bending: "Bending", painting: "Painting", delivery: "Delivered" };
const isoOfSerial = (s: number) => new Date(Date.UTC(1899, 11, 30) + s * 86_400_000).toISOString().slice(0, 10);

/** The Log's rows as the old Daily log lists them, newest first, split by line (TX = transformers; MB, USS, PSS = the
 *  panels): stage as the old department, the component as the old item, the paper's shift. Rows the engine flags (⚠)
 *  are listed too: the Log holds them. `max` keeps the newest. */
export function logEntries(inp: TrackInputs, out: TrackOutput, max: number): { TR: LogRow[]; LV: LogRow[] } {
  const ij = (out.logIJ ?? []) as Cell[][], res: { TR: LogRow[]; LV: LogRow[] } = { TR: [], LV: [] };
  (inp.log ?? []).forEach((r, i) => {
    if (typeof r[0] !== "number" || typeof r[6] !== "number") return;
    const lineOf = str(ij[i]?.[1]), stage = lc(r[2]);
    const lv = lineOf ? lineOf !== "TX" : /^(punching|pressing)$/.test(stage);
    const part = PART_OF[partKey(r[5])];
    const shift = str(r[1]).toLowerCase();
    res[lv ? "LV" : "TR"].push({
      id: i + 1, date: isoOfSerial(r[0]), dept: (lv ? LV_DEPT : TR_DEPT)[stage] ?? str(r[2]),
      bom: str(r[10]) || str(r[4]), bomRaw: null, mo: str(r[9]) || null,
      item: lv ? (part ? MB_PART_ITEM[part] : str(r[5])) : (TX_ITEM[lc(r[5])] ?? str(r[5])),
      qty: r[6], shift: shift === "day" || shift === "night" ? shift : null, source: LOG_SOURCE_PAPER, createdBy: null,
    });
  });
  for (const k of ["TR", "LV"] as const) res[k] = res[k].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, max);
  return res;
}

/** An order of the daily report as the engine counts it (lib/domain/dailyReport.ts ReportOrder, less the app's own
 *  Close-out and hold figures, which the server adds). */
export type EngineReportOrder = Omit<ReportOrder, "fg" | "onHold">;

/** The daily report's orders from three engine runs of the plans (Done to date = complete units): the day, the day
 *  before, and the day without its night papers. Made today = Done(day) − Done(day before); its day shift = Done by the
 *  day shift's end − Done(day before), the rest the night's. Listed: every order still open the day before, and any the
 *  day moved. Delayed as the engine's Delayed MOs (its due day is the plan day); planned today = the weekly sheet's
 *  units due that day (TX, as sets: the least of its components). */
export function engineReportOrders(inp: TrackInputs, runs: { day: TrackOutput; before: TrackOutput; dayEnd: TrackOutput }, rd: number): EngineReportOrder[] {
  const due = new Map<string, string | null>(); // every MO on the engine's Delayed MOs, with its due day when readable
  for (const r of ((runs.day.dl?.rows ?? []) as Cell[][])) {
    if (r[0] !== "D") continue;
    const mo = /"([^"]+)"\)$/.exec(str(r[1]))?.[1] ?? str(r[1]), d = /^(\d{2})-(\d{2})-(\d{4})$/.exec(str(r[7]));
    if (mo) due.set(lc(mo), d ? `${d[3]}-${d[2]}-${d[1]}` : null);
  }
  const week = new Map<string, { last: number; today: Map<string, number> }>();
  for (const w of inp.weekly ?? []) {
    const mo = lc(w[1]), day = w[4], q = w[6];
    if (!mo || typeof day !== "number") continue;
    const x = week.get(mo) ?? { last: day, today: new Map<string, number>() };
    x.last = Math.max(x.last, day);
    if (day === rd && typeof q === "number") x.today.set(str(w[5]), (x.today.get(str(w[5])) ?? 0) + q);
    week.set(mo, x);
  }
  const orders: EngineReportOrder[] = [];
  for (const line of ["TX", "MB", "LV"] as const) {
    const { P, rows } = planOrders(inp, runs.day, line);
    const doneOf = (o: TrackOutput) => ((o.plans?.[line]?.sum ?? []) as Cell[][]).map((s) => n(s?.[1]));
    const before = doneOf(runs.before), dayEnd = doneOf(runs.dayEnd);
    const statusBefore = ((runs.before.plans?.[line]?.status ?? []) as Cell[][]).map((s) => str(s?.[0]));
    // planOrders skips plan rows with no MO: map each kept row back to its plan row
    const src = inp.plans[line] ?? [];
    const at: number[] = [];
    for (let i = 0; i < Math.max(0, P.lastData - 3); i++) if (str((src[3 + i] ?? [])[P.mo])) at.push(i);
    rows.forEach(({ r, sum }, k) => {
      const i = at[k], made = n(sum[1]), madeToday = Math.max(0, made - before[i]);
      if (statusBefore[i] === "Finished" && madeToday === 0) return;
      const mo = str(r[P.mo]), w = week.get(lc(mo)), month = monthName(r[line === "TX" ? 0 : 1]);
      const plannedToday = line === "TX" && w && w.today.size ? Math.min(...w.today.values()) : null;
      orders.push({
        line: line === "TX" ? "TR" : "LV", mo, soi: orNull(r[P.soi]),
        product: line === "TX" ? str(r[P.bom ?? P.fg]) : str(r[P.product ?? -1]) || str(r[P.fg]), fgCode: orNull(r[P.fg]),
        orderQty: n(r[P.qty]), made, madeToday,
        madeDay: Math.max(0, dayEnd[i] - before[i]), madeNight: Math.max(0, made - dayEnd[i]),
        plannedToday, delayed: due.has(lc(mo)),
        lastPlanDay: due.get(lc(mo)) || (w ? isoOfSerial(w.last) : month ? monthEndISO(month) : null),
      });
    });
  }
  return orders;
}

// ---------- the old Shifts screen's attendance, from the engine (Beda 09-12 15:48) ----------

/** One department's day as the engine's Daily Report counts it (its carry and forklift rules applied). */
export interface EngineAttRow { dept: string; total: number; present: number; absent: number; overtime: number; recorded: boolean }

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
  const own = new Set((inp.att ?? []).filter((r) => r[0] === rd).map((r) => lc(r[2])));
  const res: { line: "TR" | "LV"; rows: EngineAttRow[] }[] = [];
  for (const r of ((out.dr?.body ?? []) as Cell[][]).map((b) => b.slice(12))) {
    const head = str(r[1]);
    if (/^ATTENDANCE/.test(head)) { res.push({ line: /·\s*TR\b/.test(head) ? "TR" : "LV", rows: [] }); continue; }
    if (!res.length || head === "Department" || head === "Total" || typeof r[2] !== "number") continue;
    res[res.length - 1].rows.push({ dept: head, total: n(r[2]), present: n(r[3]), absent: n(r[4]), overtime: n(r[7]), recorded: own.has(lc(head)) });
  }
  return res.filter((g) => g.rows.length);
}

/** The days each old roster department has attendance on (the sheet's own rows), for the Shifts 30-day strip. */
export function attendanceDays(inp: TrackInputs): Map<string, Set<RosterDept>> {
  const by = new Map<string, Set<RosterDept>>();
  for (const r of inp.att ?? []) {
    const d = ATT_ROSTER[lc(r[2])];
    if (typeof r[0] !== "number" || !d) continue;
    const iso = isoOfSerial(r[0]);
    by.set(iso, (by.get(iso) ?? new Set<RosterDept>()).add(d));
  }
  return by;
}
