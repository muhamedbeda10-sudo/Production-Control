// The Sources tab: the records behind each report number, per department and shift (D202; H5 S2, the grid goes to the Excel writer in S4).
import { blank, eq, isNum, lc, padRow, str, trimS, fmtInt, type Cell, type Grid, type Row } from "../values";
import { WEEKDAY_SHORT as DWD } from "../../../domain/rules/calendar";
import { fmtDMY, ymd } from "../dates";
import { msnBom, type MtrItems } from "../mtr";
import { isNK, numsOf, onPress } from "../stages";
import { SRC_GID, linkAt } from "./links";
import { reportStageOf } from "./format";
import type { Bucket, BucketState, OrderStage, Order, PartsMap, Placed, PcsGot, PiecesView, PartsProgress, Shift, ReportDay, LogView } from "../types";
import type { InputRecords } from "../inputs/tables";
import type { SourceRecord } from "../result";
import { paperPieces } from "../../../domain/rules/partNumbers";

// The Sources tab's layout: the first row of its blocks, the headers of its record tables, how units are counted.
export const SRC_R0 = 4; // the first sheet row of the Sources tab's blocks
export const SRC_KHEAD = ['Missing: 1 unit', 'Missing: all', 'Units', 'MO', 'kVA', 'FG  ·  BoM', 'Part #', 'Part (KEY)  ·  pcs per unit', 'Loose', 'The next unit still needs', 'Pieces tab'];
export const SRC_UHEAD = ['Units made', 'MO', 'kVA', 'FG  ·  BoM', 'Part #', 'Part (KEY)  ·  pcs per unit', 'Loose before', 'Cut this shift', 'Used in the units', 'of them older loose', 'Loose after'];
export const SRC_HEAD = ['Date', 'Shift', 'Machine', 'MO', 'kVA', 'FG  ·  BoM', 'Parts #', 'Part  (KEY = makes the unit)', 'Qty', 'Counted', 'Log row'];
// The text says 'sets' (shown on the Sources tab as the sheet had it): a wording change re-takes the number lock, so it waits for a RULE PR.
export const SRC_HOW = 'Units = whole units whose last KEY part was done in this shift (cumulative sets, D106); pcs = KEY-part pieces of this shift not in a whole unit (D198, D200). Rows marked not key do not count.';
export const SRC_DHEAD = ['Date', 'MTR', 'SOI', 'BoM / MSN', 'MO', 'kVA', 'Item', 'Part code', 'Qty', 'Plan month', ''];

export interface SourcesReportDeps extends ReportDay, LogView {
  I: InputRecords;
  SHF: Shift;
  bucketState: (b: Bucket, maxSlot: number) => BucketState;
  cumThrough: (b: Bucket, maxSlot: number) => Record<string, number>;
  fgBom: (o: Order) => string;
  legKey: Record<string, boolean>;
  legName: Record<string, string>;
  mtrItems: MtrItems;
  orders: Order[];
  pBuckets: Record<string, Bucket>;
  partsProgress: () => PartsProgress[];
  pcsAt: (r: number) => string;
  pcsDone: (c: OrderStage, map: PartsMap, n: number, units: number, loose: number, END: number) => number;
  readonly pcsGotR: Record<string, PcsGot> | null;
  pendO: (Order | null)[];
  piecesTab: () => PiecesView;
  placedRow: (Placed | null)[];
  ppMO: (x: PartsProgress) => Order | undefined;
  qSh: (q: number[]) => number;
  soiBoms: Record<string, string[]>;
}

