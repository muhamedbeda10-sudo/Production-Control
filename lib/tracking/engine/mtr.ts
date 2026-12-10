// MTR supply: which BoM of a project an MTR line's MSN stands for (RULE 3, Beda's card 07-12 13:52).
import { N, lc, sumIf, trimS, type Cell } from "./values";
import type { MtrField, OrderStage, Sums } from "./types";

export function near1(a: string, b: string) { // the same text with one character changed, added or missing
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a.charAt(i) === b.charAt(i)) i++;
  return a.length === b.length ? a.slice(i + 1) === b.slice(i + 1) : (a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1));
}
export function msnBom(msn: Cell, boms: string[] | undefined): { bom: string; flag: string } { // the BoM (lower case) an MSN stands for among boms; '' = none (SOI order); flag '' | 'typo' | 'other'
  const m = lc(trimS(msn)); boms = boms || [];
  if (boms.indexOf(m) >= 0) return { bom: m, flag: '' };
  if (boms.length === 1) return { bom: boms[0], flag: m ? 'other' : '' }; // no MSN on the line of a one-BoM project: nothing to review
  const nr = boms.filter(function (b) { return near1(m, b); });
  return nr.length === 1 ? { bom: nr[0], flag: 'typo' } : { bom: '', flag: 'other' };
}
// The MTR supply of each project x component spread over its MOs (RULE 3): first each BoM's own lines to the MOs of that
// BoM in plan order, then the project's pool (lines with no BoM) to what each MO still needs. f = the field filled;
// over (optional) gets what no MO of the plan needs, per SOI | component | BoM.
export function mtrFill(byAA: Record<string, OrderStage[]>, map: Sums, f: MtrField, over?: Sums) {
  Object.keys(byAA).forEach(function (k) {
    const rows = byAA[k].slice().sort(function (a, b) { return a.seq - b.seq; }), left: Sums = {}; let pool = sumIf(map, rows[0].mtrKey + '|');
    rows.forEach(function (c) { // an MO with no BoM in the plan has no bucket of its own: it takes from the project pool only
      const kb = lc(c.order.bom); if (!kb) { c[f] = 0; return; }
      if (!(kb in left)) left[kb] = sumIf(map, c.mtrKey + '|' + kb);
      const t = Math.min(left[kb], c.qty); left[kb] -= t; c[f] = t;
    });
    rows.forEach(function (c) { const t = Math.min(pool, c.qty - N(c[f])); c[f] = N(c[f]) + t; pool -= t; });
    if (over) { // what no MO of the plan needs, per SOI | component | BoM
      Object.keys(left).forEach(function (kb) { if (left[kb] > 0) over[rows[0].mtrKey + '|' + kb] = left[kb]; });
      if (pool > 0) over[rows[0].mtrKey + '|'] = pool;
    }
  });
}
