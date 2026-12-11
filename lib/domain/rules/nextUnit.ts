// The next whole unit of a component's stage recorded by Parts # (#390, #404): which key parts hold it back and how many
// pieces of each are still short. The one place (docs/architecture.md): the engine marks an MO's parts by it (Details
// tab, `orderPartsOf`) and the Parts window's BoM view marks a BoM's pooled parts by it. Pure, importing nothing.

/** A part as the rule reads it: makes the unit (`key`), pieces per unit, pieces done to date, and its stage's whole units
 *  made and planned (an MO's stage, or the MOs of a BoM that list the part). */
export interface UnitPart { key: boolean; perUnit: number; done: number; units: number; plan: number }
/** A part's marks: `next` = pieces still short for the next whole unit (null when it does not apply: a part that does not
 *  make the unit, or every planned unit made); `missing` = it holds that unit back. */
export interface NextUnitMarks { next: number | null; missing: boolean }

/** Whole units a part's pieces make. */
const unitsOf = (p: UnitPart): number => (p.perUnit > 0 ? Math.floor(p.done / p.perUnit) : 0);
const open = (p: UnitPart): boolean => p.key && p.units < p.plan && p.perUnit > 0;

/** Each part's marks. Missing (D098): a key part with no pieces beyond the units made, shown only once another key part
 *  is ahead (before that the component is simply not started). */
export function nextUnitMarks(parts: readonly UnitPart[]): NextUnitMarks[] {
  const shown = parts.some((p) => open(p) && unitsOf(p) > p.units);
  return parts.map((p) => open(p)
    ? { next: Math.max((p.units + 1) * p.perUnit - p.done, 0), missing: shown && unitsOf(p) <= p.units }
    : { next: null, missing: false });
}