export function sourcesReport(ctx: SourcesReportDeps) {
  const { I, RD, SHF, bucketState, cumThrough, fgBom, legKey, legName, log, logIJ, logX, mtrItems, orders, pBuckets, partsProgress, pcsAt, pcsDone, pendO, piecesTab, placedRow, ppMO, qSh, rdNum, soiBoms } = ctx;
  // ---------- Sources (Beda 09-12 07:42 + card 'both', D202): every number of the department tables links to its own
  // block on the Sources tab: a title row (what the number is, how it is counted), then the records behind it (Log rows of
  // the report day + shift, or the MTR lines for Delivery). The sheet also shows a summary of the block as the cell's note
  // (Report.gs rsNotes_). Blocks are made while the tables are built (srcLink), the view is read last (srcView).
  const srcRows: Grid = [], srcAt: Record<string, number> = {}, srcEnd: Record<number, number> = {};

  function srcMOs(i: number) { // the MOs a Log row went to, with their kVA
    const g = placedRow[i], os: Order[] = [];
    if (g && g.byOrder && g.byOrder.length) g.byOrder.forEach(function (x) { os.push(x[0]); });
    else if (pendO[i]) os.push(pendO[i]); else if (logX[i].order) os.push(logX[i].order);
    const mo: string[] = [], kv: string[] = [];
    os.forEach(function (o) { const m = str(o.mo) || ('SOI ' + str(o.soi)); if (mo.indexOf(m) < 0) mo.push(m); const k = str(o.product).split(' · ')[0]; if (k && kv.indexOf(k) < 0) kv.push(k); });
    if (!mo.length && !blank(log[i].mo)) mo.push(str(log[i].mo)); // not placed (a shot blasting step): the MO as typed
    return [mo.join(' / '), kv.join(' / ')];
  }
  function srcPart(i: number) { // 'Parts #' of a Log row with KEY / not key per number (blank: whole component)
    const x = logX[i], m = x.map; if (x.programs) return ['', 'runs of ' + x.programs.of.map(function (n) { return x.programs!.project.programs[n].name; }).join(' or ')]; if (!x.partNos || !x.partNos.length) return ['', 'whole component'];
    const F = str(log[i].part), L = logIJ[i][1];
    return [str(log[i].partsNo), x.partNos.map(function (n) {
      if (x.groups && x.groups[n]) return n + ' ' + (legName[lc(F + '|' + n)] || '') + ' (group of ' + x.groups[n].join(', ') + ')'; // a Part group: counted on its parts (ADR 0100)
      if (m && m[n]) return n + ' ' + (m[n].name || '') + (isNK(m, n) ? ' (not key)' : ' (KEY)');
      const nm = legName[lc(F + '|' + n)] || '', k = legKey[lc(L + '|' + F + '|' + n)]; // not in this model's map: as on the other models of the line (D200)
      return n + ' ' + nm + (k === false ? ' (not key)' : k ? ' (KEY, not in this model\'s parts map)' : ' (not in the parts map)');
    }).join('; ')];
  }
  // Log rows of the report day (+ shift) behind one table cell: line group, plan stage (a line's Bending its Cutting rows where
  // the report reads it so: TX D148, USS before 29-12 ADR 0104; reportStageOf), component
  function srcLogRows(lines: string[], stage: Cell, part: Cell, shot?: boolean, press?: boolean) {
    const out: number[] = []; if (!rdNum) return out;
    log.forEach(function (r, i) {
      if (r.date !== RD || !isNum(r.qty) || (SHF && !eq(r.shift, SHF)) || !(logX[i].programs ? logX[i].programs.parts.some(function (p) { return eq(p, part); }) : eq(r.part, part))) return;
      if (!lines.some(function (l) { return eq(logIJ[i][1], l); }) || (press && !onPress(r))) return; // a pressing figure: the press machine's rows alone
      if (shot ? !logX[i].shot : (logX[i].shot || !eq(logX[i].stage, reportStageOf(logIJ[i][1], stage, RD)) || (logX[i].step && !eq(logX[i].stage, 'Welding')))) return;
      out.push(i);
    });
    return out.sort(function (a, b) { return ((eq(log[a].shift, 'Night') ? 1 : 0) - (eq(log[b].shift, 'Night') ? 1 : 0)) || a - b; });
  }
  function srcPush(r: Row) { srcRows.push(padRow(r, 12)); }
  // one block; returns the Sources row it starts on (the same cell asked again: the same block)
  function srcBlock(key0: string, title: string, shown: Cell, how: string, head: string[], recs: Grid, more?: Grid | null, made?: Grid | null) {
    const key = lc(key0); if (key in srcAt) return srcAt[key];
    if (srcRows.length) srcPush(['E']);
    const r0 = srcAt[key] = SRC_R0 + srcRows.length;
    srcPush(['T', title, '', '', '', '', 'Shown: ' + str(shown)]);
    srcPush(['W', how]);
    if (!recs.length) { srcPush(['N', 'No record behind this number on this day']); srcEnd[r0] = SRC_R0 + srcRows.length - 1; return r0; }
    srcPush((['H'] as Row).concat(head));
    recs.forEach(function (x) { srcPush((['R'] as Row).concat(x)); });
    if (made && made.length) { // how the units of the cell were made (Beda 09-12 09:40, D205)
      srcPush(['N', 'HOW THE UNITS WERE MADE  ·  per MO, the units whose last KEY part was done in this shift, and per KEY part the pieces that made them: loose from earlier days first (oldest pieces first), then this shift\'s. Used = units x pcs per unit.']);
      srcPush((['K'] as Row).concat(SRC_UHEAD));
      made.forEach(function (x) { srcPush((['U'] as Row).concat(x)); });
    }
    if (more && more.length) { // the KEY parts still missing to make whole units of the loose pieces (Beda 09-12 08:36, D203)
      srcPush(['N', 'TO MAKE WHOLE UNITS  ·  per MO, the KEY parts and pieces still missing at the end of the shift. Loose = every loose piece so far (any day), after the whole units, so the column adds up to the pcs shown or more (older loose pieces). Tap Pieces for the MO\'s full parts list. extra: MOs done = every MO of this BoM already has this component, no MO needs these pieces (check the papers). Grey rows = NOT KEY parts of that MO (the unit is complete without them): what the MO needs, what was cut, what is left.']);
      srcPush((['K'] as Row).concat(SRC_KHEAD));
      more.forEach(function (x) { srcPush(x[0] === 'Q' ? x : (['G'] as Row).concat(x)); }); // Q: a NOT KEY part of the MO above (D204)
    }
    srcEnd[r0] = SRC_R0 + srcRows.length - 1;
    return r0;
  } // columns as the records above (MO in E ... Part in I)
  function srcMissing(lines: string[], stage: Cell, part: Cell) { // per bucket of the cell with loose pieces: per KEY part, loose pieces and what is missing
    const out: Grid = []; if (!rdNum) return out;
    const hi = SHF === 'Day' ? RD * 2 : RD * 2 + 1, at = piecesTab().at, pg = ctx.pcsGotR || {};
    partsProgress().forEach(function (x) {
      if (!x.leftPcs || !qSh(x.q) || !eq(x.stage, reportStageOf(x.line, stage, RD)) || !eq(x.part, part) || !lines.some(function (l) { return eq(x.line, l); })) return;
      const b = pBuckets[x.bk]; if (!b || b.conv) return;
      const nums = numsOf(b).sort(function (a, c) { return a - c; }), all = cumThrough(b, hi), whole = bucketState(b, hi).units, have: Record<number, number> = {}; let k = 0;
      nums.forEach(function (n) { have[n] = Math.max(0, (all[n] || 0) - whole * b.map[n].pcs); k = Math.max(k, Math.ceil(have[n] / b.map[n].pcs)); });
      // a part # this model's map lacks counts as pieces of the day (dayLoose, D200) but never makes a unit: listed too, so the Loose column covers the cell's pcs
      const un = Object.keys(all).map(Number).filter(function (n) { return !b.map[n] && all[n] > 0 && legKey[lc(b.line + '|' + b.part + '|' + n)] !== false; }).sort(function (a, c) { return a - c; });
      if (!k && !un.length) return;
      // the MO(s) the Pieces tab puts this bucket's loose pieces on (same split, pcsGot), so the link opens that MO's block
      const gl = Object.keys(pg).map(function (gk) { return pg[gk]; }).filter(function (g) { return g.bks.indexOf(x.bk) >= 0; }).sort(function (a, c) { return a.c.seq - c.c.seq; });
      const c0 = gl[0] && gl[0].c, o = c0 ? c0.order : ppMO(x), r = c0 && at[lc(c0.moKey + '|' + str(c0.stage) + '|' + str(c0.part))];
      const mo = (o ? str(o.mo) || ('SOI ' + str(o.soi)) : x.ref) + (gl.length > 1 ? '  (+' + (gl.length - 1) + ')' : ''), kv = o ? str(o.product).split(' · ')[0] : '', fb = o ? fgBom(o) : str(x.model || x.fg);
      const next = nums.filter(function (n) { return have[n] < b.map[n].pcs; }).map(function (n) { return 'P' + n + ' ×' + (b.map[n].pcs - have[n]); }).join('   ');
      nums.forEach(function (n, j) {
        const p = b.map[n].pcs, h = have[n];
        out.push([Math.max(0, p - h), Math.max(0, k * p - h), j ? '' : k, j ? '' : mo, j ? '' : kv, j ? '' : fb, n, (b.map[n].name || '') + '  ·  ' + p + ' / unit', h,
          j ? '' : next || 'nothing', j ? '' : r ? '=HYPERLINK("' + pcsAt(r) + '","Pieces ▸")' : 'extra: MOs done']);
      });
      un.forEach(function (n, j) {
        const f = !nums.length && !j;
        out.push(['', '', f ? k : '', f ? mo : '', f ? kv : '', f ? fb : '', n, 'Part # ' + n + '  ·  not in this model\'s parts map: pieces only', all[n], f ? next || 'nothing' : '', f && r ? '=HYPERLINK("' + pcsAt(r) + '","Pieces ▸")' : '']);
      });
      if (gl.length) Object.keys(b.map).map(Number).sort(function (a, c) { return a - c; }).forEach(function (n) { // its NOT KEY parts (Beda 09-12 09:14, D204)
        if (!isNK(b.map, n)) return;
        const p = b.map[n].pcs; let need = 0, done = 0;
        gl.forEach(function (g) { const c = g.c; need += c.qty * p; done += pcsDone(c, b.map, n, 0, 0, RD * 2 + 1); });
        out.push(['Q', '', '', '', '', '', '', n, (b.map[n].name || '') + '  ·  ' + p + ' / unit  ·  not key', '', 'MO needs ' + fmtInt(need) + '  ·  cut ' + fmtInt(done) + '  ·  left ' + fmtInt(need - done), '']);
      });
    });
    return out;
  }
  function srcMade(lines: string[], stage: Cell, part: Cell, v: Cell) { // per bucket of the cell that finished units in the shift: the KEY parts' pieces that made them (D205)
    const out: Grid = []; if (!rdNum) return out;
    const lo = SHF === 'Night' ? RD * 2 : RD * 2 - 1, hi = SHF === 'Day' ? RD * 2 : RD * 2 + 1; let tot = 0;
    partsProgress().forEach(function (x) {
      if (!x.units || !eq(x.stage, reportStageOf(x.line, stage, RD)) || !eq(x.part, part) || !lines.some(function (l) { return eq(x.line, l); })) return;
      const b = pBuckets[x.bk]; if (!b || b.conv) return;
      const nums = numsOf(b).slice().sort(function (a, c) { return a - c; }), z = cumThrough(b, lo), all = cumThrough(b, hi), s0 = bucketState(b, lo).units, u = x.units, mos: string[] = [];
      tot += u;
      b.rows.forEach(function (i) { const g = placedRow[i]; if (log[i].date === RD && g) g.labels.forEach(function (m: string) { if (mos.indexOf(m) < 0) mos.push(m); }); });
      const o = ppMO(x), kv = o ? str(o.product).split(' · ')[0] : '', fb = o ? fgBom(o) : str(x.model || x.fg), mo = mos.length ? mos.join(' / ') : (o ? str(o.mo) : x.ref);
      nums.forEach(function (n, j) {
        const p = b.map[n].pcs, lb = Math.max(0, (z[n] || 0) - s0 * p), cut = (all[n] || 0) - (z[n] || 0), used = u * p;
        out.push([j ? '' : u, j ? '' : mo, j ? '' : kv, j ? '' : fb, n, (b.map[n].name || '') + '  ·  ' + p + ' / unit', lb, cut, used, Math.min(lb, used), Math.max(0, (all[n] || 0) - (s0 + u) * p)]);
      });
    });
    const m = /^([\d,]+) units?/.exec(str(v)), cu = m ? +m[1].replace(/,/g, '') : isNum(v) ? v : 0;
    if (tot && cu > tot) out.push([cu - tot, '', '', '', '', 'Whole component on the paper (no Parts #): see the rows above', '', '', '', '', '']);
    return out;
  }
  function fgBomOf(i: number) { return [log[i].fg, log[i].bom].filter(function (v) { return !blank(v); }).map(str).join('  ·  '); }
  function srcLogRecs(rows: number[]): Grid {
    return rows.map(function (i) {
      const r = log[i], mo = srcMOs(i), pt = srcPart(i), ok = logIJ[i][0];
      return [isNum(r.date) ? fmtDMY(r.date) : str(r.date), str(r.shift), str(r.machine), mo[0], mo[1], fgBomOf(i), pt[0], pt[1], r.qty, ok.charAt(0) === '✓' ? (ok === '✓' ? 'yes' : 'yes ' + ok.slice(1).trim()) : 'no: ' + ok.replace(/^⚠\s*/, ''), i + 2];
    });
  }
  function srcShTxt() { return SHF ? SHF : 'Day + Night'; }
  function srcLink(v: Cell, r: number): Cell { // the cell as a link to its Sources block (text, as every report link: rsLinkText_)
    if (!r || v === '-' || v === '' || v === null || v === undefined) return v;
    return '=HYPERLINK("' + linkAt(SRC_GID, r, srcEnd[r]) + '","' + str(v).replace(/"/g, '""') + '")';
  }
  // the cell's lines whose Bending the report reads as their Cutting (reportStageOf: TX D148, USS before 29-12 ADR 0104); all of them:
  // one block for the Cutting and Bending cells (TX); some (USS beside PSS): the Bending block says which rows are cut
  function asCutOf(lines: string[], stage: Cell, shot?: boolean) {
    const asCut = shot || !(eq(stage, 'Bending') || eq(stage, 'Cutting')) ? [] : lines.filter(function (l) { return reportStageOf(l, 'Bending', RD) === 'Cutting'; });
    return { asCut, cb: asCut.length > 0 && asCut.length === lines.length };
  }
  function deptKey(lines: string[], stage: string, part: Cell, shot?: boolean) { return lc(lines.join('|') + '|' + stage + '|' + part + '|' + (shot ? 'shot' : '')); }
  // the Sources blocks by name (#802): each department cell's Log rows, in the order of the tab's blocks
  const figs: { key: string; title: string; rows: number[] }[] = [];
  /** The key of a department cell's Sources block ('' when the cell has none: a 0 with no record). */
  function srcDeptKey(lines: string[], stage: string, part: Cell, shot?: boolean) {
    const k = deptKey(lines, asCutOf(lines, stage, shot).cb ? 'Cutting' : stage, part, shot);
    return k in srcAt ? k : '';
  }
  function srcDept(lines: string[], stage: string, part: Cell, label: string, v: Cell, shot?: boolean, press?: boolean) {
    const day = rdNum ? DWD[ymd(RD)[3]] + ' ' + fmtDMY(RD) : '';
    const { asCut, cb } = asCutOf(lines, stage, shot);
    const title = label.toUpperCase() + '  ·  ' + lines.join(' / ') + '  ·  ' + (cb ? 'Cutting = Bending' : press ? 'Pressing' : stage) + '  ·  ' + day + '  ·  ' + srcShTxt(); // the item first, plain to see (Beda 09-12 08:36)
    const note = cb || (asCut.length && eq(stage, 'Bending')) ? asCut.map(function (l) { return l === 'TX' ? 'TX Bending = the Cutting figure (D148)' : l + ' Bending = its Cutting figure in this report (ADR 0104)'; }).join(', ') + (cb ? ': the rows are the cutting records. ' : ': its rows are the cutting records. ') : '';
    const how = shot ? 'Shot blasting: whole components (pieces when Parts # are given) recorded on this day.' : note + SRC_HOW;
    if (cb) stage = 'Cutting';
    const idx = srcLogRows(lines, stage, part, shot, press), recs = srcLogRecs(idx); if (!recs.length && (v === 0 || v === '0')) return v; // a 0 with no record: no block
    const key = deptKey(lines, stage, part, shot);
    if (!(key in srcAt)) figs.push({ key, title, rows: idx });
    return srcLink(v, srcBlock(key, title, v, how, SRC_HEAD, recs, shot ? null : srcMissing(lines, stage, part), shot ? null : srcMade(lines, stage, part, v)));
  }
  /** One Log row behind a figure, by name: the Sources tab's record columns (srcLogRecs) and its pieces. */
  function srcRecordOf(i: number, kind: SourceRecord['kind'], fig: string, title: string): SourceRecord {
    const r = log[i], mo = srcMOs(i), pt = srcPart(i), ok = logIJ[i][0];
    return { kind, fig, title, logRow: i + 2, shift: str(r.shift), stage: str(logX[i].stage), machine: str(r.machine), mo: mo[0], kva: mo[1],
      fgBom: fgBomOf(i), partsNo: pt[0], part: str(r.part), parts: pt[1],
      qty: isNum(r.qty) ? r.qty : null, pieces: isNum(r.qty) ? paperPieces(r.qty, logX[i].partNos) : 0,
      counted: ok.charAt(0) === '✓' ? (ok === '✓' ? 'yes' : 'yes ' + ok.slice(1).trim()) : 'no: ' + ok.replace(/^⚠\s*/, '') };
  }
  /** The department cells' records, block by block (each block's rows as on the tab). */
  function srcDeptRecords(): SourceRecord[] { return figs.flatMap(function (f) { return f.rows.map(function (i) { return srcRecordOf(i, 'dept', f.key, f.title); }); }); }
  function srcDelivery(part: Cell, label: string, v: Cell) { // the MTR lines supplied to Area 2 on the report day for one component
    const recs: Grid = [], day = rdNum ? DWD[ymd(RD)[3]] + ' ' + fmtDMY(RD) : '';
    let pairs = false; // a pair's lines on the day (ADR 0108): their pieces, the figure counts the pairs
    if (rdNum) I.mtr.forEach(function (m) {
      const it = mtrItems.of(m.item), pt = it && !it.accessory ? it.part : undefined; if (!eq(m.date, RD) || blank(pt) || pt === undefined || !eq(pt, part) || !isNum(m.qty)) return;
      if (it!.set) pairs = true;
      const soi = trimS(m.soi), sois = soi.split(/\s*[&,\/]\s*/).map(lc), mb = msnBom(m.msn, soiBoms[lc(soi)]), mo: string[] = [], kv: string[] = [];
      orders.forEach(function (o) {
        if (o.tab !== 'TX' || (sois.indexOf(lc(trimS(str(o.soi)))) < 0 && !eq(o.soi, soi)) || (mb.bom && o.bom && !eq(o.bom, mb.bom))) return;
        if (mo.indexOf(str(o.mo)) < 0) mo.push(str(o.mo)); const k = str(o.product).split(' · ')[0]; if (k && kv.indexOf(k) < 0) kv.push(k);
      });
      recs.push([fmtDMY(m.date as number), str(m.mtrNo), soi, str(m.msn), mo.join(' / '), kv.join(' / '), str(m.item), str(m.partCode), m.qty, str(m.planMonth), '']);
    });
    if (!recs.length && (v === 0 || v === '0')) return v;
    return srcLink(v, srcBlock('TX|Delivery|' + part, label.toUpperCase() + '  ·  TX  ·  Delivery  ·  ' + day + '  ·  whole day', v,
      'Delivery = what the MTR sheet shows supplied to Industrial Area 2 on this day (whole day; the MTR has no shift).' + (pairs ? ' A pair (' + mtrItems.pairParts(part).map(function (p) { return p.toUpperCase(); }).join(' + ') + ') is one ' + str(part) + ': it counts once both went out, on the day the second did; the lines show pieces.' : ''), SRC_DHEAD, recs));
  }
  function srcView() { return { rows: srcRows.length ? srcRows : [padRow(['N', 'Pick a report day'], 12)], top: (rdNum ? DWD[ymd(RD)[3]] + ' ' + fmtDMY(RD) + '   ·   ' : '') + srcShTxt() + '   ·   the records behind each number of the Daily Report department tables' }; }
  return { srcDept, srcDelivery, srcView, srcDeptKey, srcDeptRecords, srcRecordOf };
}
