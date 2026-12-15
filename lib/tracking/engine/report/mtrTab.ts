// The MTR tab of the report: what was supplied to Industrial Area 2 on the day, the weekly plan against the supply, and the
// MTR lines to review (H5 S2; the grids go to the Excel writer in S4).
import { N, num0, blank, eq, isNum, lc, stableSort, str, trimS, fmtInt, type Cell, type Grid } from "../values";
import { WEEKDAY_SHORT as DWD } from "../../../domain/rules/calendar";
import { fmtDM, fmtDMY, pad2, ymd } from "../dates";
import { TRACK_START } from "../layout";
import { type InputRecords, type WeeklyPlanLine } from "../inputs/tables";
import { balParse } from "../inputs/text";
import { msnBom, type MtrCounted, type MtrItems } from "../mtr";
import { bandPQ, bandRows } from "../report/format";
import type { Order, TrackInputs, Sums, MtrReview, WeekSlot, WeekMORow, ReportDay } from "../types";
import type { MtrWeek, MtrWeekRow } from "../result";

// RULE 3 review block (same idea as FOR REVIEW on the Delayed MOs tab): the supply lines to the report day whose model
// (MSN) is not a BoM of their project, newest first, and the supply over what the MOs of a model need

export interface MtrReportDeps extends ReportDay {
  I: InputRecords;
  MTR_NAME: Record<string, string>;
  MTR_REV_MAX: number;
  REV_FROM: number | null;
  SHOW_REVIEW: boolean;
  SOI_NAME: Record<string, string>;
  WCOMP: Record<string, string>;
  bomName: Record<string, string>;
  findMO: (v: unknown) => Order | null | undefined;
  inp: TrackInputs;
  /** The MTR lines in component units (mtrCounted, ADR 0108), and the item map. */
  mtr: { lines: MtrCounted[] };
  mtrItems: MtrItems;
  mtrOver: { aa: string; bom: string; q: number; }[];
  mtrRev: MtrReview[];
  orders: Order[];
  soiBoms: Record<string, string[]>;
  wkCur: number | null;
  wkCurStart: number | null;
}

