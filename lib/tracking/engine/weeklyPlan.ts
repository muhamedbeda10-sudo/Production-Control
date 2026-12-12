// The weekly plan in force on the report day (D122): each MO's due day per component from its last oven day, balances
// carried from earlier weeks (written, or added by the app when the sheet forgot them, ADR 0048), Delayed when a due day
// has passed with the component not done (D118 for LV / MB: the end of the plan month) (H5 S2).
import { num0, blank, eq, isNum, lc, str, ceil, type Cell } from "./values";
import { workdayIntl, ymd } from "./dates";
import { moKey, weeklyBalance } from "./inputs/text";
import { weekBacklogOf } from "./weekBacklog";
import type { OrderStage, Order, WeekMO, WeekMissing, UnitField, ReportDay } from "./types";
import type { InputRecords, FgTransfer, MoFollowUp, WeeklyPlanLine } from "./inputs/tables";

export interface WeeklyPlanOfDeps extends ReportDay {
  I: InputRecords;
  calcByKey: Record<string, OrderStage[]>;
  compAch: (o: Order) => number;
  fgt: FgTransfer[];
  fgtOut: [Cell, Cell, string][];
  minifs: (key: Cell, stage: string, f: UnitField) => number;
  mof: MoFollowUp[];
  mofOut: [Cell, string][];
  orders: Order[];
  target: (line: Cell) => Cell | null;
  weekend: Cell;
}

/** The weekly plan's weeks (D122; the one rule, #276): every week number, each week's first oven day, and the week in
 *  force on the report day `rd` — the newest whose Saturday start is on or before it (the newest of all, rd null) —
 *  with its start. */
export function weeksInForce(weekly: readonly Pick<WeeklyPlanLine, "week" | "day">[], rd: number | null): { weeks: number[]; first: Record<number, number>; cur: number | null; curStart: number | null } {
  const first: Record<number, number> = {}, weeks = new Set<number>();
  let cur: number | null = null, curStart: number | null = null;
  weekly.forEach(function (r) {
    const w = r.week, d = r.day; if (!isNum(w)) return;
    weeks.add(w);
    if (isNum(d) && (first[w] === undefined || d < first[w])) first[w] = d;
  });
  Object.keys(first).forEach(function (k) { // a week starts on Saturday
    const w = +k, st = first[w] - (ymd(first[w])[3] + 1) % 7;
    if ((rd === null || st <= rd) && (cur === null || st > curStart! || (st === curStart && w > cur))) { cur = w; curStart = st; }
  });
  return { weeks: [...weeks], first, cur, curStart };
}

