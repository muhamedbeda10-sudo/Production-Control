// The next whole unit of a component's stage recorded by Parts # (#390, #404): which key parts hold it back and how many
// pieces of each are still short. The one place (docs/architecture.md): the engine marks an MO's parts by it (Details
// tab, `orderPartsOf`) and the Parts window's BoM view marks a BoM's pooled parts by it. Pure, importing nothing.

/** A part as the rule reads it: makes the unit (`key`), pieces per unit, and pieces done to date. */
export interface UnitPart { key: boolean; perUnit: number; done: number }

/** Whole units a part's pieces make. */
const unitsOf = (p: UnitPart): number => (p.perUnit > 0 ? Math.floor(p.done / p.perUnit) : 0);

/** Pieces of a key part still short for the next whole unit (unit `units + 1`); 0 for a part that does not make the unit
 *  and once every planned unit is made. */
export function shortForNextUnit(units: number, plan: number, p: UnitPart): number {
  if (!p.key || units >= plan || p.perUnit <= 0) return 0;
  return Math.max((units + 1) * p.perUnit - p.done, 0);
}

/** For each part, whether it holds the next whole unit back (D098: a key part with no pieces beyond the units made), shown
 *  only once another key part is ahead (before that the component is simply not started); none once the plan is made. */
export function holdsNextUnitBack(units: number, plan: number, parts: readonly UnitPart[]): boolean[] {
  const keys = parts.filter((p) => p.key);
  const shown = units < plan && keys.some((p) => unitsOf(p) > units);
  return parts.map((p) => shown && p.key && unitsOf(p) <= units);
}
