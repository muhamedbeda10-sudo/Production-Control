// Pieces of an MO component made of several parts (Parts #, D098, D200): pieces done per part, whole units of the key
// parts, the loose pieces left over, the day's loose pieces (H5 S2).
import { N, lc, str, type Cell, blank, col, eq, isNum, trimS } from "./values";
import { bomKey, isNK, moNo, numsOf } from "./stages";
import type { Bucket, OrderStage, PartsMap, Sums, Route, CalcNum, PcsGot, BucketState, Order, LogRow, PartsProgress, Shift, ReportDay, LogView } from "./types";
import { PLAN } from "./layout";
import { rowPcs } from "./pieceBuckets";

export interface PiecesDoneOfDeps extends ReportDay {
  bucketState: (b: Bucket, maxSlot: number) => BucketState;
  byZ: Record<string, OrderStage[]>;
  cumThrough: (b: Bucket, maxSlot: number) => Record<string, number>;
  cumWin: (b: Bucket, lo: number, hi: number) => Record<number, number>;
  legKey: Record<string, boolean>;
  pBucketList: string[];
  pBuckets: Record<string, Bucket>;
  routeOf: (bk: string, part: Cell) => Route | null;
  wholeU: Record<string, [number, number][]>;
}

export function piecesDoneOf(ctx: PiecesDoneOfDeps) {
  const { RD, bucketState, byZ, cumThrough, cumWin, legKey, pBuckets, rdNum, routeOf, wholeU, pBucketList } = ctx;
  const nkMemo: Record<number, Sums> = {}; // not-key pieces used per END slot, once per run

  // Pieces beside the units (Beda 08-12 16:54, D198): counted the way the units are. Only the parts that make a unit
  // (numsOf: key parts; a part # the model's map lacks still counts unless it is a secondary part on every other model of the line, D200) count, and the units finished up to the end of the shift use the oldest pieces first (cumulative
  // units, D106); the pieces shown = per part, the shift's own pieces still loose at its end:
  // min(pieces recorded in the shift, pieces through the shift - whole units x pcs per unit). Supersedes D091 dayOwn.
  function dayLoose(b: Bucket, shift: string): [number, number][] {
    if (!rdNum) return [];
    const lo = shift === 'Night' ? RD * 2 : RD * 2 - 1, hi = shift === 'Day' ? RD * 2 : RD * 2 + 1;
    const nums = numsOf(b), win = cumWin(b, lo, hi), all = cumThrough(b, hi), whole = bucketState(b, hi).units;
    return Object.keys(win).map(Number).sort(function (a, c) { return a - c; }).map(function (n): [number, number] {
      if (nums.indexOf(n) >= 0) return [n, Math.max(0, Math.min(win[n], (all[n] || 0) - whole * b.map[n].pcs))];
      return [n, b.map[n] || legKey[lc(b.line + '|' + b.part + '|' + n)] === false ? 0 : win[n]]; // a secondary part of the map: not a unit's part, not counted; a part # the model's map lacks: all its pieces, unless that part # is secondary on every model of the line (D200)
    }).filter(function (x) { return x[1] > 0; });
  }
  // The whole units a shift's own pieces make by themselves, no earlier piece in them: what the meter box cutting / bending
  // cells' Achieved reads (Beda 22-12, ADR 0129).
  function dayUnits(b: Bucket, shift: string): number {
    if (!rdNum) return 0;
    const lo = shift === 'Night' ? RD * 2 : RD * 2 - 1, hi = shift === 'Day' ? RD * 2 : RD * 2 + 1, nums = numsOf(b), win = cumWin(b, lo, hi);
    return nums.length ? Math.min(...nums.map(function (n) { return Math.floor((win[n] || 0) / b.map[n].pcs); })) : 0;
  }
  // ---------- Pieces (Beda 08-12 09:39, D153): the MOs with pieces made that do not make a whole unit yet ----------
  // Per MO + component + stage recorded by Parts #: each part of the component (Parts Map of the model), pieces per unit,
  // pieces the MO needs (MO qty x pieces per unit), done to the end of the report day and left. Done = the MO's units
  // complete at that stage (R, as on the plan tabs: opening, Log, floors) x pieces per unit + the loose pieces of the
  // part-level papers: pieces beyond the whole units, per part, given to the MOs of the paper's scope oldest first (its MO,
  // then the other MOs of its BoM; its BoM's MOs, then a paper BoM correction's MOs; any MO of the FG), each up to what it
  // still needs. TX Bending = Cutting (D148): shown once. D159 (Beda 08-12 13:05 + 13:06): pieces no open MO needs are not
  // listed, and the stage column gives the plan qty of the BoM instead (its MOs of the same plan month).
  // The loose pieces of the part-level papers through slot END (pieces beyond whole units, per part), given to the MOs of the
  // paper's scope oldest first, each up to what it still needs beyond its units at field F (R = the report day, AI = to date):
  // { 'plan key|stage|component': { c, map, conv, loose: { part: pcs } } }. The Pieces tab (R) and the Details tab (AI) read it.
  function pcsList(b: Bucket) { // the MOs a bucket's pieces go on, in the order allocZ places in: the MO, its BoM's MOs (an MO with no BoM: any MO of the FG), the paper BoM correction's MOs
    const all = (byZ[lc(str(b.fg) + '|' + str(b.stage) + '|' + str(b.part))] || []).slice().sort(function (a, c) { return a.seq - c.seq; }), list: OrderStage[] = [];
    function addL(f: (c: OrderStage) => boolean) { all.forEach(function (c) { if (f(c) && list.indexOf(c) < 0) list.push(c); }); }
    let bkey = b.pinBOM;
    if (b.pinMO) { addL(function (c) { return lc(c.moKey) === b.pinMO; }); const own = list[0]; bkey = own ? bomKey(own) : ''; if (own && !bkey) addL(function () { return true; }); }
    if (bkey) { addL(function (c) { return bomKey(c) === bkey; }); const rt = routeOf(bkey, b.part); if (rt) addL(function (c) { return rt!.mo[moNo(c)] === 1; }); }
    if (!b.pinMO && !b.pinBOM) addL(function () { return true; });
    return list;
  }
  // NOT KEY parts (Parts Map col L = No, D200): a unit is complete without them, so 'units x pcs' would count pieces never cut (Beda 09-12 09:14,
  // D204). Done = the MO's opening units and whole-component units (nkFull) x pcs + the pieces really cut: a bucket's pieces of the part go
  // oldest MO first (pcsList), each MO up to what its other units need. Units recorded as a whole component (and the opening) count with all parts.
  // The units a later stage closed (welded, painted, supplied: #797, Beda 15-12) are a floor under that: a welded unit had all its parts cut,
  // and a paper of them that comes later adds nothing on top (ADR 0025).
  // Pieces + Details tabs, Sources 'to make whole units'.

  function nkCut(END: number) {
    if (nkMemo[END]) return nkMemo[END];
    const used: Sums = {};
    pBucketList.forEach(function (bk) {
      const b = pBuckets[bk]; if (b.mirror || b.conv || bk.indexOf('NM|') === 0) return;
      const ks = Object.keys(b.map); if (!ks.some(function (n) { return b.map[n].key; })) return;
      const cum = cumThrough(b, END);
      let list: OrderStage[] | null = null;
      ks.forEach(function (n) {
        if (b.map[n].key) return;
        let q = cum[n] || 0; const p = b.map[n].pcs; list = list || pcsList(b);
        list.forEach(function (c) {
          if (q <= 0) return;
          const k = lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part) + '|' + n, u = used[k] || 0, t = Math.min(q, Math.max(c.qty - nkFull(c, END), 0) * p - u); if (t <= 0) return;
          used[k] = u + t; q -= t;
        });
      });
    });
    return nkMemo[END] = used;
  }
  function nkFull(c: OrderStage, END: number) { // units of an MO + component made with all their parts: the opening + whole-component Log rows through END
    return N(c.opening) + (wholeU[lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part)] || []).reduce(function (t, x) { return t + (x[0] <= END ? x[1] : 0); }, 0);
  }
  function closedUnits(c: OrderStage, END: number) { // the units a later stage closed (#797), through the report day or to date (END later)
    return c.closedLater ? c.closedLater[rdNum && END <= RD * 2 + 1 ? 'pcsDayEnd' : 'pcsToDate'] : 0;
  }
  function pcsDone(c: OrderStage, map: PartsMap, n: number, units: number, loose: number, END: number) { // pieces done of part n on an MO + component (Pieces / Details tabs)
    const p = map[n].pcs, need = c.qty * p;
    if (isNK(map, n)) return Math.min(Math.max(nkFull(c, END) * p + (nkCut(END)[lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part) + '|' + n] || 0), closedUnits(c, END) * p), need);
    return Math.min(units * p + (loose || 0), need);
  }
  // The closed list (closedNoPaper.ts): a not-key part's pieces on papers against what the units a later stage closed need,
  // through the report day, less what was so at the opening (no paper before tracking). Output only.
  function nkClosed(c: OrderStage, map: PartsMap, n: number): { papers: number; counted: number; short: number } | null {
    if (!rdNum || !c.closedLater || !map[n] || !isNK(map, n)) return null;
    const p = map[n].pcs, need = c.qty * p, END = RD * 2 + 1;
    const papers = Math.min(nkFull(c, END) * p + (nkCut(END)[lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part) + '|' + n] || 0), need);
    const counted = Math.min(c.closedLater.pcsDayEnd * p, need), atOpening = Math.max(0, Math.min(c.closedLater.pcsOpening, c.qty) - N(c.opening)) * p;
    const short = Math.max(0, counted - papers - atOpening);
    return short > 0 ? { papers, counted, short } : null;
  }
  function pcsGot(END: number, F: CalcNum) {
    const got: Record<string, PcsGot> = {};
    pBucketList.forEach(function (bk) {
      const b = pBuckets[bk]; if (b.mirror || bk.indexOf('NM|') === 0) return;
      const st = bucketState(b, END), cum = cumThrough(b, END), loose: Record<string, number> = {};
      let any = 0;
      Object.keys(b.map).forEach(function (n) { const q = (cum[n] || 0) - st.units * b.map[n].pcs; if (q > 0) { loose[n] = q; any += q; } });
      if (!any) return;
      const list = pcsList(b);
      Object.keys(loose).forEach(function (n) {
        let q = loose[n]; const p = b.map[n].pcs;
        list.forEach(function (c) {
          if (q <= 0) return;
          const k = lc(c.moKey) + '|' + str(c.stage) + '|' + str(c.part) + (b.conv ? '|cv' : ''), was = got[k] ? got[k].loose[n] || 0 : 0, t = Math.min(q, Math.max(c.qty - c[F], 0) * p - was); if (t <= 0) return;
          const g = (got[k] = got[k] || { c: c, map: {}, conv: b.conv, loose: {}, bks: [] }); Object.keys(b.map).forEach(function (m) { if (!g.map[m]) g.map[m] = b.map[m]; }); // papers of one MO under several maps: every part they name
          g.loose[n] = was + t; q -= t; if (g.bks.indexOf(bk) < 0) g.bks.push(bk); // the buckets behind it (Sources: missing parts link here)
        });
      });
    });
    return got;
  }
  return { dayLoose, dayUnits, nkClosed, pcsDone, pcsGot };
}

