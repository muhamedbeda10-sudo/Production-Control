// Stages and units: where a component finishes, whole units of its pieces, the slot of a record, its department (H5 S2).
import { blank, col, eq, floor, lc, N, str, sumIf, trimS, isNum, type Cell } from "./values";
import { MB_PRESS, PLAN, SHOT, isWStep } from "./layout";
import type { Bucket, CutKey, LogRow, OrderStage, PartsMap, SomeCuts, Trio } from "./types";

// part rows -> whole-unit increments, slot by slot (date, Day before Night)
export function slotOf(r: LogRow): number | null { const d = r.date; return isNum(d) ? d * 2 + (eq(r.shift, 'Night') ? 1 : 0) : null; }
// the pinned qty of some cut windows (b before, d day shift, o day, m before month, a all) of one key
export function pinSum(pm: SomeCuts, cuts: CutKey[], k: string) { return cuts.reduce(function (t, c) { return t + sumIf(pm[c]!, k); }, 0); }
/** The parts map a paper of this model / FG / line reads for a component: the model's (a TX BoM), else the FG's, else the line's generic rows (USS / MB papers number parts by the form legend, D100). */
export function mapFor(pmap: Record<string, PartsMap>, model: Cell, fg: Cell, line: Cell, part: Cell): PartsMap | null {
  const map = pmap[lc(str(model) + '|' + str(part))] || pmap[lc(str(fg) + '|' + str(part))] || pmap[lc(str(line) + '|' + str(part))];
  return map && Object.keys(map).length ? map : null;
}
export function bomKey(c: OrderStage) { return c.order.bom ? lc(str(c.fg) + '|' + c.order.bom) : ''; }
export function moNo(c: OrderStage) { return lc(trimS(str(col(c.order.row, PLAN[c.order.tab].mo)))); }
export function at3(c: OrderStage): Trio { return [c.pcsOpening, c.pcsDayStart, c.pcsDayEnd]; } // pieces done at the opening, the day's start, its end
export function fillUnits(c: OrderStage) { // whole units of each 'pieces done' field
  const vu = blank(c.perUnit) ? null : N(c.perUnit); function st(v: number) { return vu === null ? '' : floor(v / vu); }
  c.unitsOpening = st(Math.min(c.pcsOpening, c.pcsDayStart)); c.unitsDayStart = st(c.pcsDayStart); c.unitsDayShift = st(c.pcsDayShift); c.unitsDayEnd = st(c.pcsDayEnd); c.unitsDayStartInclParts = c.unitsDayStart; c.unitsDayShiftInclParts = st(c.pcsDayShiftInclParts); c.unitsDayEndInclParts = st(c.pcsDayEndInclParts); c.unitsDayShiftRec = st(c.pcsDayShiftRec); c.unitsDayEndRec = st(c.pcsDayEndRec); c.unitsMonthStart = st(c.pcsMonthStart);
  c.unitsDayEndPreMtr = st(c.pcsDayEndPreMtr); c.unitsMtrOnlyOpening = st(c.mtrOnlyOpening); c.unitsMtrOnlyDayEnd = st(c.mtrOnlyDayEnd);
}
export function txFinish(p: Cell) { return eq(p, 'Core') || eq(p, 'Fins') ? 'Welding' : (eq(p, 'Mono Frame') || eq(p, 'Drain Valve') ? '' : 'Painting'); }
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
// Report-day output (Beda 06-12 04:04): a day counts the whole units made from ITS OWN parts (min over the component's
// parts of that day's pieces / pcs per unit); the pieces left over are shown as pieces with their part names.
// Plans keep counting whole units cumulatively (eff above): the unit is done once all its parts exist.
// The parts that make a whole unit (Beda 06-12 13:59, D098): the KEY parts of the Parts Map (col L = Yes) when the
// model + component has any; secondary parts never hold a unit back (they still show as pieces). (Beda 09-12 06:03 +
// 06:09, D200: TX Core part 3 'Pressing beam stiffeners' and Tank parts 6 + 7 'Frame angles' are NOT key parts, col L =
// No on every model.) At Bending only the bent ones count (Beda 05-12): key parts that are bent, else every bent part.
// A TX Bending bucket is the copy of its Cutting bucket (D148) and counts as that one does.
export function numsOf(b: Pick<Bucket, "map" | "stage" | "mirror">): number[] {
  const ns = Object.keys(b.map).map(Number), m = b.map;
  function only(f: 'key' | 'bent', l: number[]) { const x = l.filter(function (n) { return m[n][f]; }); return x.length ? x : null; }
  const key = only('key', ns) || ns;
  if (eq(b.stage, 'Bending') && !b.mirror) return only('bent', key) || only('bent', ns) || key;
  return key;
}
/** The verb of a stage in the open-work text of an MO ('Cut 3 of 5'). */
export const SVERB: Record<string, string> = { Cutting: 'Cut', Bending: 'Bend', Welding: 'Weld', Painting: 'Paint', Delivery: 'Deliver' };
