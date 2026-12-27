// The Details tab (Beda 08-12 13:08 + card 13:39, D160; H5 S2, the grid goes to the Excel writer in S4).
// One block per plan row (TX, MB, LV), to date (pieces to date, as the plan tabs): the MO, its FG as one code, each component +
// stage of the plan (plan, done, left), the parts of a stage recorded by Parts # (pieces per unit, needed, done, left; the
// loose pieces given as on the Pieces tab, pcsGot) and every Log row on it: placed on it, a part row whose unit is not
// complete yet and goes to it, or a row that names the MO and counts nowhere. The plan tabs' MO and done cells and the
// MO cells of the report tabs link to these rows (detLink); TX Bending = Cutting: its parts are listed under Cutting.
import { N, blank, col, eq, isNum, lc, padRow, str, trimS, fmtInt, type Cell, type Grid } from "../values";
import { fmtDMY, monthLabel } from "../dates";
import { PLAN, STAGE_ORDER, type Line } from "../layout";
import { keyMark } from "./format";
import { numsOf, mapFor } from "../stages";
import { nextUnitMarks } from "../../../domain/rules/nextUnit";
import type { Routing } from "../../../domain/rules/routing";
import type { OrderStage, Order, PartsMap, Placed, PlanOut, CalcNum, PcsGot, LogView, ReportDay, OrderPart, OrderParts, OrderPartsComponent, OrderPartsStage } from "../types";

const DET_R0 = 4; // the first sheet row of the Details tab's blocks

export interface DetailsReportDeps extends LogView, ReportDay {
  calc: OrderStage[];
  fgBom: (o: Order) => string;
  legName: Record<string, string>;
  orders: Order[];
  pcsDone: (c: OrderStage, map: PartsMap, n: number, units: number, loose: number, END: number) => number;
  pcsGot: (END: number, F: CalcNum) => Record<string, PcsGot>;
  pendO: (Order | null)[];
  placedRow: (Placed | null)[];
  planOut: Record<Line, PlanOut>;
  pmap: Record<string, PartsMap>;
  /** plan tab | stage | component recorded by Parts # on some paper (the part-level buckets), lower case. */
  partStages: Record<string, true>;
  routing: Routing;
}

