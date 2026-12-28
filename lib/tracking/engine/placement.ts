// Placement of the Log's records on the MOs (D133, D149): the sums per cut window, the allocation of each FG | stage | part
// over its MOs (MO pin, then BoM pin, then the FG oldest first), and why a record was not placed (H5 S2).
import type { LogView, Effect, CutKey, Cuts, OrderStage, Sums, SomeCuts, Route, Placed, Bucket, ReportDay } from "./types";
import { N, eq, isNum, str, addTo, lc, type Cell, fmtInt, sumIf } from "./values";
import type { NoOrderUnits } from "./result";
import { bomKey, moNo, pinSum } from "./stages";

export interface CutTallyOfDeps extends ReportDay {
  MS: number | null;
}

export function cutTallyOf(ctx: CutTallyOfDeps) {
  const { MS, RD, rdNum } = ctx;
  function tally(e: Effect, S: Cuts, pM: Cuts, pB: Cuts, pZ: Cuts) { // one row into the sums of every cut: a = all, b = before the report day, m = before its month, o = on it, d = on its day shift
    const key = str(e.fg) + '|' + str(e.stage) + '|' + str(e.part), pin = e.pinMO ? pM : (e.pinBOM ? pB : null), pk = (e.pinMO || e.pinBOM) + '|' + str(e.stage) + '|' + str(e.part);
    function add(f: CutKey) { addTo(S[f], key, e.qty); if (pin) { addTo(pin[f], pk, e.qty); addTo(pZ[f], key, e.qty); } }
    add('a');
    if (isNum(e.date) && rdNum) { if (e.date < RD) add('b'); if (e.date < MS!) add('m'); if (e.date === RD) { add('o'); if (eq(e.shift, 'Day')) add('d'); } }
  }
  return { tally };
}

export interface MoAllocationOfDeps {
  pinB: Cuts;
  pinM: Cuts;
  pinZ: Cuts;
  routeOf: (bk: string, part: Cell) => Route | null;
}

export function moAllocationOf(ctx: MoAllocationOfDeps) {
  const { pinB, pinM, pinZ, routeOf } = ctx;
  // Allocation per FG|stage|part, orders oldest first. A Log row that names an MO goes to that MO; what the MO does not need
  // goes to the other MOs of its BoM. A row that names a BoM goes to the MOs of that BoM. Neither ever lands on another
  // BoM (Beda 07-12 13:01): what is left stays 'not placed' for review. Only rows with the FG alone are spread over all
  // open orders of the FG, oldest first. Each MO is capped at what it still needs (J).
  function allocZ(list: OrderStage[], total: number, cuts: CutKey[], spill?: Sums | null, pmM?: SomeCuts, pmB?: SomeCuts, pmZ?: SomeCuts, capOf?: (c: OrderStage) => number) { // spill (optional): records the pinned qty that did not fit its own MO / BoM; capOf (optional): what an MO can still take
    const pinM_ = pmM || pinM, pinB_ = pmB || pinB, rem = list.map(capOf || function (c) { return c.needed; }), got = list.map(function () { return 0; });
    if (!list.length) return got;
    function give(j: number, amt: number) { const u = Math.min(amt, rem[j]); if (u <= 0) return 0; got[j] += u; rem[j] -= u; return u; }
    const sp = lc(str(list[0].stage) + '|' + str(list[0].part)), overB: Sums = {}; let free = total - pinSum(pmZ || pinZ, cuts, list[0].groupKey);
    list.forEach(function (c, j) {
      const p = pinSum(pinM_, cuts, lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part)); if (p <= 0) return;
      const over = p - give(j, p); if (over <= 0) return;
      if (spill) spill['MO:' + lc(c.moKey) + '|' + sp] = over;
      if (c.order.bom) overB[bomKey(c)] = (overB[bomKey(c)] || 0) + over; else free += over; // a line without BoMs (LV, MB): any MO of the FG
    });
    const leftB: Sums = {};
    list.forEach(function (c) {
      const bk = bomKey(c); if (!bk || bk in leftB) return;
      let amt = pinSum(pinB_, cuts, bk + '|' + str(c.stage) + '|' + str(c.part)) + (overB[bk] || 0);
      list.forEach(function (d, j) { if (amt > 0 && bomKey(d) === bk) amt -= give(j, amt); });
      leftB[bk] = amt;
    });
    Object.keys(leftB).forEach(function (bk) { // after every BoM took its own: a corrected paper BoM gives its rest to the listed MO(s)
      let amt = leftB[bk]; const rt = routeOf(bk, list[0].part);
      if (rt) list.forEach(function (d, j) { if (amt > 0 && rt!.mo[moNo(d)]) amt -= give(j, amt); });
      if (spill && amt > 0) spill['BOM:' + bk + '|' + sp] = amt;
    });
    free = Math.max(free, 0);
    list.forEach(function (c, j) { free -= give(j, free); });
    return got;
  }
  return { allocZ };
}

