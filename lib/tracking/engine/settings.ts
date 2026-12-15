// The plant's settings, read once per run (ADR 0083: Plant setup and the Planning library; were the Lists tab): pieces
// per unit, targets per line, the off days, the MTR item map, the TX and LV/MB parts, the paper BoM corrections.
import { lc, str, trimS, type Cell } from "./values";
import type { Route } from "./types";
import type { TrackSettings } from "./inputs/tables";
import { routingOf } from "../../domain/rules/routing";
import { mtrItemsOf } from "./mtr";

export interface SettingsOfDeps {
  settings: TrackSettings;
}

export function settingsOf(ctx: SettingsOfDeps) {
  const { settings } = ctx;
  const perUnit: Record<string, Cell> = {};
  for (const u of settings.perUnit) {
    const key = lc(u.line + '|' + u.part);
    if (!(key in perUnit)) perUnit[key] = u.perUnit;
  }
  function target(line: Cell) { const r = settings.targets.find((t) => lc(t.line) === lc(str(line))); return r ? r.target : null; } // null = not found, '' = blank
  const weekend = settings.offDays;
  const mtrItems = mtrItemsOf(settings.mtrItems); // the MTR item map, its pairs and accessories (ADR 0108)
  const txParts: Record<string, 1> = {}, lvParts: Record<string, 1> = {}; settings.txParts.forEach(function (p) { txParts[lc(p)] = 1; }); settings.lvParts.forEach(function (p) { lvParts[lc(p)] = 1; });

  // Paper BoM corrections (Beda's cards 07-12 13:26; Planning library › Paper BoM corrections): what the papers recorded
  // under a BoM beyond what the MOs of that BoM need belongs to the MO(s) listed there (the paper wrote the wrong BoM).
  // Only the listed pairs: 'no crossing to another BoM' stays the rule for everything else.
  const ROUTE: Record<string, Route> = {};
  for (const r of settings.routes) {
    const rk = lc(trimS(r.bom)) + '|' + lc(trimS(r.part));
    (ROUTE[rk] = ROUTE[rk] || { mo: {}, why: r.why }).mo[lc(trimS(r.mo))] = 1;
  }
  // bk: a bomKey
  function routeOf(bk: string, part: Cell): Route | null { return bk ? ROUTE[bk.slice(bk.indexOf('|') + 1) + '|' + lc(str(part))] : null; }
  // routing (#762): the stages each component passes, where it is finished, whether it is pressed
  const routing = routingOf(settings.routing);
  return { perUnit, txParts, lvParts, mtrItems, routeOf, routing, target, weekend };
}
