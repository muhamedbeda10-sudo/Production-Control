// Stages and units: where a component finishes, whole units of its pieces, the slot of a record, its department (H5 S2).
import { blank, col, eq, floor, lc, N, str, sumIf, trimS, isNum, type Cell } from "./values";
import { MB_PRESS, PLAN, SHOT, isWStep } from "./layout";
import type { CutKey, LogRow, OrderStage, PartsMap, SomeCuts, Trio } from "./types";

// part rows -> whole-unit increments, slot by slot (date, Day before Night)
export function slotOf(r: LogRow): number | null { const d = r.date; return isNum(d) ? d * 2 + (eq(r.shift, 'Night') ? 1 : 0) : null; }
// Allocation per FG|stage|part, orders oldest first. A Log row that names an MO goes to that MO; what the MO does not need
// goes to the other MOs of its BoM. A row that names a BoM goes to the MOs of that BoM. Neither ever lands on another
// BoM (Beda 07-12 13:01): what is left stays 'not placed' for review. Only rows with the FG alone are spread over all
// open orders of the FG, oldest first. Each MO is capped at what it still needs (J).
export function pinSum(pm: SomeCuts, cuts: CutKey[], k: string) { return cuts.reduce(function (t, c) { return t + sumIf(pm[c]!, k); }, 0); }
export function bomKey(c: OrderStage) { return c.order.bom ? lc(str(c.fg) + '|' + c.order.bom) : ''; }
export function moNo(c: OrderStage) { return lc(trimS(str(col(c.order.row, PLAN[c.order.tab].mo)))); }
export function at3(c: OrderStage): Trio { return [c.pcsOpening, c.pcsDayStart, c.pcsDayEnd]; } // pieces done at the opening, the day's start, its end
export function setsOf(c: OrderStage) { // whole units of each 'pieces done' field
  const vu = blank(c.perUnit) ? null : N(c.perUnit); function st(v: number) { return vu === null ? '' : floor(v / vu); }
  c.setsOpening = st(Math.min(c.pcsOpening, c.pcsDayStart)); c.setsDayStart = st(c.pcsDayStart); c.setsDayShift = st(c.pcsDayShift); c.setsDayEnd = st(c.pcsDayEnd); c.setsDayStartUnits = c.setsDayStart; c.setsDayShiftUnits = st(c.pcsDayShiftUnits); c.setsDayEndUnits = st(c.pcsDayEndUnits); c.setsDayShiftRec = st(c.pcsDayShiftRec); c.setsDayEndRec = st(c.pcsDayEndRec); c.setsMonthStart = st(c.pcsMonthStart);
  c.setsDayEndPreMtr = st(c.pcsDayEndPreMtr); c.setsMtrOnlyOpening = st(c.mtrOnlyOpening); c.setsMtrOnlyDayEnd = st(c.mtrOnlyDayEnd);
}
export function txFinish(p: Cell) { return eq(p, 'Core') || eq(p, 'Fins') ? 'Welding' : (eq(p, 'Mono Frame') || eq(p, 'Drain Valve') ? '' : 'Painting'); }
// ---------- Paper gaps (Rescue plan v1, S3; Beda's cards 07-12 17:21, 17:23 and 17:31) ----------
// What the report day's numbers rest on beyond the papers, per department, so each supervisor corrects his own paper:
//   1. papers expected (Lists AO:AR: department x line, day / night) against the Log rows of the day, with the attendance
//      of the department beside them (present with nothing recorded, production with no attendance sheet);
//   2. TX units supplied to Area 2 (MTR) whose painting record is missing (o.AZm on the day, o.AZc still open);
//   3. an MO component recorded at a stage below what a later stage records;
//   4. how much each rule that infers (D148, D131, D136, D127, D141) added, on the day and since tracking started;
//   5. TX opening units the MTR supply alone does not confirm yet (o.AZo; passive tracking).
// Output only, whole day (no shift filter): nothing here feeds a plan, a tile or another tab.
export function deptOf(r: LogRow, line: Cell) { // the Attendance department a Log row belongs to (the same reading as tools/inbox/att_carry.py, D127)
  const st = lc(trimS(r.stage)), m = lc(trimS(r.machine)), tx = line === 'TX';
  if (st === 'cutting') return m.indexOf('bodor') >= 0 ? 'Laser Cutting TX' : (m.indexOf('gf') === 0 ? 'Laser Cutting LV/MB' : (m || !tx ? 'Punching LV/MB' : 'Laser Cutting TX'));
  if (st === 'bending') return r.press || m.indexOf('press') >= 0 ? 'Robot Press Machine' : (tx ? 'Bending TX' : 'Bending LV/MB');
  if (st === 'welding') return m.indexOf('fin') >= 0 || lc(trimS(r.part)).indexOf('fin') === 0 ? 'Fin Folding' : (tx ? 'Welding TX' : 'Welding USS/LV');
  if (isWStep(r.stage)) return 'Welding USS/LV';
  if (st === lc(SHOT)) return SHOT;
  if (st === 'painting') return tx ? 'Transformer Painting' : 'USS/MB Painting';
  return '';
}
export function stageDept(c: OrderStage) { // the department that records an MO component at a stage
  const tx = c.order.tab === 'TX';
  if (eq(c.stage, 'Cutting')) return tx ? 'Laser Cutting TX' : 'Laser Cutting / Punching LV/MB';
  if (eq(c.stage, 'Bending')) return tx ? 'Bending TX' : (c.order.tab === 'MB' && MB_PRESS[lc(str(c.part))] ? 'Robot Press Machine' : 'Bending LV/MB');
  if (eq(c.stage, 'Welding')) return tx ? (eq(c.part, 'Fins') ? 'Fin Folding' : 'Welding TX') : 'Welding USS/LV';
  return tx ? 'Transformer Painting' : 'USS/MB Painting';
}
export function isNK(map: PartsMap, n: number) { return !map[n].key && Object.keys(map).some(function (k) { return map[k].key; }); } // a part that does not make the unit: the map has key parts and this is not one (D098, D202)