export interface DayEffectsOfDeps {
  pinBE: SomeCuts;
  pinME: SomeCuts;
  pinZE: SomeCuts;
  sLineAllE: Sums;
  sLineE: Sums;
  sOnDayE: Sums;
  sOnE: Sums;
}

export function dayEffectsOf(ctx: DayEffectsOfDeps) {
  const { pinBE, pinME, pinZE, sLineAllE, sLineE, sOnDayE, sOnE } = ctx;

  function addE(e: Pick<Effect, 'fg' | 'stage' | 'part' | 'line' | 'pinMO' | 'pinBOM'>, uAll: Cell, uDay: Cell, uNight: Cell) {
    const key = str(e.fg) + '|' + str(e.stage) + '|' + str(e.part), pin = e.pinMO ? pinME : (e.pinBOM ? pinBE : null), pk = (e.pinMO || e.pinBOM) + '|' + str(e.stage) + '|' + str(e.part);
    const lk = str(e.line) + '|' + str(e.stage) + '|' + str(e.part);
    addTo(sOnE, key, uAll); addTo(sOnDayE, key, uDay); if (pin) { addTo(pin.o!, pk, uAll); addTo(pin.d!, pk, uDay); addTo(pinZE.o!, key, uAll); addTo(pinZE.d!, key, uDay); }
    addTo(sLineAllE, lk, uAll); addTo(sLineE, lk + '|Day', uDay); addTo(sLineE, lk + '|Night', uNight);
  }
  return { addE };
}

export interface NotPlacedOfDeps extends Pick<LogView, 'log' | 'logX'> {
  byZ: Record<string, OrderStage[]>;
  placedRow: (Placed | null)[];
}

export function notPlacedOf(ctx: NotPlacedOfDeps) {
  const { byZ, log, logX, placedRow } = ctx;

  // Why a Log row's qty is on no MO: [qty not placed, text], or null when all of it is placed. One wording for the Check
  // column and the review list (Delayed MOs tab). Rows on finished orders stay flagged the same way (Beda 07-12 13:06).
  function notPlacedWhy(i: number): [number, string] | null {
    if (logX[i].noOrder) return null; // its check says so already: no order of its model to go on
    const r = log[i], x = logX[i], g = placedRow[i], un = g ? g.notPlaced : 0; if (!(un > 0)) return null;
    const list = byZ[lc(str(r.fg) + '|' + str(x.stage) + '|' + str(x.programs ? x.programs.parts[0] : r.part))] || [];
    if (!list.length) return [un, 'not placed: no MO of this FG has ' + str(r.part) + ' ' + lc(str(x.stage))];
    const own = x.pinMO ? list.filter(function (c) { return lc(c.moKey) === x.pinMO; }) : (x.pinBOM ? list.filter(function (c) { return bomKey(c) === x.pinBOM; }) : list);
    const bk = x.pinBOM || (own.length ? bomKey(own[0]) : ''), mine = x.pinMO && bk ? list.filter(function (c) { return bomKey(c) === bk; }) : own;
    const closed = mine.length && mine.every(function (c) { return c.needed <= 0; });
    const who = x.pinMO ? 'its MO' + (bk ? ' and the MOs of its BoM' : '') : (x.bom ? 'the MOs of ' + x.bom : 'the open MOs of this FG');
    return [un, fmtInt(un) + (g!.rows ? ' units' : ' of ' + fmtInt(r.qty)) + ' not placed: ' + (!mine.length ? 'no MO of ' + (x.bom || 'this BoM') + ' has this part'
      : who + (closed ? ' were already finished' : ' need less'))];
  }
  return { notPlacedWhy };
}

export interface CutSumsOfDeps extends ReportDay {
  doneIn: (b: Bucket, shift: string) => number;
  eff: Effect[];
  effBP: Effect[];
  pBucketList: string[];
  pBuckets: Record<string, Bucket>;
  routeOf: (bk: string, part: Cell) => Route | null;
  tally: (e: Effect, S: Cuts, pM: Cuts, pB: Cuts, pZ: Cuts) => void;
}