export function mtrReport(ctx: MtrReportDeps) {
  const { I, MTR_NAME, MTR_REV_MAX, RD, SHOW_REVIEW, SOI_NAME, WCOMP, bomName, findMO, inp, mtr, mtrItems, mtrOver, mtrRev, orders, rdNum, soiBoms, wkCur, wkCurStart, REV_FROM } = ctx;

  let weekOut: MtrWeek | null = null; // the week table by name (the production report's, #802), made with the tab
  function mtrTab() { // own report tab (Beda 05-12 16:56): first row of a project P, other rows Q, total Z
    const sec = mtrSection();
    let rows: Grid = sec.slice(1).map(function (r) { return r[0] === 'A' ? ([r[1] ? 'P' : 'Q'] as Cell[]).concat(r.slice(1)) : r; });
    // summary cards on top (Beda 05-12 18:46): total pieces, MTRs, then pieces per product; 2 rows x 9 cards over B:J (K1 label, K2 value; Beda 07-12 13:34: one card per column, all the same width)
    const byP: Sums = {}, nameP: Record<string, string> = {}, ms: Record<string, 1> = {};
    let tq = 0;
    if (rdNum) I.mtr.forEach(function (m) {
      const q7 = m.qty; if (!eq(m.date, RD) || !isNum(q7)) return;
      const nm = trimS(m.item), k = lc(nm); if (!k) return;
      if (!nameP[k]) nameP[k] = nm.toLowerCase().replace(/(^|[\s&\/-])([a-z])/g, function (x: string, a: string, b: string) { return a + b.toUpperCase(); });
      byP[k] = (byP[k] || 0) + q7; tq += q7; ms[str(m.mtrNo)] = 1;
    });
    // the week's gap card (Beda 15-12, #792): the Total gap of WEEK nn PLAN vs SUPPLIED below, red on the sheet (the
    // template's MTR conditional format reads a card labelled 'Gap'); none without a weekly sheet for the day
    const week = mtrPlanVsSupplied();
    weekOut = week.typed;
    const gapCard: Cell[][] = week.gap === null ? [] : [['Gap · W' + wkCur, week.gap]];
    let cards: Cell[][] = ([['Pieces supplied', tq], ['MTRs', Object.keys(ms).length]] as Cell[][]).concat(gapCard, stableSort(Object.keys(byP).map(function (k) { const j = ['core frame', 'top cover', 'tank', 'cable box', 'mono box', 'arrester bracket', 'fins'].indexOf(k); return [nameP[k], byP[k], j < 0 ? 99 : j] as Cell[]; }), [[2, true], [1, false], [0, true]]).map(function (x) { return x.slice(0, 2); }));
    if (cards.length > 18) { const oth = cards.slice(17).reduce(function (a, c) { return a + N(c[1]); }, 0); cards = cards.slice(0, 17).concat([['Other', oth]]); }
    const K: Grid = [];
    [0, 9].forEach(function (o) { const c = cards.slice(o, o + 9); K.push((['K1'] as Cell[]).concat(c.map(function (x) { return x[0]; })), (['K2'] as Cell[]).concat(c.map(function (x) { return x[1]; })), ['E']); });
    let soiPrev: string; // weekly plan vs supplied: one shade per project
    const zs = rows.filter(function (r) { return r[0] === 'Z' && /projects/.test(str(r[1])); }), z = zs[zs.length - 1]; // the total of the supplied list
    rows = K.concat(bandRows(week.grid, function (r) { if (r[0] !== 'G') return undefined; const k = r[1] + '|' + r[2] + '|' + r[3], nw = k !== soiPrev; soiPrev = k; return nw; }), bandRows(rows, bandPQ), SHOW_REVIEW ? mtrReview() : []);
    return { top: z ? z.slice(1, 5).join('   ·   ') + ' pieces supplied' : 'MTR sheet not linked yet', rows: rows };
  }
  // Weekly plan vs supplied (Beda 06-12 13:36, rebuilt 07-12 11:23, D123): the weekly sheet in force on the report day (W49),
  // from its Saturday to the report day, per project + component: due by the day = the balance it carries from earlier
  // weeks + its oven days up to the report day (oven day = the day the component is supplied), against the MTR lines of
  // the same days. Only plan components count (MTR items mapped in the library's MTR items); accessories stay in the supplied list
  // below. A line on several projects ('S1 & S2') fills them in order. Supplied but not in the sheet = 'Not in W49'.
  // Returns the grid and its Total gap (null: no weekly sheet for the day, the MTR tab's gap card leaves it out).
  function mtrPlanVsSupplied(): { grid: Grid; gap: number | null; typed: MtrWeek | null } {
    const WC = WCOMP, CN = SOI_NAME, WG: Record<string, 1> = { core: 1, 'top cover': 1, tank: 1, 'cable box': 1 };
    if (!rdNum) return { grid: [], gap: null, typed: null };
    if (wkCur === null) return { grid: [['S', 'WEEKLY PLAN vs SUPPLIED   ·   no weekly sheet for this day'], ['E']], gap: null, typed: null };
    // RULE 3: one row per project + BoM + component, and a supply line counts on the row of its model (MSN)
    const plan: Record<string, WeekSlot> = {}, keys: string[] = [], bySG: Record<string, WeekSlot[]> = {}, wkBoms: Record<string, string[]> = {};
    function slot(r: WeeklyPlanLine, g: string): WeekSlot {
      const soi = trimS(r.soi), po = findMO(r.mo), bom = po && po.bom ? po.bom : trimS(r.bom); // the monthly plan's BoM wins over the weekly sheet's (source priority, Beda 05-12), as in mtrFill
      const k = lc(soi + '|' + g + '|' + bom); let x = plan[k];
      if (!x) {
        x = plan[k] = { soi: soi, g: g, mo: [], bom: [bom], q: 0, later: 0, got: 0, days: [], bal: [] }; keys.push(k);
        (bySG[lc(soi + '|' + g)] = bySG[lc(soi + '|' + g)] || []).push(x);
        const wb = (wkBoms[lc(soi)] = wkBoms[lc(soi)] || []); if (wb.indexOf(lc(bom)) < 0) wb.push(lc(bom));
      }
      if (x.mo.indexOf(str(r.mo)) < 0) x.mo.push(str(r.mo));
      return x;
    }
    function slotsOf(soi: string, g: Cell, msn: Cell): WeekSlot[] { // the rows a supply line of this project may fill: its model's row, else the project's rows in order
      const all = bySG[lc(soi + '|' + g)] || [], mb = msnBom(msn, soiBoms[lc(soi)] || wkBoms[lc(soi)]); // the same BoM the plan cells count the line on
      return mb.bom ? all.filter(function (x) { return lc(x.bom[0]) === mb.bom; }) : all;
    }
    I.weekly.forEach(function (r) {
      if (r.week !== wkCur || !trimS(r.soi)) return;
      const c = str(r.component).toUpperCase(), d = r.day, q = num0(r.qty);
      if (isNum(d) && WC[c]) {
        const x = slot(r, WC[c]);
        if (d <= RD) x.q += q; else x.later += q;
        if (x.days.indexOf(d) < 0) x.days.push(d);
      } else if (!isNum(d)) {
        const bp = balParse(r.remark, q); if (!bp) return;
        Object.keys(bp.comp).forEach(function (cc) { const y = slot(r, WC[cc]); y.q += bp.comp[cc]; if (bp.from && y.bal.indexOf(bp.from) < 0) y.bal.push(bp.from); });
      }
    });
    const extra: Record<string, { soi: string; g: string; bom: string; q: number }> = {}, ekeys: string[] = [];
    mtr.lines.forEach(function (l) {
      const m = l.m, md = m.date, q7 = m.qty; if (!isNum(md) || md < wkCurStart! || md > RD || !isNum(q7)) return;
      const g = l.part; if (g === undefined || !WG[lc(str(g))]) return; // the weekly plan has CF / TC / TN / CB only
      let left = q7;
      const soi0 = trimS(m.soi);
      let xs: WeekSlot[] = []; (bySG[lc(soi0 + '|' + g)] ? [soi0] : soi0.split(/\s*[&,\/]\s*/)).forEach(function (z) { xs = xs.concat(slotsOf(trimS(z), g, m.msn)); });
      xs.forEach(function (x) { if (left <= 0) return; const t = Math.min(left, Math.max(0, x.q - x.got)); x.got += t; left -= t; });
      if (left > 0) { // over what is due by the day, or not in the sheet: on the first project that has it, else as written
        const x0 = xs[0];
        if (x0) { x0.got += left; return; }
        const k = lc(soi0 + '|' + g); if (!extra[k]) { extra[k] = { soi: soi0, g: str(g), bom: trimS(m.msn), q: 0 }; ekeys.push(k); } extra[k].q += left;
      }
    });
    // One row per MO (Beda 09-12 05:06, card: 'a row per MO, the products as columns'): SOI | MO | BOM | supplied / due per
    // product (Core Frame, Top Cover, Tank, Cable Box) | gap | status | days due in the week; MOs behind first (largest gap)
    const WGC = ['Core', 'Top Cover', 'Tank', 'Cable Box'], mos: Record<string, WeekMORow> = {}, mkeys: string[] = [];
    keys.forEach(function (k) {
      const x = plan[k]; if (!(x.q > 0 || x.got > 0)) return;
      const mk = lc(x.soi + '|' + x.bom[0]);
      let m = mos[mk];
      if (!m) { m = mos[mk] = { soi: x.soi, mo: [], bom: x.bom[0], c: {}, q: 0, got: 0, days: [], bal: [] }; mkeys.push(mk); }
      x.mo.forEach(function (v) { if (m.mo.indexOf(v) < 0) m.mo.push(v); });
      const c = m.c[x.g] = m.c[x.g] || { q: 0, got: 0 }; c.q += x.q; c.got += x.got; m.q += x.q; m.got += x.got;
      x.days.forEach(function (d) { if (m.days.indexOf(d) < 0) m.days.push(d); }); x.bal.forEach(function (b) { if (m.bal.indexOf(b) < 0) m.bal.push(b); });
    });
    ekeys.forEach(function (k) {
      const x = extra[k], mk = lc(x.soi + '|' + x.bom + '|x');
      let m = mos[mk];
      if (!m) { m = mos[mk] = { soi: x.soi, mo: [], bom: x.bom, c: {}, q: 0, got: 0, days: [], bal: [], extra: true }; mkeys.push(mk); }
      const c = m.c[x.g] = m.c[x.g] || { q: 0, got: 0 }; c.got += x.q; m.got += x.q;
    });
    const tc: Record<string, { q: number; got: number }> = {}, rowsG: [Cell[], number, string, string, MtrWeekRow][] = [];
    let tp = 0, ts = 0, tg = 0, nBehind = 0;
    mkeys.forEach(function (mk) {
      const m = mos[mk], short = m.extra ? false : WGC.some(function (g) { const c = m.c[g]; return c && c.got < c.q; });
      const st = m.extra ? 'Not in W' + wkCur : m.q === 0 ? 'Early' : !m.got ? 'Not supplied' : short ? 'Short' : m.got > m.q ? 'More than planned' : 'On plan';
      if (st === 'Not supplied' || st === 'Short') nBehind++;
      // gap: what the MO still misses (a product supplied over its due does not cover another one), else what is over
      const miss = WGC.reduce(function (t, g) { const c = m.c[g]; return t + (c ? Math.max(0, c.q - c.got) : 0); }, 0), gap = miss ? -miss : m.got - m.q;
      tp += m.q; ts += m.got; tg += gap;
      const cells = WGC.map(function (g) { const c = m.c[g]; if (!c) return ''; const t = tc[g] = tc[g] || { q: 0, got: 0 }; t.q += c.q; t.got += c.got; return fmtInt(c.got) + ' / ' + fmtInt(c.q); });
      const inw = (m.bal.length ? ['Balance from ' + m.bal.join(', ')] : []).concat(m.days.length ? [m.days.sort(function (p: number, q: number) { return p - q; }).map(function (d: number) { return DWD[ymd(d)[3]] + ' ' + pad2(ymd(d)[2]); }).join(', ')] : []).join('  ·  ');
      const mo = m.mo[0] ? m.mo[0] + (m.mo.length > 1 ? '  +' + (m.mo.length - 1) : '') : '';
      const typed: MtrWeekRow = { soi: m.soi, mo, mos: m.mo.length, bom: m.bom, due: m.q, supplied: m.got, gap, status: st, dueIn: inw,
        comps: WGC.filter(function (g) { return m.c[g]; }).map(function (g) { return { component: g, label: CN[g] || g, due: m.c[g].q, supplied: m.c[g].got }; }) };
      rowsG.push([(['G', m.soi, mo, m.bom] as Cell[]).concat(cells, [gap, st, inw]), gap, m.soi, m.bom, typed]);
    });
    const out: Grid = [['S', 'WEEK ' + wkCur + ' PLAN vs SUPPLIED   ·   ' + fmtDM(wkCurStart!) + ' to ' + fmtDM(RD) + '   ·   ' + fmtInt(mkeys.length) + ' MOs   ·   ' + fmtInt(nBehind) + ' behind   ·   due ' + fmtInt(tp) + '   ·   supplied ' + fmtInt(ts) + '   ·   gap ' + fmtInt(tg)],
      (['H', 'SOI (project)', 'MO', 'BOM'] as Cell[]).concat(WGC.map(function (g) { return (CN[g] || g) + '  (supplied / due)'; }), ['Gap', 'Status', 'Due in W' + wkCur])];
    const sorted = stableSort(rowsG, [[1, true], [2, true], [3, true]]);
    sorted.forEach(function (a) { out.push(a[0]); });
    out.push((['Z', 'Total', '', ''] as Cell[]).concat(WGC.map(function (g) { const t = tc[g]; return t ? fmtInt(t.got) + ' / ' + fmtInt(t.q) : ''; }), [tg, '', '']));
    out.push(['E']);
    const iso = function (d: number) { const a = ymd(d); return a[0] + '-' + pad2(a[1] + 1) + '-' + pad2(a[2]); };
    return { grid: out, gap: tg, typed: { week: wkCur, from: iso(wkCurStart!), to: iso(RD), gap: tg, rows: sorted.map(function (a) { return a[4]; }) } };
  } // product names as on the MTR tab's tiles
  function mtrReview() {
    const lines = stableSort(mtrRev.map(function (x) { return [x, x.d, x.soi] as const; }), [[1, false], [2, true]]).map(function (a) { return a[0]; });
    const over = mtrOver.map(function (x): Cell[] { const p = x.aa.split('|'); return ['R', p[0], '', MTR_NAME[p[1]] || p[1], x.q, '', x.bom ? bomName[x.bom] || x.bom : '', 'not counted', '', 'no MO in the plan needs it']; });
    if (!lines.length && !over.length) return [] as Grid;
    // short texts: in the Excel file a title cannot spill over its neighbours (xlFit_), so the counts come first
    const out: Grid = [['E'], ['S', 'FOR REVIEW  ·  MODEL ON MTR'],
      ['N', lines.length + ' line' + (lines.length === 1 ? '' : 's') + '  ·  ' + over.length + ' over need   ·   MTR lines ' + fmtDM(REV_FROM!) + ' to ' + fmtDM(RD) + ' whose model (MSN) is not a BoM of their project, and supply since ' + fmtDM(TRACK_START) + ' that no MO in the plan needs'],
      ['H', 'SOI (project)', 'MTR #', 'Product', 'Qty', 'Date', 'MSN on the line', 'Counted on', '', 'Why']];
    lines.slice(0, MTR_REV_MAX).forEach(function (x) {
      out.push(['R', x.soi, x.mtr, MTR_NAME[x.part] || x.part, x.q, fmtDMY(x.d), x.msn, x.bom ? bomName[x.bom] || x.bom : 'project MOs in order', '',
        x.flag === 'typo' ? 'MSN one character off' : (x.bom ? 'MSN not in plan · only BoM' : (x.msn ? 'MSN not in plan · MO order' : 'no MSN on the line · MO order'))]);
    });
    if (lines.length > MTR_REV_MAX) out.push(['N', '… ' + (lines.length - MTR_REV_MAX) + ' older lines']);
    return out.concat(over);
  }
  function mtrSection() { // MTRs supplied to Industrial Area 2 on the report date, by project (SOI), every detail of the MTR sheet (Beda 05-12)
    const out: Grid = [['S', 'SUPPLIED TO INDUSTRIAL AREA 2'],
      // MTR status as the sheet writes it (Beda 14-12: Ready = dispatched from us, Done = received there; was shown 'Closed')
      ['H', 'SOI (project)', 'MTR #', 'Product', 'Qty', 'MTR status', 'MSN / design', 'MO', 'Product code', 'Supplied before']];
    let rows: Grid = [], q = 0;
    const mtrs: Record<string, 1> = {}, soiMO: Record<string, string> = {}, soiQty: Sums = {}; // MO from the TX plan when the MTR sheet leaves it blank
    orders.forEach(function (o) { if (o.tab === 'TX' && !blank(o.soi)) { soiMO[lc(trimS(o.soi))] = o.mo; soiQty[lc(trimS(o.soi))] = (soiQty[lc(trimS(o.soi))] || 0) + N(o.plannedQty); } });
    // Beda 05-12 20:52: say when the same project + product was already supplied on an earlier day (date x qty, newest first);
    // 'in full' when those earlier lines already reach the project's planned qty
    const before: Record<string, { t: number; d: Record<number, number> }> = {};
    if (rdNum) I.mtr.forEach(function (m) {
      const d0 = m.date, q7 = m.qty; if (!isNum(d0) || d0 >= RD || !isNum(q7)) return;
      const k = lc(trimS(m.soi) + '|' + trimS(m.item)), b = (before[k] = before[k] || { t: 0, d: {} });
      b.t += q7; b.d[d0] = (b.d[d0] || 0) + q7;
    });
    function beforeTxt(soi: Cell, prod: Cell) {
      const b = before[lc(soi + '|' + prod)]; if (!b) return '';
      const ds = Object.keys(b.d).map(Number).sort(function (a, c) { return c - a; }), qn = soiQty[lc(soi)];
      const t = ds.slice(0, 3).map(function (d) { return fmtDM(d) + ' ×' + fmtInt(b.d[d]); }).join(', ') + (ds.length > 3 ? ' …' : '');
      const it = mtrItems.of(prod);
      return (qn && it && !it.accessory && !blank(it.part) && b.t >= qn ? 'In full before: ' : '') + t; // only products that are one per unit (plan components, a pair's part each)
    }
    if (rdNum) I.mtr.forEach(function (m) {
      if (!eq(m.date, RD)) return;
      rows.push([trimS(m.soi), trimS(m.mtrNo), trimS(m.item), m.qty, trimS(m.status), trimS(m.msn), blank(m.mo) ? (soiMO[lc(trimS(m.soi))] || '') : trimS(m.mo), trimS(m.partCode), beforeTxt(trimS(m.soi), trimS(m.item))]);
      q += num0(m.qty); mtrs[str(m.mtrNo)] = 1;
    });
    rows = stableSort(rows, [[0, true], [1, true]]);
    let prev: Cell | null = null;
    rows.forEach(function (r) { out.push((['A', r[0] === prev ? '' : r[0]] as Cell[]).concat(r.slice(1))); prev = r[0]; });
    if (inp.mtrError) out.push(['N', 'MTR sheet not linked yet']);
    else { // no note lines (Beda 05-12 16:08): an empty day just shows a zero total
      const soi: Record<string, 1> = {}; rows.forEach(function (r) { soi[lc(r[0])] = 1; });
      out.push(['Z', 'Total  ·  ' + Object.keys(soi).length + ' projects', Object.keys(mtrs).length + ' MTRs', rows.length + ' lines', q]);
    }
    return out;
  }
  return { mtrTab, mtrWeek: function () { return weekOut; } };
}