export function detailsReport(ctx: DetailsReportDeps) {
  const { RD, rdNum, fgBom, legName, log, logIJ, logX, orders, pcsDone, pcsGot, pendO, placedRow, planOut, pmap, calc, partStages, routing } = ctx;
  const END = rdNum ? RD * 2 + 1 : 1e12; // the last shift counted: the report day's night (ADR 0143)
  // the same blocks by name (#390: the Parts window), built in the same pass as the tab so the two never differ
  const parts: OrderParts[] = [];
  function detailsTab() {
    const W = 12, out: Grid = [], at: Record<string, number> = {}, ix: Record<string, { i: number; q: string | number }[]> = {};
    let last: number | null = null, fK = ''; // fK: hidden column M = MO key (the Excel Search and the MO card read them)
    function push(r: Cell[], c?: Cell) { out.push(padRow(r, W).concat([fK, c === undefined ? '' : c])); }
    function canC(v: Cell) { const s = lc(trimS(str(v))); return s === 'core frame' ? 'core' : s; }
    function addL(o: Order, i: number, q: string | number) { const k = o.key, a = (ix[k] = ix[k] || []); if (!a.some(function (x) { return x.i === i; })) a.push({ i: i, q: q }); }
    log.forEach(function (r, i) {
      if (!isNum(r.qty) || (rdNum && isNum(r.date) && r.date > RD)) return; // a later paper is not on the day's page (ADR 0143)
      if (isNum(r.date) && (last === null || r.date > last)) last = r.date;
      const g = placedRow[i], on = g && g.byOrder && g.byOrder.length;
      if (on) g!.byOrder!.forEach(function (x) { addL(x[0], i, x[1]); });
      if (pendO[i]) addL(pendO[i], i, 'unit not complete yet');
      if (!on && !pendO[i] && logX[i].order) addL(logX[i].order, i, '');
    });
    const cs: Record<string, OrderStage[]> = {}; calc.forEach(function (c) { (cs[c.order.key] = cs[c.order.key] || []).push(c); });
    const got = pcsGot(END, 'pcsToDate'); let nMO = 0;
    parts.length = 0;
    function cellOf(c: OrderStage): Cell { const P = PLAN[c.order.tab], g = planOut[c.order.tab].grid[c.order.rowIdx - 3]; return g ? g[(c.planCol as number) - P.doneFrom] : ''; }
    [['TX', 'TRANSFORMERS'], ['MB', 'METER BOXES'], ['LV', 'LV PANELS / USS']].forEach(function (ln) {
      const os = orders.filter(function (o) { return o.tab === ln[0] && cs[o.key]; }); if (!os.length) return;
      fK = '';
      if (out.length) push(['E']);
      push(['S', ln[1] + '  ·  ' + fmtInt(os.length) + ' MOs']);
      os.forEach(function (o) {
        nMO++; at[lc(o.key)] = DET_R0 + out.length; fK = lc(o.key);
        const mon = isNum(o.planMonth) ? monthLabel(o.planMonth) : str(o.planMonth);
        push(['M', o.mo || ('SOI ' + str(o.soi)), blank(o.soi) ? '' : 'SOI ' + str(o.soi), fgBom(o), mon, 'Plan qty ' + fmtInt(o.plannedQty), str(o.status), str(o.product)]); // H: kVA · rating (TX) / product (D202: the MO popup)
        const typed: OrderParts = { key: str(o.key), line: o.tab, mo: str(o.mo), soi: str(o.soi), fgBom: fgBom(o), bom: o.tab === 'TX' ? trimS(str(col(o.row, PLAN.TX.bom))) : '', month: mon, plannedQty: o.plannedQty, status: str(o.status), components: [], outside: [] };
        parts.push(typed);
        const comps: Record<string, OrderPartsComponent> = {};
        // a TR component its route finishes nowhere (not made here: Mono Frame, Drain Valve) is no part of the unit (Beda
        // 05-12, the MO's status reads it so): the tab keeps its rows, the Parts window shows it apart, information only (#871)
        const inUnit = function (c: OrderStage) { return o.tab !== 'TX' || routing.finishOf('TX', c.part) !== ''; };
        function stageOf(c: OrderStage, allDone: boolean): OrderPartsStage {
          const st: OrderPartsStage = { stage: allDone ? '' : str(c.stage), plan: c.qty, done: allDone ? c.qty : N(c.pcsToDate), left: allDone ? 0 : Math.max(c.qty - N(c.pcsToDate), 0), nextUnit: !allDone && N(c.pcsToDate) < c.qty ? Math.max(N(c.pcsToDate), 0) + 1 : null, parts: [], madeDay: N(c.todayDayShift), madeNight: N(c.todayNightShift) };
          if (!inUnit(c)) { // its last stage alone (Delivery: supplied per the MTR)
            const was = typed.outside.findIndex(function (x) { return eq(x.component, c.part); });
            const row = { component: str(c.part), stage: str(c.stage), plan: c.qty, done: N(c.pcsToDate) };
            if (was < 0) typed.outside.push(row); else typed.outside[was] = row;
            return st;
          }
          let comp = comps[lc(str(c.part))];
          if (!comp) typed.components.push(comp = comps[lc(str(c.part))] = { component: str(c.part), stages: [] });
          comp.stages.push(st);
          return st;
        }
        // a stage recorded by Parts # (TX cutting, and any stage of its line some paper records by Parts #)
        const byPartsOf = function (c: OrderStage) { return o.tab === 'TX' && eq(c.stage, 'Cutting') || partStages[lc(o.tab + '|' + str(c.stage) + '|' + str(c.part))] === true; };
        // a stage's parts off its map: the pieces each needs and has done to date (the engine's pcsDone)
        const partsOf = function (c: OrderStage, map: PartsMap, g: PcsGot | null | undefined, units: number): OrderPart[] {
          const required = new Set(numsOf({ map, stage: c.stage })), conv = !!(g && g.conv);
          return Object.keys(map).map(Number).sort(function (a, b) { return a - b; }).map(function (n) {
            const p = map[n].pcs, need = c.qty * p, l = g ? g.loose[n] || 0 : 0, d = pcsDone(c, map, n, units, l, END);
            return { no: conv ? null : n, name: conv ? str(c.part) : map[n].name || legName[lc(str(c.part) + '|' + n)] || '', key: required.has(n), perUnit: p, needed: need, done: d, left: need - d, next: null, missing: false, loose: l };
          });
        };
        push(['H', 'Component', 'Stage', 'Plan', 'Done', 'Left', 'Part #', 'Part  ·  KEY = makes the unit', 'Pcs / unit', 'Needed pcs', 'Done pcs', 'Left pcs']);
        // delivery is TX only (Beda 05-12, as the plan cells and the open work read it): no Delivery stage on an LV / MB order (#1198)
        const list = cs[o.key].filter(function (c) { const v = cellOf(c); return isNum(c.planCol) && isNum(c.qty) && v !== '-' && v !== 'OSP' && !(o.tab !== 'TX' && eq(c.stage, 'Delivery')); }), cOrd: string[] = [];
        list.forEach(function (c) { if (cOrd.indexOf(str(c.part)) < 0) cOrd.push(str(c.part)); });
        list.sort(function (a, b) { return cOrd.indexOf(str(a.part)) - cOrd.indexOf(str(b.part)) || STAGE_ORDER.indexOf(str(a.stage)) - STAGE_ORDER.indexOf(str(b.stage)); });
        const full: Record<string, boolean> = {}; cOrd.forEach(function (g) { const cg = list.filter(function (c) { return eq(c.part, g); }); full[lc(g)] = cg.length > 1 && cg.every(function (c) { return N(c.pcsToDate) >= c.qty && c.qty === cg[0].qty; }); });
        list.forEach(function (c) {
          const k = lc(o.key + '|' + str(c.part)), one = full[lc(str(c.part))];
          if (one && k in at) { // a component done at every stage: one row, the day's units kept per stage (#1141)
            at[lc(o.key + '|' + str(c.part) + '|' + str(c.stage))] = at[k];
            const all = comps[lc(str(c.part))]?.stages.find(function (x) { return x.stage === ''; });
            if (all) (all.madeAt = all.madeAt || []).push({ stage: str(c.stage), madeDay: N(c.todayDayShift), madeNight: N(c.todayNightShift) });
            return;
          }
          if (!(k in at)) at[k] = DET_R0 + out.length;
          at[lc(o.key + '|' + str(c.part) + '|' + str(c.stage))] = DET_R0 + out.length;
          if (one) {
            push(['C', str(c.part), 'All stages done', c.qty, c.qty, 0], canC(c.part));
            const all = stageOf(c, true);
            all.madeAt = [{ stage: str(c.stage), madeDay: N(c.todayDayShift), madeNight: N(c.todayNightShift) }];
            // its parts as made, the Parts window only (#1195: a BoM's part rows sum the MOs its component row sums)
            if (list.some(function (x) { return eq(x.part, c.part) && byPartsOf(x); })) {
              const map = mapFor(pmap, o.bom || o.design || o.fg, o.fg, o.line, c.part);
              if (map) all.parts = partsOf(c, map, null, c.qty);
            }
            return;
          }
          const done = N(c.pcsToDate), units = Math.min(done, c.qty);
          push(['C', str(c.part), str(c.stage), c.qty, done, Math.max(c.qty - done, 0)], canC(c.part));
          const st = stageOf(c, false);
          if (o.tab === 'TX' && eq(c.stage, 'Bending')) return; // TX Bending = Cutting (D148): the parts are under Cutting
          const g = got[lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part)];
          // a stage recorded by Parts # lists its whole map, the parts not started too (Beda 12-12, #474), and a stage the MO
          // finished too, as made (#1195: else a BoM's part rows at that stage leave the MO out); the tab keeps open stages only
          const tab = !!g || units < c.qty;
          const map = g ? g.map : (byPartsOf(c) ? mapFor(pmap, o.bom || o.design || o.fg, o.fg, o.line, c.part) : null);
          if (!map) return;
          st.parts = partsOf(c, map, g, units);
          if (tab) st.parts.forEach(function (part) {
            push(['D', '', '', '', '', '', part.no ?? '', part.no === null ? part.name : part.name + keyMark(map, part.no), part.perUnit, part.needed, part.done, part.left], canC(c.part));
          });
          // output only, no figure: the parts that hold the next whole unit back and the pieces short for it
          // (lib/domain/rules/nextUnit.ts, shared with the Parts window's BoM view)
          if (units < c.qty) {
            const marks = nextUnitMarks(st.parts.map(function (x) { return { key: x.key, perUnit: x.perUnit, done: x.done, units: units, plan: c.qty }; }));
            st.parts.forEach(function (x, i) { x.next = marks[i].next; x.missing = marks[i].missing; });
          }
        });
        const ls = (ix[o.key] || []).slice().sort(function (a, b) {
          const x = log[a.i], y = log[b.i]; return (N(x.date) - N(y.date)) || ((eq(x.shift, 'Night') ? 1 : 0) - (eq(y.shift, 'Night') ? 1 : 0)) || a.i - b.i;
        });
        if (ls.length) {
          push(['L', 'Date', 'Shift', 'Stage', 'Machine', 'Component', 'Parts #', 'Qty on paper', 'On this MO', 'Log row']); // no paper notes on the report (Beda 09-12 05:04)
          ls.forEach(function (x) {
            const r = log[x.i];
            push(['R', isNum(r.date) ? fmtDMY(r.date) : str(r.date), str(r.shift), r.press ? 'Pressing' : str(r.stage), str(r.machine), str(r.part), str(r.partsNo), r.qty,
              x.q === '' ? str(logIJ[x.i][2] || '') : x.q, x.i + 2], canC(r.part));
          });
        } else push(['N', 'No Log row on this MO yet']);
      });
    });
    const top = 'To date' + (last !== null ? ' (last record ' + fmtDMY(last) + ')' : '') + '   ·   ' + fmtInt(nMO) + ' MOs on the plans   ·   tap an MO or a number on a plan or report tab to come here';
    return { rows: out, at: at, top: top };
  }
  return { detailsTab, orderParts: function () { return parts; } };
}