export function cutSumsOf(ctx: CutSumsOfDeps) {
  const { RD, doneIn, eff, effBP, pBucketList, pBuckets, rdNum, routeOf, tally } = ctx;
  const sBefore: Sums = {}, sBeforeM: Sums = {}, sOn: Sums = {}, sOnDay: Sums = {}, sAll: Sums = {}, pinM: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }, pinB: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} };
  const pinZ: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }; // all pinned qty (MO or BoM) per FG|stage|part: it never joins the free spread
  const { allocZ } = moAllocationOf({ pinB, pinM, pinZ, routeOf });
  eff.forEach(function (e) {
    tally(e, { a: sAll, b: sBefore, m: sBeforeM, o: sOn, d: sOnDay }, pinM, pinB, pinZ);
  });
  // A component the TX bending papers show was certainly cut (Beda's card 08-12 06:29, D152): the bending papers, summed
  // and placed on the MOs like any stage (cuts b / d / o / a / m), are a floor under Bending and so under Cutting on the
  // plan (the D136 rule). They are not production of a day: that stays the cutting paper's (D148, RULE 4).
  const bpS: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }, bpM: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }, bpB: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} }, bpZ: Cuts = { b: {}, d: {}, o: {}, a: {}, m: {} };
  effBP.forEach(function (e) { tally(e, bpS, bpM, bpB, bpZ); });
  // the same report-day sums with part-level work counted as the day's own units (whole-component rows as they are)
  const sOnE: Sums = {}, sOnDayE: Sums = {}, sLineE: Sums = {}, sLineAllE: Sums = {}, pinME: SomeCuts = { b: pinM.b, d: {}, o: {} }, pinBE: SomeCuts = { b: pinB.b, d: {}, o: {} }, pinZE: SomeCuts = { b: pinZ.b, d: {}, o: {} };
  const { addE } = dayEffectsOf({ pinBE, pinME, pinZE, sLineAllE, sLineE, sOnDayE, sOnE });
  const noOrder: Record<string, Record<string, NoOrderUnits>> = {}; // the report day's units of models with no order, per line | stage | part and BoM (ADR 0139)
  function addNoOrder(e: Pick<Effect, 'fg' | 'stage' | 'part' | 'line'>, day: Cell, night: Cell) {
    const k = lc(str(e.line) + '|' + str(e.stage) + '|' + str(e.part)), bom = str(e.fg), at = (noOrder[k] = noOrder[k] || {}), u = (at[lc(bom)] = at[lc(bom)] || { bom, day: 0, night: 0 });
    u.day += N(day); u.night += N(night);
  }
  if (rdNum) {
    eff.forEach(function (e) { if ((e.row === undefined && !e.programs) || e.date !== RD) return; const d = eq(e.shift, 'Day'); addE(e, e.qty, d ? e.qty : 0, d ? 0 : e.qty); if (e.noOrder) addNoOrder(e, d ? e.qty : 0, d ? 0 : e.qty); });
    pBucketList.forEach(function (bk) {
      const b = pBuckets[bk], a = doneIn(b, ''); if (!a) return;
      addE({ fg: b.fg, stage: b.stage, part: b.part, line: b.line, pinMO: b.pinMO, pinBOM: b.pinBOM }, a, doneIn(b, 'Day'), doneIn(b, 'Night'));
      if (b.noOrder) addNoOrder(b, doneIn(b, 'Day'), doneIn(b, 'Night'));
    });
  }
  function lineShift(l: string, s: string, p: string, shift: string) { // report-day units per line/stage/part/shift ; shift '*' = whole day
    return shift === '*' ? sumIf(sLineAllE, l + '|' + s + '|' + p) : sumIf(sLineE, l + '|' + s + '|' + p + '|' + shift);
  }
  /** The units of `lineShift` that are of models with no order on the plans, per BoM. */
  function noOrderUnits(l: string, s: string, p: string): NoOrderUnits[] { return Object.values(noOrder[lc(l + '|' + s + '|' + p)] || {}); }
  return { sBefore, sOnDay, sOn, allocZ, sAll, sOnDayE, pinME, pinBE, pinZE, sOnE, sBeforeM, bpS, bpM, bpB, bpZ, lineShift, noOrderUnits };
}
