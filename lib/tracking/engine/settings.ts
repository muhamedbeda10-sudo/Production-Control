// The settings the Lists tab holds, read once per run: pieces per unit, targets per line, the weekend day, the MTR part
// map, the TX and LV/MB parts, the paper BoM corrections (H5 S2).
import { blank, eq, lc, str, trimS, type Cell } from "./values";

import type { Route } from "./types";

import type { ListsRow } from "./inputs/tables";

export interface SettingsOfDeps {
  lists: ListsRow[];
}

export function settingsOf(ctx: SettingsOfDeps) {
  const { lists } = ctx;
  function listCol(c: 'txPart' | 'lvPart') { const out: Cell[] = []; lists.forEach(function (l) { if (!blank(l[c])) out.push(l[c]); }); return out; }
  // Lists (LIST_COLS): pieces per unit of a line + part, targets per line, week ends, the weekend day, the MTR part map, the TX and LV/MB parts
  const perUnit: Record<string, Cell> = {};
  for (const l of lists) {
    const J = l.unitLine, K = l.unitPart, L = l.perUnit;
    if (blank(J) && blank(K)) continue;
    const key = lc(str(J) + '|' + str(K));
    if (!(key in perUnit)) perUnit[key] = L;
  }
    function target(line: Cell) { const r = lists.find(function (l) { return eq(l.targetLine, line); }); return r ? r.target : null; } // null = not found, '' = blank
  const weekend = lists.length ? lists[0].weekend : '';
  const mtrMap: Record<string, Cell> = {}; lists.forEach(function (l) { const z = l.mtrCode; if (!blank(z) && !(lc(z) in mtrMap)) mtrMap[lc(z)] = l.mtrPart; });
  const txParts: Record<string, 1> = {}, lvParts: Record<string, 1> = {}; listCol('txPart').forEach(function (p) { txParts[lc(p)] = 1; }); listCol('lvPart').forEach(function (p) { lvParts[lc(p)] = 1; });

  // Paper BoM corrections (the Lists route columns: Paper BoM, Component, Counted on MO, Decided; Beda's cards 07-12 13:26): what the
  // papers recorded under a BoM beyond what the MOs of that BoM need belongs to the MO(s) listed there (the paper wrote
  // the wrong BoM). Only the listed pairs: 'no crossing to another BoM' stays the rule for everything else.
  const ROUTE: Record<string, Route> = {};
  for (const l of lists) {
    const rb = l.routeBom, rm = l.routeMo; if (blank(rb) || blank(rm)) continue;
    const rk = lc(trimS(str(rb))) + '|' + lc(trimS(str(l.routeFg)));
    (ROUTE[rk] = ROUTE[rk] || { mo: {}, why: str(l.routeWhy) }).mo[lc(trimS(str(rm)))] = 1;
  }
  // bk: a bomKey
  function routeOf(bk: string, part: Cell): Route | null { return bk ? ROUTE[bk.slice(bk.indexOf('|') + 1) + '|' + lc(str(part))] : null; }
  return { perUnit, txParts, lvParts, mtrMap, routeOf, target, weekend };
}
