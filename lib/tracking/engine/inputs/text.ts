// Reading what people typed: MO numbers, Parts # lists, the weekly sheet's balance remarks (H5 S2).
import { lc, str, type Cell } from "../values";

// ---------- Log: MO / BOM / Parts # (Beda 05-12 15:01-15:02) ----------
// A production record (LOG_COLS in tables.ts):
// - MO given: the qty goes to that MO first (FG may be left blank). BOM given on a TX FG with several BoMs in the
//   plan: to the MOs of that BoM first. Otherwise spread over the open MOs of the FG, oldest first.
// - Parts # given: the row is only some parts of the component (Form TX legend numbers). The component counts as
//   made only when every part the Parts Map lists for that model + component is done: whole units =
//   min over those parts of (qty / pcs per unit), per MO / BoM / FG target, cumulative by date and shift.
//   Plans, MO Status and the dashboard use those whole units; Machine Logs and the Daily Report show the parts.
export function partNos(v: Cell): number[] | null { // "1, 3-5" -> [1, 3, 4, 5]; null when not readable
  const s = str(v).replace(/\s/g, ''), out: number[] = []; let ok = true; if (!s) return [];
  s.split(/[,;\/+&]/).forEach(function (t) {
    if (!t) return; const m = /^(\d+)(?:-(\d+))?$/.exec(t); if (!m) { ok = false; return; }
    const a = +m[1], b = m[2] ? +m[2] : a; if (b < a || b - a > 40) { ok = false; return; }
    for (let k = a; k <= b; k++) if (out.indexOf(k) < 0) out.push(k);
  });
  return ok && out.length ? out.sort(function (a, b) { return a - b; }) : null;
}
export function moKey(x: unknown) { return lc(str(x)).replace(/[\s ]/g, ''); }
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
/** What a dateless weekly row carries as a balance (the one rule, #276; D122): its Comp column's component (CF / TC / TN /
 *  CB) at the row's qty when the remark names no component; else the remark's (balParse); null when it is no balance. */
export function weeklyBalance(comp: Cell, remark: Cell, q: number): Record<string, number> | null {
  const c = str(comp).toUpperCase(), bp = balParse(remark, q);
  const named = /CF|TN|TC|CB|\bF\b/.test(str(remark).toUpperCase().replace(/(WEEK|WK)\s*-?\s*[\d\-]+/g, ' '));
  if (['CF', 'TC', 'TN', 'CB'].includes(c) && (!bp || !named)) return { [c]: q };
  return bp ? bp.comp : null;
}
