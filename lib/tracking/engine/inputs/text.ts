// Reading what people typed: MO numbers, Parts # lists, the weekly sheet's balance remarks (H5 S2).
import { eq, lc, str, type Cell } from "../values";
import type { Bucket } from "../types";

// ---------- Log: MO / BOM / Parts # (Beda 05-12 15:01-15:02) ----------
// Log row as the engine sees it: 0 Date, 1 Shift, 2 Stage, 3 Machine, 4 FG, 5 Part, 6 Qty, 7 Note, 8 Parts #, 9 MO, 10 BOM.
// - MO given: the qty goes to that MO first (FG may be left blank). BOM given on a TX FG with several BoMs in the
//   plan: to the MOs of that BoM first. Otherwise spread over the open MOs of the FG, oldest first.
// - Parts # given: the row is only some parts of the component (Form TX legend numbers). The component counts as
//   made only when every part the Parts Map lists for that model + component is done: whole units =
//   min over those parts of (qty / pcs per unit), per MO / BoM / FG target, cumulative by date and shift.
//   Plans, MO Status and the dashboard use those whole units; Machine Logs and the Daily Report show the parts.
export function normMO(x: unknown) { return lc(str(x).replace(/[\s\u00a0]/g, '')); }
export function partNos(v: Cell): number[] | null { // "1, 3-5" -> [1, 3, 4, 5]; null when not readable
  const s = str(v).replace(/\s/g, ''), out: number[] = []; let ok = true; if (!s) return [];
  s.split(/[,;\/+&]/).forEach(function (t) {
    if (!t) return; const m = /^(\d+)(?:-(\d+))?$/.exec(t); if (!m) { ok = false; return; }
    const a = +m[1], b = m[2] ? +m[2] : a; if (b < a || b - a > 40) { ok = false; return; }
    for (let k = a; k <= b; k++) if (out.indexOf(k) < 0) out.push(k);
  });
  return ok && out.length ? out.sort(function (a, b) { return a - b; }) : null;
}
// Report-day output (Beda 06-12 04:04): a day counts the whole units made from ITS OWN parts (min over the component's
// parts of that day's pieces / pcs per unit); the pieces left over are shown as pieces with their part names.
// Plans keep counting complete sets cumulatively (eff above): the unit is done once all its parts exist.
// The parts that make a whole unit (Beda 06-12 13:59, D098): the KEY parts of the Parts Map (col L = Yes) when the
// (Beda 09-12 06:03 + 06:09, D200: TX Core part 3 'Pressing beam stiffeners' and Tank parts 6 + 7 'Frame angles' are NOT key
// parts, col L = No on every model.)
// model + component has any; secondary parts never hold a unit back (they still show as pieces). At Bending only the
// bent ones count (Beda 05-12): key parts that are bent, else every bent part. A TX Bending bucket is the copy of its
// Cutting bucket (D148) and counts as that one does.
export function numsOf(b: Bucket): number[] {
  const ns = Object.keys(b.map).map(Number), m = b.map;
  function only(f: 'key' | 'bent', l: number[]) { const x = l.filter(function (n) { return m[n][f]; }); return x.length ? x : null; }
  const key = only('key', ns) || ns;
  if (eq(b.stage, 'Bending') && !b.mirror) return only('bent', key) || only('bent', ns) || key;
  return key;
}
export function moKey(x: Cell) { return lc(str(x)).replace(/[\s ]/g, ''); }
// a balance remark: '13 CF & 32 TN BLNCE FRM WEEK-47' -> { CF: 13, TN: 32 }; a number holds for the components after it;
// no component named = all four; q = the row's quantity when the remark gives no number. Not a balance remark -> null.
export function balParse(t: Cell, q: number): { comp: Record<string, number>; from: string } | null {
  let s = str(t).toUpperCase(); if (!/BAL|BLNC|FRO?M\s*(WEEK|WK)/.test(s)) return null;
  const wk = /(?:WEEK|WK)\s*-?\s*([\d\-]+)/.exec(s);
  s = s.replace(/(WEEK|WK)\s*-?\s*[\d\-]+/g, ' ');
  let out: Record<string, number> = {}, n: number | null = null, any = false, m: RegExpExecArray | null;
  const re = /(\d+)|CF|TN|TC|CB|\bF\b/g;
  while ((m = re.exec(s))) { if (m[1]) n = +m[1]; else { out[m[0] === 'F' ? 'CF' : m[0]] = n !== null ? n : q; any = true; } }
  if (!any) out = { CF: q, TC: q, TN: q, CB: q };
  return { comp: out, from: wk ? 'W' + wk[1].replace(/-+$/, '') : '' };
}
