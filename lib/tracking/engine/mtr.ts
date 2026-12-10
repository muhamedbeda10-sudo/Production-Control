// MTR supply: which BoM of a project an MTR line's MSN stands for (RULE 3, Beda's card 07-12 13:52).
import { lc, trimS, type Cell } from "./values";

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