export function weeklyPlanOf(ctx: WeeklyPlanOfDeps) {
  const { I, RD, calcByKey, compAch, fgt, fgtOut, minifs, mof, mofOut, orders, rdNum, target, weekend } = ctx;
  // ---------- Weekly plan (Beda 07-12 11:22, D122): delay is read from the weekly sheet IN FORCE on the report day only (the
  // newest sheet whose week starts on or before it; WEEK 49 now). An MO is delayed only by that sheet: a balance it carries
  // from an earlier week (late already; due = its last oven day in the earlier sheets), or an oven day of that sheet that
  // passed with the component not delivered (paint done = delivery day). An MO that is not in that sheet is delayed only by
  // what earlier sheets dated and it has not made (the sheet forgot to carry it, ADR 0048).
  // Expected = its last oven day in that sheet. Monthly plan wins.
  const WCOMP: Record<string, string> = { CF: 'Core', TC: 'Top Cover', TN: 'Tank', CB: 'Cable Box' };
  const { first: wkFirst, cur: wkCur, curStart: wkCurStart } = weeksInForce(I.weekly, rdNum ? RD : null);
  const wkBy: Record<string, WeekMO> = {}, wkIn: Record<string, Cell[]> = {}, wkPrev: Record<string, number> = {};
  function wc(m: WeekMO, cc: string) { return (m.comp[cc] = m.comp[cc] || { due: null, bal: false, balDue: null, days: [] }); }
  I.weekly.forEach(function (r) {
    const w = r.week, mo = moKey(r.mo), d = r.day, c = str(r.component).toUpperCase(); if (!isNum(w) || mo === '' || wkCur === null) return;
    if (w !== wkCur && wkFirst[w] !== undefined && wkFirst[w] < wkCurStart!) { // the earlier sheets only date a balance
      if (isNum(d) && WCOMP[c]) { [mo + '|' + c, mo].forEach(function (k) { if (wkPrev[k] === undefined || d > wkPrev[k]) wkPrev[k] = d; }); }
      return;
    }
    if (w !== wkCur) return;
    wkIn[mo] = [r.mo, r.soi, r.bom, r.qty];
    const m: WeekMO = (wkBy[mo] = wkBy[mo] || { comp: {}, lastDay: null, mo: r.mo, soi: r.soi, bom: r.bom, lastQty: 0 });
    if (isNum(d) && WCOMP[c]) {
      const x = wc(m, c);
      if (x.due === null || d > x.due) x.due = d;
      x.days.push([d, num0(r.qty)]);
      if (m.lastDay === null || d > m.lastDay) m.lastDay = d;
      m.lastQty += num0(r.qty);
    } else if (!isNum(d)) {
      Object.keys(weeklyBalance(c, r.remark, num0(r.qty)) ?? {}).forEach(function (cc) { wc(m, cc).bal = true; });
    }
  });
  // required / made of a TX order's component: at Delivery, else Painting (Delivery not in the MO); made = delivered or painted
  function finishOf(o: Order, c: string) {
    let rd = 0, dl = 0, rp = 0, pt = 0;
    (calcByKey[lc(o.key)] || []).forEach(function (k) {
      if (!eq(k.part, WCOMP[c])) return;
      if (eq(k.stage, 'Delivery')) { rd += k.qty; dl += k.pcsDayEnd; } else if (eq(k.stage, 'Painting')) { rp += k.qty; pt += k.pcsDayEnd; }
    });
    return { req: rd || rp, made: Math.max(dl, pt) };
  }
  const txOf: Record<string, Order[]> = {}; // an MO's TX plan rows (two when it was carried to the next month)
  orders.forEach(function (o) { const k = moKey(o.mo); if (o.tab === 'TX' && k !== '') (txOf[k] = txOf[k] || []).push(o); });
  function moFinish(mo: string, c: string) {
    return (txOf[mo] || []).reduce(function (t, o) { const f = finishOf(o, c); return { req: t.req + f.req, made: t.made + f.made }; }, { req: 0, made: 0 });
  }
  // what earlier sheets dated and the sheet in force does not carry is its balance too (ADR 0048)
  if (wkCur !== null) weekBacklogOf(I.weekly, wkCur, function (mo, c) { return moFinish(mo, c).made; }, function (mo, c) { return txOf[mo] ? moFinish(mo, c).req : null; }).forEach(function (b) {
    const k = moKey(b.mo), m: WeekMO = (wkBy[k] = wkBy[k] || { comp: {}, lastDay: null, mo: b.mo, soi: b.soi, bom: b.bom, lastQty: 0 });
    wc(m, b.component).bal = true;
  });
  Object.keys(wkBy).forEach(function (mo) { // a balance was due in the earlier week it comes from
    const m = wkBy[mo];
    Object.keys(m.comp).forEach(function (c) {
      const x = m.comp[c]; if (!x.bal) return;
      let pd = wkPrev[mo + '|' + c]; if (pd === undefined) pd = wkPrev[mo]; if (pd === undefined) pd = wkCurStart! - 1;
      x.balDue = pd; if (x.due === null) x.due = pd; // a component with oven days in this sheet keeps its last one as Expected
    });
  });
  const wkUsed: Record<string, 1> = {};
  orders.forEach(function (o) {
    o.week = null; if (o.tab !== 'TX') return;
    const m = wkBy[moKey(o.mo)]; if (!m) return;
    wkUsed[moKey(o.mo)] = 1;
    let due: number|null = null, lateDue: number|null = null, short = false;
    Object.keys(m.comp).forEach(function (c) {
      const x = m.comp[c]; if (x.due === null) return;
      if (due === null || x.due > due) due = x.due;
      // late = something of it was due before the report day (the balance, or an oven day that passed) and what is still
      // to supply is more than the quantity of the oven days still to come in this sheet
      const { req, made } = finishOf(o, c); let ahead = 0, since = x.bal ? x.balDue : null;
      x.days.forEach(function (dq) { if (rdNum && dq[0] >= RD) ahead += dq[1]; else if (since === null || dq[0] < since) since = dq[0]; });
      if (!rdNum && since === null) since = x.due;
      if (req > 0 && since !== null && (!rdNum || since < RD) && req - made > ahead) { short = true; if (lateDue === null || since < lateDue) lateDue = since; }
    });
    if (lateDue !== null) due = lateDue; // late since the first component that missed its day
    o.week = { due: due, w0: wkCur, last: wkCur, lastDay: m.lastDay, short: short };
    if (due !== null) o.dueDate = due;
  });
  const wkMissing: WeekMissing[] = []; // MOs in the newest weekly sheet that are not in the monthly plan: listed, not counted
  const txMO: Record<string, 1> = {}; orders.forEach(function (o) { if (o.tab === 'TX') txMO[moKey(o.mo)] = 1; });
  Object.keys(wkIn).forEach(function (k) { if (!txMO[k]) { const x = wkIn[k]; wkMissing.push({ mo: x[0], soi: x[1], bom: x[2], last: wkCur, lastQty: x[3] }); } });
  const moSeen: Record<string, 1> = {}; // the same MO written on two plan rows (carried to the next month) is delayed once, on its first row (Beda 07-12 11:28)
  orders.forEach(function (o) {
    let bd = 0, fgtToday = false, mofToday = false;
    const mk0 = blank(o.mo) ? '' : o.tab + '|' + moKey(o.mo), dupMO = mk0 !== '' && moSeen[mk0] === 1; // set below, only when this row is Delayed
    fgt.forEach(function (r, i) {
      if (!eq(r.moKey, o.moKey) || o.moKey === '') return;
      const A = r.date;
      if (rdNum && isNum(A) && A <= RD && fgtOut[i][2] === '✓') bd += num0(r.qty);
      if (rdNum && isNum(A) && A === RD) fgtToday = true;
    });
    o.fgTransferred = bd; o.fgToTransfer = Math.max(0, o.plannedQty - bd);
    function latest(ci: 'delayReason' | 'action' | 'expectedDelivery') {
      let best: [number, Cell] | null = null;
      mof.forEach(function (r, i) {
        const A = r.date;
        if (o.moKey === '' || !eq(r.moKey, o.moKey) || !(rdNum && isNum(A) && A <= RD) || blank(r[ci]) || mofOut[i][1] !== '✓') return;
        if (best === null || A >= best[0]) best = [A, r[ci]]; // same date: the later row wins
      });
      return best === null ? '' : best[1];
    }
    o.delayReason = o.moKey === '' ? '' : latest('delayReason'); o.recoveryAction = o.moKey === '' ? '' : latest('action'); o.expectedTyped = o.moKey === '' ? '' : latest('expectedDelivery');
    mof.forEach(function (r) { const A = r.date; if (o.moKey !== '' && eq(r.moKey, o.moKey) && rdNum && isNum(A) && A === RD) mofToday = true; });
    // Delayed only when the weekly plan says so (Beda 07-12 09:24 / 11:22): TX = the weekly sheet in force (above); an MO that is
    // not in it is never delayed; LV / MB = their plan's month (end of month).
    const late = o.tab === 'TX' ? !!(o.week && rdNum && isNum(o.week.due) && RD > o.week.due && o.week.short) : (isNum(o.dueDate) && rdNum && RD > o.dueDate && o.done < o.plannedQty);
    const doneAll = o.tab === 'TX' ? minifs(o.key, 'Delivery', 'unitsDayEnd') >= o.plannedQty : o.done >= o.plannedQty; // Beda 05-12 14:17: supplied (TX) / fully made (LV, MB) = finished
    o.status = o.plannedQty === 0 ? '' : ((o.fgToTransfer === 0 || doneAll) ? 'Completed' : ((late && !dupMO && o.planStatus !== 'Finished') ? 'Delayed' : 'In Progress'));
    if (o.status === 'Delayed' && mk0 !== '') moSeen[mk0] = 1;
    const bg = o.plannedQty === 0 ? '' : compAch(o);
    o.achievement = bg;
    o.achievementWeight = bg === '' ? 0 : bg * o.plannedQty; // for a line's achievement (qty-weighted average of its MOs)
    o.achievementGap = bg === '' ? '' : 1 - bg;
    o.remaining = Math.max(0, o.plannedQty - o.done);
    o.activeOnDay = o.finishedOnDay > 0 || (isNum(o.deliveredOnDay) && o.deliveredOnDay > 0) || fgtToday || mofToday;
    o.showOpen = o.plannedQty > 0 && (o.activeOnDay || (o.status !== 'Completed' && o.planStatus !== 'Finished'));
  });
  orders.forEach(function (o) {
    if (o.status !== 'Delayed') { o.expectedDelivery = ''; return; }
    if (isNum(o.expectedTyped)) { o.expectedDelivery = o.expectedTyped; return; }
    if (o.week && isNum(o.week.lastDay) && rdNum && o.week.lastDay >= RD) { o.expectedDelivery = o.week.lastDay; return; } // newest weekly sheet
    let q = 0; orders.forEach(function (p) { if (eq(p.lineLabel, o.lineLabel) && p.rank <= o.rank && !eq(p.status, 'Completed')) q += p.remaining; });
    const t = target(o.lineLabel);
    o.expectedDelivery = (t === null || !isNum(t) || t === 0 || !rdNum) ? '' : workdayIntl(RD, ceil(q / t), weekend);
  });
  return { wkCur, wkCurStart, WCOMP };
}