export interface DayPiecesOfDeps extends ReportDay, LogView {
  SHF: Shift;
  SHI: number[];
  bucketState: (b: Bucket, maxSlot: number) => BucketState;
  calcByKey: Record<string, OrderStage[]>;
  dayLoose: (b: Bucket, shift: string) => [number, number][];
  dayUnits: (b: Bucket, shift: string) => number;
  doneIn: (b: Bucket, shift: string) => number;
  legName: Record<string, string>;
  orders: Order[];
  pBucketList: string[];
  pBuckets: Record<string, Bucket>;
}

export function dayPiecesOf(ctx: DayPiecesOfDeps) {
  const { RD, SHF, SHI, bucketState, calcByKey, dayLoose, dayUnits, doneIn, legName, log, logIJ, logX, orders, pBucketList, pBuckets, rdNum } = ctx;
  let ppMemo: PartsProgress[] | null = null, pieceMO: Record<string, true> | null = null, pieceLeft: Record<string, PartsProgress['left']> = {}; // one run's memos: the part-level buckets worked on the day, the MOs with loose pieces of the day and their pieces per MO | stage | part

  function partsProgress(): PartsProgress[] { // one row per part-level bucket worked on the report date (same for the whole run)
    if (ppMemo) return ppMemo;
    const out: PartsProgress[] = ppMemo = [];
    if (!rdNum) return out;
    pBucketList.forEach(function (bk) {
      const b = pBuckets[bk], isD = function (i: number) { return log[i].date === RD; }, today = b.rows.filter(isD);
      if (!today.length) return;
      const q = [0, 0], nos: number[] = [];
      today.forEach(function (i) { const r = log[i].qty as number; q[eq(log[i].shift, 'Night') ? 1 : 0] += rowPcs(b, i, logX[i].counts, r); logX[i].partNos.forEach(function (n) { if (nos.indexOf(n) < 0) nos.push(n); }); });
      nos.sort(function (a, c) { return a - c; });
      const st = bucketState(b, RD * 2 + 1);
      const own = { units: doneIn(b, SHF || ''), left: dayLoose(b, SHF || '') }; const lp = own.left.reduce(function (t, x) { return t + x[1]; }, 0);
      const raw = own.left.map(function (x) { return { q: x[1], nm: b.conv ? str(b.part) : 'Part ' + x[0] + (legName[lc(str(b.part) + '|' + x[0])] ? ' ' + legName[lc(str(b.part) + '|' + x[0])].replace(/\s*\([^)]*\)/g, '') : '') }; }); // short name: no '(HV / LV)' notes
      out.push({ bk: bk, line: b.line, fg: b.fg, key: b.pinMO, model: b.model, ref: b.pinMO ? 'MO ' + b.ref.replace(/^.*MO\//i, '') : b.model, part: b.part, stage: b.stage, nos: nos, q: q, unitsCum: st.units, missing: st.missing, of: st.nums.length, units: own.units, unitsDay: dayUnits(b, SHF || ''), leftPcs: lp, left: raw });
    });
    return out;
  }
  function qSh(q: number[]) { return SHI.reduce(function (a, i) { return a + (q[i] || 0); }, 0); } // pieces of the chosen shift(s)
  // Part-level pieces of the day that made no whole unit go, as '+ N pcs', on the first MO of their bucket (Beda 06-12)
  function ppMO(x: PartsProgress): Order | undefined { // the MO a part-level bucket's loose pieces go on: its pinned MO, else the first MO that still needs this stage of the part (oldest first, like the allocation)
    const cand = x.key ? orders.filter(function (m) { return lc(m.key) === x.key; })
      : orders.filter(function (m) { return eq(m.fgCode, x.fg) && (blank(x.model) || m.tab !== 'TX' || eq(trimS(col(m.row, PLAN.TX.bom)), x.model)); });
    return cand.filter(function (m) {
      return (calcByKey[lc(m.key)] || []).some(function (c) { return eq(c.stage, x.stage) && eq(c.part, x.part) && isNum(c.qty) && c.pcsDayEnd < c.qty; });
    })[0] || cand[0];
  } // MOs with loose pieces of the day; their pieces per MO | stage | part
  function piecesOn(o: Order): boolean;
  function piecesOn(o: Order, s: Cell, p: Cell): PartsProgress['left'] | undefined;
  function piecesOn(o: Order, s?: Cell, p?: Cell): boolean | PartsProgress['left'] | undefined {
    if (!pieceMO) {
      const mos: Record<string, true> = (pieceMO = {}), left: Record<string, PartsProgress['left']> = (pieceLeft = {});
      partsProgress().forEach(function (x) {
        if (!qSh(x.q) || !x.leftPcs) return;
        const m = ppMO(x);
        if (m) { const pk = lc(m.key + '|' + x.stage + '|' + x.part); left[pk] = (left[pk] || []).concat(x.left); mos[lc(m.key)] = true; }
      });
    }
    return s === undefined ? pieceMO[lc(o.key)] === true : pieceLeft[lc(o.key + '|' + s + '|' + p)];
  }
  function workedToday(o: Order) { return o.activeOnDay === true || o.loosePieces > 0 || piecesOn(o); }
  // Machine Logs keeps cutting, bending, punching / press, fin machine and the meter-box welding stations; it leaves out
  // painting, delivery and TX / LV welding, which are recorded as whole components (Beda 05-12 16:53).
  function pieceWork(r: LogRow, i: number) {
    const st = str(r.stage);
    if (eq(st, 'Painting') || eq(st, 'Delivery')) return false;
    if (eq(st, 'Welding')) return eq(logIJ[i][1], 'MB') || !blank(r.machine);
    return true;
  }
  return { partsProgress, ppMO, qSh, piecesOn, workedToday, pieceWork };
}
